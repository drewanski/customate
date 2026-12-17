import express from 'express';
import mongoose from 'mongoose';
import Order from '../models/Order.js';
import Inventory from '../models/Inventory.js';
import Payment from '../models/Payment.js';
import User from '../models/User.js';
import OrderAuditLog from '../models/OrderAuditLog.js';
import { authMiddleware, adminMiddleware } from '../middleware/auth.js';
import nodemailer from 'nodemailer';
import {
  validateOrderStock,
  reserveStockForOrder,
  releaseReservedForOrder,
  consumeReservedForOrder,
  restockReturnForOrder,
} from '../services/inventory.js';
import {
  sendOrderPlaced,
  sendOrderStatusUpdate,
  sendRefundIssued,
} from '../services/customerMail.js';
import {
  validateCoupon,
  redeemCoupon,
  releaseCouponForOrder,
} from '../services/coupons.js';
import {
  URGENCY_TIERS,
  classifyUrgency,
  calculateRushFee,
  checkCapacity,
  getTierAvailability,
  quoteDelivery,
} from '../services/urgency.js';
import { markRecovered } from '../services/abandonedCart.js';
import { uploadImage } from '../services/imageUpload.js';
import { sendPushToUser, getPushContentForStatus } from '../services/pushNotification.js';
import { postSystemMessage } from './chat.js';
import {
  estimateOrderTotal,
  estimateUnitPrice,
  resolveProductCategory,
  BULK_DISCOUNT_PER_ITEM,
  BULK_DISCOUNT_THRESHOLD,
} from '../utils/pricing.js';

const router = express.Router();
const DELIVERY_FEE_UNDER_THRESHOLD = 100;
const FREE_DELIVERY_THRESHOLD = 500;
const PICKUP_FEE = 0;
const PICKUP_ADDRESS = 'Block 1 Lot 42 Sennai Ruhale St., Calzada, Tipas, Taguig City';
const DELIVERY_COURIERS = ['Lalamove', 'Grab', 'LBC', 'J&T', 'Ninja Van'];
const SHIPPING_REGIONS = [
  { id: 'metro-manila', name: 'Metro Manila (NCR)', description: 'Courier delivery across Metro Manila. The checkout notes that Taguig City rider fees are shouldered by the store.' },
  { id: 'luzon', name: 'Luzon (outside NCR)', description: 'Delivery availability, courier options, and the final courier quote are confirmed from the address at checkout.' },
  { id: 'visayas', name: 'Visayas', description: 'Delivery availability, courier options, and the final courier quote are confirmed from the address at checkout.' },
  { id: 'mindanao', name: 'Mindanao', description: 'Delivery availability, courier options, and the final courier quote are confirmed from the address at checkout.' },
];

/**
 * Snapshot the calling admin for audit rows. Pulled once per request to
 * avoid repeated User lookups inside loops.
 */
async function actorSnapshot(req) {
  let name = '';
  try {
    const u = await User.findById(req.user.userId).select('name');
    if (u) name = u.name;
  } catch {
    /* non-fatal */
  }
  return {
    performedBy: req.user.userId,
    performedByName: name,
    performedByRole: req.user.role || '',
  };
}

/**
 * Single source of truth for status-change side-effects.
 *
 * Behavior depends on what state the order was in:
 *   - If reservation was active (no payment yet) → release reservation
 *   - If stock was already deducted (paid/shipped) → restock as a "return"
 *
 * Both paths write an audit row via the inventory service.
 */
async function restoreInventoryFor(order, actor = null, reason = 'Status change') {
  // If the order's stock was already deducted (approved/shipped/etc.), restore
  // it as a return movement. Otherwise just release the reservation.
  const wasFulfilled = order.inventoryConsumed ||
                        ['shipped', 'delivered', 'completed'].includes(order.status) ||
                        order.paymentStatus === 'paid';

  if (wasFulfilled) {
    await restockReturnForOrder({ order, actor, reason });
  } else {
    await releaseReservedForOrder({ order, actor, reason });
  }
}

const BULK_THRESHOLD = 20;
const BULK_PAYMENT_RATIO = 0.5;

/**
 * Single source of truth for customer-facing notifications fired on each
 * status transition. Used by:
 *   - PUT /orders/:id/status       (admin)
 *   - POST /orders/bulk-status     (admin)
 *   - POST /production/:id/qc-approve  (admin, via dynamic import)
 *   - POST /production/:id/advance     (admin/staff, via dynamic import)
 *
 * Centralising this avoids the loophole where a status that flips through
 * the production routes silently skips the customer-notification path.
 */
export async function notifyCustomerOfStatus(order, to, reason) {
  try {
    const { default: Notification } = await import('../models/Notification.js');
    const map = {
      approved: { title: 'Order approved', message: 'Your order is queued for production.', priority: 'normal', type: 'order_status_update' },
      in_production: { title: 'In production', message: 'A staff member started working on your order.', priority: 'normal', type: 'order_status_update' },
      ready: { title: 'Order ready', message: 'Your order passed quality check and is being prepared.', priority: 'high', type: 'order_status_update' },
      out_for_delivery: { title: 'Out for delivery', message: 'Your order is on its way!', priority: 'high', type: 'order_status_update' },
      for_pickup: { title: 'Ready for pickup', message: 'Your order is ready at the store.', priority: 'high', type: 'order_status_update' },
      completed: { title: 'Order completed', message: 'Thank you! Please rate each item on your order page.', priority: 'high', type: 'order_completed' },
      cancelled: { title: 'Order cancelled', message: reason || 'See your order details.', priority: 'high', type: 'order_cancelled' },
      rejected: { title: 'Order rejected', message: reason || 'See your order details.', priority: 'high', type: 'order_cancelled' },
      shipped: { title: 'Shipped', message: 'Your order has been shipped.', priority: 'high', type: 'order_status_update' },
      delivered: { title: 'Delivered', message: 'Your order has been delivered.', priority: 'high', type: 'order_completed' },
    };
    const m = map[to];
    if (!m) return;
    await Notification.create({
      type: m.type,
      title: m.title,
      message: String(m.message).slice(0, 240),
      target: 'customer',
      user: order.customer,
      relatedData: { orderId: String(order._id), status: to, amount: order.totalPrice },
      priority: m.priority,
    });

    // Mirror every status change into the order's chat thread as a
    // `kind: 'system'` message so the customer (and admin/staff opening the
    // same chat) see the whole journey in one conversation — no need to
    // bounce between the bell, the timeline, and the chat.
    //
    // Only customer-facing reasons (rejection / cancellation) get appended
    // to the chat body. Admin override notes for routine advancement
    // ("walkthrough", "expedite", etc.) stay in the audit log + meta but
    // never bleed into the customer-visible system message.
    try {
      const { postSystemMessage } = await import('./chat.js');
      const customerVisibleReason =
        (to === 'rejected' || to === 'cancelled') && reason ? reason : null;
      const friendlyBody = customerVisibleReason
        ? `${m.title}: ${m.message} — Reason: ${customerVisibleReason}`
        : `${m.title}: ${m.message}`;
      await postSystemMessage({
        orderId: order._id,
        body: friendlyBody,
        meta: { status: to, reason: reason || null },
      });
    } catch { /* non-fatal */ }
  } catch (e) { /* non-fatal */ }
}

function toOrderDto(order) {
  const o = order.toObject ? order.toObject({ virtuals: true }) : order;
  const customer = o.customer && typeof o.customer === 'object' ? o.customer : null;
  
  // Calculate totalPrice from items if missing or zero
  let totalPrice = o.totalPrice || 0;
  if (!totalPrice && o.items && o.items.length > 0) {
    totalPrice = o.items.reduce((sum, it) => sum + (it.quantity * it.unitPrice), 0);
  }
  
  return {
    id: o._id,
    customerId: customer?._id || o.customer,
    customerName: customer?.name,
    customerEmail: customer?.email,
    recipientName: o.recipientName,
    items: (o.items || []).map((it) => ({
      sku: it.sku,
      name: it.name,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      customization: it.customization,
      // Surface design-snapshot booleans on the item directly so admin tables
      // can flag custom line items without parsing the nested customization.
      isCustomized: !!(it.customization && it.customization.isCustomized),
      hasDesignPreview: !!(it.customization && it.customization.previewImage),
    })),
    totalQty: o.totalQty,
    totalPrice: totalPrice,
    isBulk: o.isBulk,
    status: o.status,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    paidAmount: o.paidAmount,
    requiredPayment: o.requiredPayment,
    shippingAddress: o.shippingAddress,
    contactPhone: o.contactPhone,
    notes: o.notes,
    paymentDetails: o.paymentDetails,
    paymongoPaymentId: o.paymongoPaymentId,
    paymongoSourceId: o.paymongoSourceId,
    couponCode: o.couponCode || '',
    couponName: o.couponName || '',
    couponType: o.couponType || '',
    discountAmount: o.discountAmount || 0,
    subtotalBeforeDiscount: o.subtotalBeforeDiscount || 0,
    refundedAmount: o.refundedAmount || 0,
    refundedAt: o.refundedAt,
    // Reason fields (panel revision #12) so the customer sees exactly why.
    rejectionReason: o.rejectionReason || '',
    cancellationReason: o.cancellationReason || '',
    cancelledAt: o.cancelledAt,
    completedAt: o.completedAt,
    deliveryMethod: o.deliveryMethod || 'delivery',
    // Courier (3rd-party delivery) — undefined until admin fills it in
    // before flipping status to out_for_delivery.
    courier: o.courier && (o.courier.name || o.courier.trackingNumber) ? {
      name: o.courier.name || '',
      trackingNumber: o.courier.trackingNumber || '',
      trackingUrl: o.courier.trackingUrl || '',
      contactPhone: o.courier.contactPhone || '',
      notes: o.courier.notes || '',
      handedOffAt: o.courier.handedOffAt,
    } : null,
    // Delivery / urgency snapshot
    requestedDeliveryDate: o.requestedDeliveryDate,
    urgencyTier: o.urgencyTier || 'standard',
    rushFeeAmount: o.rushFeeAmount || 0,
    shippingFee: o.shippingFee || 0,
    leadTimeDays: o.leadTimeDays || 0,
    productionPriority: o.productionPriority,
    productionStage: o.productionStage,
    // Quotation workflow surface — UI uses these to render the Quote Card,
    // payment-proof gates, etc. Default empty values keep classic orders happy.
    workflowVersion: o.workflowVersion || 'classic',
    quotation: o.quotation || null,
    payments: o.payments || null,
    qcStatus: o.qcStatus || 'none',
    qcPhoto: o.qcPhoto || '',
    assignedTo: o.assignedTo,
    blockerStatus: o.blockerStatus || 'none',
    createdAt: o.createdAt,
    updatedAt: o.updatedAt
  };
}

// Get all orders (admin only)
router.get('/', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { status, q } = req.query;
    const normalizedStatus = typeof status === 'string' ? status.trim() : '';
    const normalizedQ = typeof q === 'string' ? q.trim() : '';

    const pipeline = [];

    if (normalizedStatus && normalizedStatus !== 'all') {
      pipeline.push({ $match: { status: normalizedStatus } });
    }

    pipeline.push({
      $lookup: {
        from: 'users',
        localField: 'customer',
        foreignField: '_id',
        as: 'customer'
      }
    });
    pipeline.push({ $unwind: { path: '$customer', preserveNullAndEmptyArrays: true } });
    pipeline.push({ $addFields: { orderIdStr: { $toString: '$_id' } } });

    if (normalizedQ) {
      pipeline.push({
        $match: {
          $or: [
            { orderIdStr: { $regex: normalizedQ, $options: 'i' } },
            { 'customer.name': { $regex: normalizedQ, $options: 'i' } },
            { 'customer.email': { $regex: normalizedQ, $options: 'i' } }
          ]
        }
      });
    }

    pipeline.push({ $sort: { createdAt: -1 } });
    pipeline.push({
      $project: {
        _id: 1,
        customer: 1,
        items: 1,
        totalQty: 1,
        totalPrice: 1,
        isBulk: 1,
        status: 1,
        paymentMethod: 1,
        paymentStatus: 1,
        paidAmount: 1,
        requiredPayment: 1,
        shippingAddress: 1,
        contactPhone: 1,
        notes: 1,
        paymentDetails: 1,
        paymongoPaymentId: 1,
        paymongoSourceId: 1,
        requestedDeliveryDate: 1,
        urgencyTier: 1,
        rushFeeAmount: 1,
        leadTimeDays: 1,
        productionPriority: 1,
        productionStage: 1,
        couponCode: 1,
        discountAmount: 1,
        createdAt: 1,
        updatedAt: 1
      }
    });

    const orders = await Order.aggregate(pipeline);
    res.json(orders.map(toOrderDto));
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Get my orders (customer)
router.get('/my', authMiddleware, async (req, res) => {
  const orders = await Order.find({ customer: req.user.userId })
    .sort({ createdAt: -1 })
    .populate('customer');
  res.json(orders.map(toOrderDto));
});

// Get order by id (customer owner or admin)
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id).populate('customer');
    if (!order) return res.status(404).json({ message: 'Order not found' });
    if (req.user.role !== 'admin' && String(order.customer?._id || order.customer) !== String(req.user.userId)) {
      return res.status(403).json({ message: 'Access denied' });
    }
    res.json(toOrderDto(order));
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Create order (customer)
router.post('/', authMiddleware, async (req, res) => {
  try {
    console.log('POST /orders called with body:', req.body);
    const {
      items,
      shippingAddress,
      contactPhone,
      notes,
      paymentMethod,
      paymentDetails,
      couponCode,
      requestedDeliveryDate, // ISO date string from the customer
      deliveryMethod,        // 'delivery' | 'pickup' (panel revision #11)
      workflowVersion: requestedWorkflow, // 'quotation' (new) | 'classic' (legacy)
    } = req.body;
    // Default new orders to the quotation workflow. Customers no longer
    // pay at checkout — they submit a request, admin sends a quote in
    // chat, customer accepts + pays the 50% deposit, then the order
    // enters production. See VALID_TRANSITIONS in Order.js.
    const workflowVersion = requestedWorkflow === 'classic' ? 'classic' : 'quotation';
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Items are required' });
    }
    if (!shippingAddress || !String(shippingAddress).trim()) {
      return res.status(400).json({ message: 'Shipping address is required' });
    }

    const skus = items.map((it) => it.sku);
    const inventoryDocs = await Inventory.find({ sku: { $in: skus }, isActive: true });
    const inventoryBySku = new Map(inventoryDocs.map((inv) => [inv.sku, inv]));

    // Pre-flight: validate SKUs exist + quantities are positive
    for (const it of items) {
      if (!it?.sku) return res.status(400).json({ message: 'Item SKU is required' });
      const qty = Number(it.quantity);
      if (!Number.isFinite(qty) || qty <= 0) return res.status(400).json({ message: 'Invalid quantity' });
      const inv = inventoryBySku.get(it.sku);
      if (!inv) return res.status(400).json({ message: `Invalid SKU: ${it.sku}` });
    }

    // Atomic AVAILABLE stock check (stock - reservedStock >= needed). Two
    // shoppers trying to grab the last unit of the same SKU now race-safely
    // resolve via the conditional $inc in reserveStockForOrder.
    const stockCheck = await validateOrderStock(items);
    if (!stockCheck.ok) {
      return res.status(400).json({
        message: 'Insufficient stock for one or more items',
        errors: stockCheck.errors,
      });
    }

    const totalQty = items.reduce((sum, it) => sum + Number(it.quantity), 0);
    const isBulk = totalQty >= BULK_THRESHOLD;

    let subtotalBeforeDiscount = 0;
    const orderItems = [];
    for (const it of items) {
      const qty = Number(it.quantity);
      const inv = inventoryBySku.get(it.sku);
      let customization = it.customization || {};

      // ─── Resolve fabric surcharge (server-authoritative) ──────────────
      // The customer can claim any fabric code; we look it up against the
      // product's fabrics[] array and apply the priceModifier from there.
      // If the code doesn't match, the surcharge is silently dropped (the
      // base price still applies) and fabricLabel stays empty.
      let fabricMod = 0;
      let fabricLabel = '';
      let fabricCode = it.customization?.fabric || '';
      if (fabricCode && Array.isArray(inv.fabrics) && inv.fabrics.length) {
        const match = inv.fabrics.find((f) => f.code === fabricCode);
        if (match) {
          fabricMod = Number(match.priceModifier) || 0;
          fabricLabel = match.label || '';
        } else {
          fabricCode = ''; // unknown code → discard
        }
      }

      let shirtTypeMod = 0;
      let shirtTypeCode = customization.shirtType || '';
      if (shirtTypeCode && Array.isArray(inv.shirtTypes) && inv.shirtTypes.length) {
        const match = inv.shirtTypes.find((t) => t.code === shirtTypeCode);
        if (match) {
          shirtTypeMod = Number(match.priceModifier) || 0;
        } else {
          shirtTypeCode = '';
        }
      }

      customization = {
        ...customization,
        productCategory: resolveProductCategory({
          category: customization.productCategory,
          productKey: inv.productKey,
          name: inv.name,
        }),
        basePrice: ['cotton_shirt', 'polyester_wearable', 'tote', 'mug'].includes(customization.productCategory)
          ? undefined
          : Number(inv.price) || 0,
        fabric: fabricCode,
        fabricLabel,
        fabricPriceModifier: fabricMod,
        shirtType: shirtTypeCode,
        shirtTypePriceModifier: shirtTypeMod,
      };

      const unitPriceWithPricing = estimateUnitPrice({
        name: inv.name,
        customization,
      }).unit;
      subtotalBeforeDiscount += qty * unitPriceWithPricing;
      if (qty >= BULK_DISCOUNT_THRESHOLD) {
        subtotalBeforeDiscount -= qty * BULK_DISCOUNT_PER_ITEM;
      }

      // ─── Offload large design previews to Cloudinary ──────────────────
      // In production, base64 previews bloat MongoDB; we upload and replace
      // the data URL with a CDN URL. In dev (Cloudinary not configured),
      // uploadImage returns the input unchanged so the snapshot still
      // works for local testing.
      if (
        customization.previewImage &&
        typeof customization.previewImage === 'string' &&
        customization.previewImage.startsWith('data:')
      ) {
        try {
          const url = await uploadImage(customization.previewImage, {
            folder: 'designs/orders',
            tags: [inv.sku, 'design-preview'],
          });
          customization = { ...customization, previewImage: url };
        } catch (err) {
          console.warn('Design preview upload failed (keeping base64):', err.message);
        }
      }

      // Keep uploaded artwork as individually retrievable files instead of
      // embedding large base64 images repeatedly in MongoDB. Preserve the
      // complete layer metadata in designConfig and replace only inline image
      // payloads with durable asset URLs (also update the legacy image field).
      const savedArtwork = new Map();
      const persistArtwork = async (value) => {
        if (typeof value !== 'string' || !/^data:image\//i.test(value)) return value;
        if (!savedArtwork.has(value)) {
          savedArtwork.set(value, uploadImage(value, { folder: 'designs/order-elements' }));
        }
        return savedArtwork.get(value);
      };
      if (typeof customization.image === 'string' && customization.image.startsWith('data:image/')) {
        customization = { ...customization, image: await persistArtwork(customization.image) };
      }
      const savedElements = customization.designConfig?.designElements;
      let savedSettings = customization.designConfig?.settings;
      if (savedSettings && typeof savedSettings.image === 'string' && savedSettings.image.startsWith('data:image/')) {
        savedSettings = { ...savedSettings, image: await persistArtwork(savedSettings.image) };
      }
      if (Array.isArray(savedElements)) {
        const designElements = await Promise.all(savedElements.map(async (element) => {
          if (!element || !['image', 'icon'].includes(element.type) || typeof element.content !== 'string') return element;
          // Keep this symbolic reference so an image is stored once even in
          // deployments without external object storage. Staff download views
          // resolve it from customization.image when presenting the layer.
          if (element.content === '__CUSTOMATE_PRIMARY_IMAGE__') return element;
          const content = await persistArtwork(element.content);
          return content === element.content ? element : { ...element, content };
        }));
        customization = {
          ...customization,
          designConfig: { ...customization.designConfig, settings: savedSettings, designElements },
        };
      } else if (savedSettings !== customization.designConfig?.settings) {
        customization = {
          ...customization,
          designConfig: { ...customization.designConfig, settings: savedSettings },
        };
      }

      orderItems.push({
        sku: inv.sku,
        name: inv.name,
        quantity: qty,
        unitPrice: unitPriceWithPricing,
        customization,
      });
    }

    // ─── Apply coupon (if any) ──────────────────────────────────────────
    // Validate the customer-supplied code against the full eligibility
    // matrix BEFORE we save the order. Discount is computed pure-functionally
    // and frozen into the order — even if the coupon is later edited, this
    // order's discount won't change.
    // ─── Classify urgency from requested delivery date ──────────────────
    // Done BEFORE discount logic so the rush fee gets included in the
    // pre-discount subtotal — coupons then discount the *combined* total,
    // which matches what the customer sees in the checkout preview.
    let urgencySnapshot = {
      tier: 'standard',
      leadTimeDays: 0,
      rushFee: 0,
      productionPriority: 'medium',
      requestedDeliveryDate: null,
    };
    if (requestedDeliveryDate) {
      const cls = classifyUrgency(requestedDeliveryDate);
      if (!cls.ok) {
        return res.status(400).json({
          message: `Delivery date error: ${cls.reason}`,
          deliveryDateError: true,
        });
      }
      // Soft capacity guard — race-checked again right before save below.
      const cap = await checkCapacity(cls.tier, requestedDeliveryDate);
      if (!cap.ok) {
        return res.status(409).json({
          message: cap.reason,
          deliveryDateError: true,
          tierSaturated: true,
        });
      }
      const rushFee = calculateRushFee(subtotalBeforeDiscount, cls.tier);
      urgencySnapshot = {
        tier: cls.tier,
        leadTimeDays: cls.leadTimeDays,
        rushFee,
        productionPriority: cls.productionPriority,
        requestedDeliveryDate: new Date(requestedDeliveryDate),
      };
      // Fold the rush fee into the subtotal so coupon math sees the right base.
      subtotalBeforeDiscount += rushFee;
    }

    // ─── Shipping fee (server-authoritative) ────────────────────────────
    // Pickup is always free. Delivery follows the free-over-₱500 threshold.
    // Computed here so the frontend can't tamper with the total.
    const itemsSubtotal = subtotalBeforeDiscount - (urgencySnapshot.rushFee || 0);
    const shippingFee = deliveryMethod === 'pickup'
      ? PICKUP_FEE
      : itemsSubtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE_UNDER_THRESHOLD;
    // Add shipping into the pre-discount subtotal so coupon math sees a
    // total that includes shipping — same as how rush already works.
    subtotalBeforeDiscount += shippingFee;

    let totalPrice = subtotalBeforeDiscount;
    let appliedCoupon = null;
    let discountAmount = 0;
    if (couponCode && String(couponCode).trim()) {
      const cv = await validateCoupon({
        code: couponCode,
        cartItems: orderItems,
        customerId: req.user.userId,
      });
      if (!cv.valid) {
        return res.status(400).json({
          message: `Coupon error: ${cv.reason}`,
          couponError: cv.code,
        });
      }
      appliedCoupon = cv.coupon;
      discountAmount = cv.discount.amount || 0;
      totalPrice = Math.max(0, subtotalBeforeDiscount - discountAmount);
    }

    const order = new Order({
      customer: req.user.userId,
      items: orderItems,
      totalQty,
      totalPrice,
      subtotalBeforeDiscount,
      isBulk,
      shippingAddress: String(shippingAddress).trim(),
      contactPhone: contactPhone ? String(contactPhone).trim() : undefined,
      notes: notes ? String(notes).trim() : undefined,
      // Workflow version drives every downstream gate. Quotation orders
      // skip payment validation here — payment happens AFTER the admin
      // sends a quote and the customer accepts it.
      workflowVersion,
      paymentMethod: paymentMethod || (workflowVersion === 'quotation' ? '' : 'cod'),
      // Quotation orders start at quote_requested, not pending. There's no
      // payment at checkout — the customer is just submitting a request.
      status: workflowVersion === 'quotation' ? 'quote_requested' : 'pending',
      paymentStatus: workflowVersion === 'quotation'
        ? 'pending'  // No payment expected yet on quote_requested
        : (paymentMethod === 'cod' ? 'pending' : 'awaiting_payment'),
      requiredPayment: workflowVersion === 'quotation' ? 0 : (isBulk ? totalPrice * BULK_PAYMENT_RATIO : totalPrice),
      paidAmount: 0, // Will be updated after successful payment
      // Coupon snapshot — frozen at placement so future coupon edits don't
      // retroactively change this order's discount.
      couponCode: appliedCoupon?.code || '',
      couponName: appliedCoupon?.name || '',
      couponType: appliedCoupon?.type || '',
      discountAmount,
      // Urgency snapshot — frozen at placement. productionPriority drives
      // the admin queue sort order automatically via existing indexes.
      requestedDeliveryDate: urgencySnapshot.requestedDeliveryDate,
      urgencyTier: urgencySnapshot.tier,
      rushFeeAmount: urgencySnapshot.rushFee,
      shippingFee,
      leadTimeDays: urgencySnapshot.leadTimeDays,
      productionPriority: urgencySnapshot.productionPriority,
      // Pickup vs delivery (panel revision #11) — drives the post-Ready pipeline.
      deliveryMethod: deliveryMethod === 'pickup' ? 'pickup' : 'delivery',
      paymentDetails: {
        ...paymentDetails,
        ewalletPhone: paymentDetails?.phoneNumber // Store e-wallet phone for verification
      }
    });

    console.log('Order object before save:', JSON.stringify(order, null, 2));
    await order.save();
    console.log('Order saved successfully');

    // Mark any active abandoned-cart row as recovered so the sweeper stops
    // emailing the customer about a cart they just converted. Non-fatal.
    try {
      await markRecovered(req.user.userId, order._id);
    } catch (err) {
      console.warn('markRecovered failed (non-fatal):', err.message);
    }

    // ─── Redeem the coupon AFTER the order is saved ────────────────────
    // Race-safe atomic increment of usedCount. If the global limit was just
    // claimed by another customer between our validate() and this redeem(),
    // we get GLOBAL_LIMIT back — roll back the whole order so we don't
    // discount without consuming a slot.
    if (appliedCoupon) {
      try {
        await redeemCoupon({
          coupon: appliedCoupon,
          order,
          customer: req.user.userId,
          discountAmount,
          subtotal: subtotalBeforeDiscount,
        });
      } catch (err) {
        // Roll back — release stock reservation too
        console.error('Coupon redeem failed, rolling back order:', err.message);
        await Order.findByIdAndDelete(order._id);
        return res.status(409).json({
          message: err.code === 'GLOBAL_LIMIT'
            ? 'This coupon just reached its limit — please remove it and retry'
            : 'Could not apply coupon — please retry',
          couponError: err.code || 'REDEEM_FAILED',
        });
      }
    }

    // Send notifications only for COD orders initially
    // E-wallet notifications will be sent after successful payment
    if (paymentMethod === 'cod') {
      try {
        const notificationService = req.app.get('notificationService');
        if (notificationService) {
          // Notify customer of order confirmation
          await notificationService.notifyOrderConfirmation(order, req.user.userId);
          // Notify admins of new order
          await notificationService.notifyNewOrder(order);
          console.log('Notifications sent successfully for COD order');
        }
      } catch (notifErr) {
        console.error('Notification error (non-fatal):', notifErr.message);
      }
    } else {
      console.log('E-wallet order created - notifications will be sent after payment confirmation');
    }

    // Rush-order admin alert (panel revision #7). Fired whenever urgency tier
    // is rush or priority so the manager sees a high-priority notification
    // immediately — not buried in the standard new-order list.
    if (['rush', 'priority'].includes(urgencySnapshot.tier)) {
      try {
        const { default: Notification } = await import('../models/Notification.js');
        await Notification.create({
          type: 'rush_order',
          title: `⚡ Rush order placed (#${String(order._id).slice(-6)})`,
          message: `${totalQty} item(s) — lead time ${urgencySnapshot.leadTimeDays} day(s). Rush fee ₱${urgencySnapshot.rushFee}.`,
          target: 'admin',
          relatedData: { orderId: String(order._id), amount: order.totalPrice, status: urgencySnapshot.tier },
          priority: 'urgent',
        });
      } catch (e) { /* non-fatal */ }
    }

    // Auto-create the order chat room with a welcome message. Quotation
    // orders post a detailed intro that explains next steps; classic
    // orders get a plain "we received your order" line.
    try {
      if (workflowVersion === 'quotation') {
        const est = estimateOrderTotal(orderItems, { rush: !!req.body.rush });
        await postSystemMessage({
          orderId: order._id,
          body:
            `📝 New order request received\n\n` +
            `We'll review your design and send a final quote here shortly. ` +
            `Once you accept the quote and pay the 50% downpayment, production will start. ` +
            `The remaining 50% balance is due before release.\n\n` +
            `Estimated total: ₱${est.total.toLocaleString()} (final price set by the store).`,
          meta: { type: 'quote_intro', estimate: est },
        });
      } else {
        await postSystemMessage({
          orderId: order._id,
          body: `✅ Order received — we'll be in touch shortly.`,
          meta: { type: 'order_received' },
        });
      }
    } catch (chatErr) {
      console.error('Auto-create chat message failed (non-fatal):', chatErr.message);
    }

    // Trigger real-time admin notification via Socket.io
    try {
      const io = req.app.get('io');
      if (io) {
        // Emit new order event to all connected admin clients
        io.emit('order:new', {
          id: order._id,
          orderNumber: order.orderNumber || `CM-${order._id.toString().slice(-8)}`,
          totalAmount: order.totalPrice,
          items: order.items,
          customerName: req.user.name,
          customerEmail: req.user.email,
          createdAt: order.createdAt,
          paymentMethod: order.paymentMethod,
          isBulk: order.isBulk
        });
        console.log('Real-time order notification sent via Socket.io');
      }
    } catch (socketErr) {
      console.error('Socket.io notification error (non-fatal):', socketErr.message);
    }

    // RESERVE stock for ALL orders (COD + e-wallet). Stock is not actually
    // deducted until payment is confirmed (e-wallet webhook) or the order is
    // marked shipped (admin status change). Until then, reserved stock just
    // prevents other shoppers from claiming the same units.
    //
    // Writes a StockMovement of type 'reservation' so the inventory page
    // shows the activity. Race-safe via the conditional $inc inside.
    const reservation = await reserveStockForOrder({
      order,
      actor: { userId: req.user.userId, name: req.user.name, role: req.user.role },
    });
    if (reservation.failed.length > 0) {
      // Extremely rare — someone else grabbed the last units between our
      // validateOrderStock() check and the reserve call. Roll back the
      // order so we don't sell phantom stock.
      await Order.findByIdAndDelete(order._id);
      return res.status(409).json({
        message: 'Stock was claimed by another order just now. Please retry.',
        skus: reservation.failed,
      });
    }
    console.log(`Reserved stock for ${reservation.reserved} items on order ${order._id}`);
    // Write order audit log for the create event so timeline starts cleanly
    await OrderAuditLog.create({
      order: order._id,
      orderRef: String(order._id).slice(-6),
      type: 'created',
      to: order.status,
      note: `${order.totalQty} units / ${paymentMethod}`,
      performedBy: req.user.userId,
      performedByName: req.user.name || '',
      performedByRole: req.user.role || '',
    }).catch(() => {});

    // Kick off the chat thread with a welcoming system message so the
    // customer can see the chat is live and ready for questions.
    try {
      const { postSystemMessage } = await import('./chat.js');
      await postSystemMessage({
        orderId: order._id,
        body: `Welcome! Your order #${String(order._id).slice(-6)} has been received. You can message us here any time about this order — production updates will also appear in this thread automatically.`,
        meta: { status: 'pending' },
      });
    } catch { /* non-fatal */ }

    // Fire customer confirmation email — best-effort, never blocks the
    // order from being placed. The mail helper logs but doesn't throw.
    sendOrderPlaced({
      user: await User.findById(req.user.userId).select('name email').lean(),
      order,
    }).catch((err) => console.error('Order-placed email failed:', err?.message));

    const user = await User.findById(req.user.userId);
    if (user && isBulk) {
      try {
        // Port 587 + STARTTLS — Render free tier blocks 465.
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST || 'smtp.gmail.com',
          port: Number(process.env.SMTP_PORT) || 587,
          secure: false,
          requireTLS: true,
          auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
          },
          connectionTimeout: 8000,
          greetingTimeout: 8000,
          socketTimeout: 15000,
        });
        await transporter.sendMail({
          from: process.env.SMTP_FROM || process.env.SMTP_USER,
          to: user.email,
          subject: 'Bulk Order Confirmation',
          text: `Your bulk order (${order._id}) has been received. Total items: ${totalQty}, Total price: ₱${totalPrice.toFixed(2)}. 50% payment (₱${(totalPrice * BULK_PAYMENT_RATIO).toFixed(2)}) is required to proceed.`
        });
      } catch (mailErr) {
        console.error('Failed to send bulk order email:', mailErr);
      }
    }

    res.status(201).json(toOrderDto(order));
  } catch (err) {
    console.error('Create order error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * Customer self-cancel (panel revision #10).
 *
 * The customer can cancel their own order, but only BEFORE production starts.
 * Once status hits in_production, ready, out_for_delivery, for_pickup, etc.
 * the cancel button is disabled in the UI and this route returns 409. A
 * reason is required so the admin sees why.
 */
router.post('/:id/customer-cancel', authMiddleware, async (req, res) => {
  try {
    const { reason } = req.body || {};
    const cleanReason = (reason || '').trim();
    if (!cleanReason) {
      return res.status(400).json({ message: 'A reason is required to cancel.' });
    }

    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });
    if (String(order.customer) !== String(req.user.userId)) {
      return res.status(403).json({ message: 'Not your order' });
    }

    const { CUSTOMER_CANCEL_LOCKED_STATUSES } = await import('../models/Order.js');
    if (CUSTOMER_CANCEL_LOCKED_STATUSES.includes(order.status)) {
      return res.status(409).json({
        message: 'This order can no longer be cancelled because production has already started. Please contact support if you need help.',
        locked: true,
      });
    }

    // Loophole guard #4: a fully-paid order can't be self-cancelled — that
    // would leave money in our pocket with no refund flag. Customer must
    // contact support so admin can issue the refund through the right
    // channel (PayMongo, manual etc.) and update the order accordingly.
    if (order.paymentStatus === 'paid' || (order.paidAmount && order.paidAmount > 0)) {
      return res.status(409).json({
        message: 'This order has already been paid. Please message the store to request a refund — we\'ll cancel and refund it together.',
        paidLocked: true,
      });
    }

    const previousStatus = order.status;
    const actor = await actorSnapshot(req);

    await restoreInventoryFor(order, { userId: req.user.userId, name: req.user.name, role: 'customer' }, 'Customer self-cancel');
    if (order.inventoryConsumed) {
      order.inventoryConsumed = false;
      order.inventoryConsumedAt = null;
    }
    if (order.couponCode) {
      await releaseCouponForOrder({ order, reason: 'Customer cancelled' }).catch(() => {});
    }

    order.status = 'cancelled';
    order.cancellationReason = cleanReason;
    order.cancelledAt = new Date();
    order.cancelledBy = req.user.userId;
    await order.save();

    await OrderAuditLog.create({
      order: order._id,
      orderRef: String(order._id).slice(-6),
      type: 'cancelled',
      from: previousStatus,
      to: 'cancelled',
      reason: cleanReason,
      note: 'Customer self-cancel',
      ...actor,
    }).catch(() => {});

    // Loophole guard #5: notify admin so the manager sees the bell + can
    // verify inventory was released. Plus mirror the customer notification
    // path so the customer's own bell shows the cancellation event.
    try {
      const { default: Notification } = await import('../models/Notification.js');
      await Notification.create({
        type: 'order_cancelled',
        title: 'Customer cancelled an order',
        message: `Order #${String(order._id).slice(-6)} — reason: ${cleanReason.slice(0, 180)}`,
        target: 'admin',
        relatedData: { orderId: String(order._id), status: 'cancelled', amount: order.totalPrice },
        priority: 'high',
      });
    } catch { /* non-fatal */ }
    await notifyCustomerOfStatus(order, 'cancelled', cleanReason);

    res.json(toOrderDto(order));
  } catch (err) {
    console.error('Customer-cancel error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Update order status (admin only)
router.put('/:id/status', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { status, reason, note, override } = req.body;
    const allowed = [
      'pending', 'approved', 'in_production', 'ready',
      'out_for_delivery', 'for_pickup', 'completed',
      'shipped', 'delivered', 'rejected', 'cancelled',
    ];
    if (!allowed.includes(status)) return res.status(400).json({ message: 'Invalid status' });

    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const previousStatus = order.status;
    if (previousStatus === status) {
      return res.json(toOrderDto(order));
    }

    // ─── State-machine + pre-condition gate ────────────────────────────
    // Loaded from the model so single PUT, bulk-status and the production
    // routes all share one source of truth for what's a legal move.
    const { VALID_TRANSITIONS, checkTransitionPrecondition, atomicallyTransitionStatus } =
      await import('../models/Order.js');
    const allowedNext = VALID_TRANSITIONS[previousStatus] || [];
    if (!allowedNext.includes(status)) {
      // Override clause: admin can force any move by passing override=true
      // AND a note. The audit row captures the override so it's visible to
      // anyone reviewing the chain. Without override the move is rejected.
      if (!(override && note && String(note).trim())) {
        return res.status(409).json({
          message: `An order in "${previousStatus}" cannot transition directly to "${status}". Allowed next: ${allowedNext.join(', ') || 'none (terminal)'}. Pass override=true with a note to force.`,
          code: 'INVALID_TRANSITION',
          allowedNext,
        });
      }
    }

    const pre = checkTransitionPrecondition(order, status, { reason, override });
    if (!pre.ok) {
      return res.status(409).json({ message: pre.message, code: pre.code });
    }

    const actor = await actorSnapshot(req);

    // Inventory side-effects on status transitions:
    //   pending → approved: CONSUME stock (deduct real on-hand, log a 'sale'
    //                       movement). Approval is the commitment point —
    //                       admin has accepted the order so stock should
    //                       reflect that immediately, not wait for shipping.
    //   approved → in_production/ready/shipped/delivered: no-op if already
    //                       consumed at approval; otherwise consume now.
    //   any → cancelled/rejected: restore (release reservation OR reverse the
    //                       sale if it was already consumed) + release coupon.
    //   shipped/delivered → returned/cancelled: restock as customer return.
    const consumeStatuses = ['approved', 'in_production', 'ready', 'shipped', 'delivered', 'completed'];
    if ((status === 'rejected' || status === 'cancelled') &&
        previousStatus !== 'rejected' && previousStatus !== 'cancelled') {
      await restoreInventoryFor(order, { userId: req.user.userId, name: actor.performedByName, role: req.user.role }, `Status ${previousStatus} → ${status}`);
      // If stock was already consumed, the restoreInventoryFor path needs
      // to know — flip the flag back so future activity is consistent.
      if (order.inventoryConsumed) {
        order.inventoryConsumed = false;
        order.inventoryConsumedAt = null;
      }
      if (order.couponCode) {
        await releaseCouponForOrder({ order, reason: `Order ${status}` }).catch((err) =>
          console.error('Coupon release failed:', err.message)
        );
      }
    } else if (consumeStatuses.includes(status) && !order.inventoryConsumed) {
      // First time we cross into the committed-fulfilment zone — convert
      // reservation into real stock deduction and log a 'sale' movement per
      // SKU. Marking the order means subsequent transitions skip this step.
      await consumeReservedForOrder({
        order,
        actor: { userId: req.user.userId, name: actor.performedByName, role: req.user.role },
        reason: `Order ${status} (#${String(order._id).slice(-6)})`,
      });
      order.inventoryConsumed = true;
      order.inventoryConsumedAt = new Date();
    }

    // ─── Auto-assign on approval ──────────────────────────────────────
    // Fires on every transition that commits the order to the floor:
    //   downpayment_paid → staff sees it in their inbox as soon as the
    //                      deposit clears, giving lead time before formal
    //                      approval. For the quotation flow this is the
    //                      earliest moment we know production will run.
    //   approved         → classic-flow entry point to the floor.
    //   in_production    → fallback for orders that skipped approval.
    //
    // Routing policy:
    //   * autoAssignEnabled=true AND ≥1 staff → pick lowest load.
    //   * autoAssignEnabled=false AND EXACTLY 1 active staff → still route
    //     to them (single-operator fallback). There's no decision for the
    //     admin to make, so forcing a toggle is pure busywork.
    //   * Otherwise → leave unassigned; admin can pick manually.
    if (
      (status === 'downpayment_paid' || status === 'approved' || status === 'in_production') &&
      !order.assignedTo
    ) {
      try {
        const { default: SystemConfig } = await import('../models/SystemConfig.js');
        const cfg = await SystemConfig.getOrCreate();
        const candidates = await User.find({ role: 'production_staff', status: 'active' })
          .select('_id name')
          .lean();
        // Single-operator fallback — one staff member, always route to
        // them, regardless of the autoAssignEnabled toggle. The toggle
        // is only meaningful when there are two or more operators to
        // balance between.
        const singleOperatorMode = candidates.length === 1;
        if ((cfg.autoAssignEnabled || singleOperatorMode) && candidates.length > 0) {
          let picked;
          let noteSuffix;
          if (singleOperatorMode) {
            // Zero aggregation work needed — there's only one choice.
            picked = candidates[0];
            noteSuffix = 'single active operator';
          } else {
            // Count active+queued tasks per candidate
            const ids = candidates.map((c) => c._id);
            const Order = (await import('../models/Order.js')).default;
            const loadAgg = await Order.aggregate([
              {
                $match: {
                  assignedTo: { $in: ids },
                  status: { $in: ['approved', 'in_production'] },
                  blockerStatus: { $ne: 'active' },
                },
              },
              { $group: { _id: '$assignedTo', n: { $sum: 1 } } },
            ]);
            const loadMap = Object.fromEntries(loadAgg.map((r) => [String(r._id), r.n]));
            // Pick lowest load; tie-break alphabetically by name for determinism
            const ranked = [...candidates].sort((a, b) => {
              const la = loadMap[String(a._id)] || 0;
              const lb = loadMap[String(b._id)] || 0;
              if (la !== lb) return la - lb;
              return (a.name || '').localeCompare(b.name || '');
            });
            picked = ranked[0];
            noteSuffix = 'lowest load';
          }
          order.assignedTo = picked._id;
          // Audit row so admin can see this was algorithmic, not manual
          try {
            const ProductionLog = (await import('../models/ProductionLog.js')).default;
            await ProductionLog.create({
              order: order._id,
              orderRef: String(order._id).slice(-6),
              type: 'assigned',
              to: picked._id,
              note: `Auto-assigned to ${picked.name} (${noteSuffix}) on ${status}`,
              performedBy: req.user.userId,
              performedByName: actor.performedByName,
              performedByRole: req.user.role,
            });
          } catch {/* non-fatal */}
        }
      } catch (err) {
        console.warn('Auto-assign skipped:', err.message);
      }
    }

    // Atomic flip — guarantees only one PUT can move the order from
    // `previousStatus` to `status` even under double-click or two-tab races.
    // The losing call gets `null` back and returns 409 cleanly without
    // running side effects twice.
    const extraSet = {};
    if (status === 'rejected') extraSet.rejectionReason = (reason || '').trim();
    if (status === 'cancelled') {
      extraSet.cancellationReason = (reason || '').trim();
      extraSet.cancelledAt = new Date();
      extraSet.cancelledBy = req.user.userId;
    }
    if (status === 'completed') extraSet.completedAt = new Date();
    const won = await atomicallyTransitionStatus(Order, order._id, previousStatus, status, extraSet);
    if (!won) {
      return res.status(409).json({
        message: 'Another change to this order just landed first — please refresh.',
        code: 'TRANSITION_LOST_RACE',
      });
    }
    // Refresh local doc so the rest of the side effects see the new state.
    Object.assign(order, won.toObject());

    await OrderAuditLog.create({
      order: order._id,
      orderRef: String(order._id).slice(-6),
      type: status === 'cancelled' ? 'cancelled' : 'status_changed',
      from: previousStatus,
      to: status,
      reason: reason || '',
      note: note || '',
      ...actor,
    }).catch((err) => console.error('Audit log write failed:', err.message));

    // Customer-facing structured notification — one helper covers every
    // status transition so the bell + email stays consistent regardless of
    // which route flipped the status.
    await notifyCustomerOfStatus(order, status, reason);

    // Customer-facing status-change email — best-effort, non-blocking
    User.findById(order.customer).select('name email').lean()
      .then((customer) => sendOrderStatusUpdate({ user: customer, order, from: previousStatus, to: status }))
      .catch((err) => console.error('Status email failed:', err?.message));

    // Mobile push notification — fire-and-forget, never blocks the response
    const pushContent = getPushContentForStatus(status);
    if (pushContent) {
      const customerId = order.customer?._id ?? order.customer;
      sendPushToUser(customerId, {
        ...pushContent,
        data: { orderId: String(order._id), screen: 'OrderDetails' },
      });
    }
    
    // Populate customer for downstream socket emit (no notification here —
    // notifyCustomerOfStatus above already handled the bell + chat + email.
    // Calling notifyOrderStatusUpdate too created DUPLICATE notifications,
    // verified live via auditPipeline.js: customer was getting two bell rings
    // per transition ("Order approved" + "Order APPROVED"). Removed.)
    await order.populate('customer');
    
    res.json(toOrderDto(order));
  } catch (err) {
    console.error('Update order status error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * GET /api/orders/stats/summary  (admin)
 *
 * Top-line KPI tiles for the orders dashboard. Computed in one aggregation
 * pipeline to keep the dashboard snappy.
 */
router.get('/stats/summary', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const endOfToday = new Date(startOfToday);
    endOfToday.setUTCHours(23, 59, 59, 999);
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [todayCount, todayRevenueAgg, pendingCount, awaitingPaymentCount, refundedAgg, byStatus, byPayment] =
      await Promise.all([
        Order.countDocuments({ createdAt: { $gte: startOfToday, $lte: endOfToday } }),
        Order.aggregate([
          { $match: { createdAt: { $gte: startOfToday, $lte: endOfToday }, paymentStatus: 'paid' } },
          { $group: { _id: null, total: { $sum: '$totalPrice' } } },
        ]),
        Order.countDocuments({ status: 'pending' }),
        Order.countDocuments({ paymentStatus: { $in: ['awaiting_payment', 'partial'] } }),
        Order.aggregate([
          { $match: { refundedAt: { $gte: sevenDaysAgo } } },
          { $group: { _id: null, total: { $sum: '$refundedAmount' }, count: { $sum: 1 } } },
        ]),
        Order.aggregate([
          { $group: { _id: '$status', count: { $sum: 1 } } },
        ]),
        Order.aggregate([
          { $group: { _id: '$paymentStatus', count: { $sum: 1 } } },
        ]),
      ]);

    res.json({
      todayCount,
      todayRevenue: todayRevenueAgg[0]?.total || 0,
      pendingCount,
      awaitingPaymentCount,
      refunded7d: {
        amount: refundedAgg[0]?.total || 0,
        count: refundedAgg[0]?.count || 0,
      },
      byStatus,
      byPayment,
    });
  } catch (err) {
    console.error('Order stats error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * POST /api/orders/bulk-status  (admin)
 * Body: { orderIds: [], status, reason? }
 *
 * Applies a status change to many orders in one call. Each order writes its
 * own audit row (typed as `bulk_action` so admins can filter for them).
 * Inventory restore runs per-order so the side-effects stay correct.
 */
router.post('/bulk-status', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { orderIds, status, reason } = req.body;
    if (!Array.isArray(orderIds) || orderIds.length === 0) {
      return res.status(400).json({ message: 'orderIds array required' });
    }
    // Loophole guard: bulk allow-list must match the single-PUT allow-list so
    // the new post-Ready statuses can also be applied in bulk.
    const allowed = [
      'approved', 'in_production', 'ready',
      'out_for_delivery', 'for_pickup', 'completed',
      'shipped', 'delivered', 'cancelled', 'rejected',
    ];
    if (!allowed.includes(status)) {
      return res.status(400).json({ message: 'Invalid status for bulk action' });
    }
    // Reason still required for reject/cancel even in bulk.
    if ((status === 'rejected' || status === 'cancelled') && !(reason && String(reason).trim())) {
      return res.status(400).json({
        message: `A reason is required when ${status === 'rejected' ? 'rejecting' : 'cancelling'} orders.`,
      });
    }

    const { VALID_TRANSITIONS, checkTransitionPrecondition, atomicallyTransitionStatus } =
      await import('../models/Order.js');
    const actor = await actorSnapshot(req);
    const results = [];
    for (const id of orderIds) {
      try {
        const order = await Order.findById(id);
        if (!order) {
          results.push({ id, ok: false, error: 'not found' });
          continue;
        }
        const prev = order.status;
        if (prev === status) {
          results.push({ id, ok: true, skipped: true });
          continue;
        }

        // State-machine + pre-condition gate — same rules as single PUT.
        if (!(VALID_TRANSITIONS[prev] || []).includes(status)) {
          results.push({ id, ok: false, error: `transition ${prev}→${status} not allowed` });
          continue;
        }
        const pre = checkTransitionPrecondition(order, status, { reason });
        if (!pre.ok) {
          results.push({ id, ok: false, error: pre.code });
          continue;
        }

        const bulkConsumeStatuses = [
          'approved', 'in_production', 'ready',
          'out_for_delivery', 'for_pickup', 'completed',
          'shipped', 'delivered',
        ];
        if ((status === 'rejected' || status === 'cancelled') &&
            prev !== 'rejected' && prev !== 'cancelled') {
          await restoreInventoryFor(order);
          if (order.inventoryConsumed) {
            order.inventoryConsumed = false;
            order.inventoryConsumedAt = null;
          }
          if (order.couponCode) {
            await releaseCouponForOrder({ order, reason: `Bulk ${status}` }).catch(() => {});
          }
        } else if (bulkConsumeStatuses.includes(status) && !order.inventoryConsumed) {
          await consumeReservedForOrder({
            order,
            actor: { userId: req.user.userId, name: actor.performedByName, role: req.user.role },
            reason: `Bulk ${status} (#${String(order._id).slice(-6)})`,
          });
          order.inventoryConsumed = true;
          order.inventoryConsumedAt = new Date();
        }

        // Atomic flip — same race protection as single PUT.
        const extraSet = {};
        if (status === 'rejected') extraSet.rejectionReason = String(reason || '').trim();
        if (status === 'cancelled') {
          extraSet.cancellationReason = String(reason || '').trim();
          extraSet.cancelledAt = new Date();
          extraSet.cancelledBy = req.user.userId;
        }
        if (status === 'completed') extraSet.completedAt = new Date();
        const won = await atomicallyTransitionStatus(Order, order._id, prev, status, extraSet);
        if (!won) {
          results.push({ id, ok: false, error: 'lost race' });
          continue;
        }
        Object.assign(order, won.toObject());

        await OrderAuditLog.create({
          order: order._id,
          orderRef: String(order._id).slice(-6),
          type: 'bulk_action',
          from: prev,
          to: status,
          reason: reason || '',
          ...actor,
        }).catch(() => {});

        // Fire the same customer notification the single-PUT path fires —
        // closes the loophole where bulk operations went silent.
        await notifyCustomerOfStatus(order, status, reason);

        results.push({ id, ok: true });
      } catch (err) {
        results.push({ id, ok: false, error: err.message });
      }
    }
    res.json({
      results,
      updated: results.filter((r) => r.ok && !r.skipped).length,
      skipped: results.filter((r) => r.skipped).length,
      failed: results.filter((r) => !r.ok).length,
    });
  } catch (err) {
    console.error('Bulk status error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * POST /api/orders/:id/refund  (admin)
 * Body: { amount, reason, note? }
 *
 * Marks an order as (partially or fully) refunded. We do NOT actually call
 * PayMongo — refunds via gateway need separate API + webhook handling. This
 * endpoint records the admin's intent + amount so reports + customer-facing
 * status reflect it. Operator must reconcile with PayMongo separately.
 */
router.post('/:id/refund', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { amount, reason, note } = req.body;
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ message: 'Refund reason is required' });
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ message: 'amount must be a positive number' });
    }
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    const alreadyRefunded = order.refundedAmount || 0;
    const refundable = (order.paidAmount || order.totalPrice || 0) - alreadyRefunded;
    if (amt > refundable + 0.01) {
      return res.status(400).json({
        message: `Cannot refund ₱${amt} — only ₱${refundable.toFixed(2)} is refundable`,
      });
    }

    order.refundedAmount = alreadyRefunded + amt;
    order.refundedAt = new Date();
    order.refundReason = String(reason).trim();
    // Full refund flips the status. Partial keeps it.
    const isFullRefund = order.refundedAmount >= (order.paidAmount || order.totalPrice || 0) - 0.01;
    const previousStatus = order.status;
    if (isFullRefund) {
      order.status = 'refunded';
      // Return stock + release coupon for full refunds
      if (previousStatus !== 'cancelled' && previousStatus !== 'rejected') {
        await restoreInventoryFor(order);
      }
      if (order.couponCode) {
        await releaseCouponForOrder({ order, reason: 'Order refunded' }).catch((err) =>
          console.error('Coupon release failed:', err.message)
        );
      }
    }
    await order.save();

    const actor = await actorSnapshot(req);
    await OrderAuditLog.create({
      order: order._id,
      orderRef: String(order._id).slice(-6),
      type: 'refunded',
      from: previousStatus,
      to: order.status,
      amount: amt,
      reason: String(reason).trim(),
      note: note || '',
      ...actor,
    });

    // Notify the customer their refund was processed
    User.findById(order.customer).select('name email').lean()
      .then((customer) => sendRefundIssued({ user: customer, order, amount: amt, reason: String(reason).trim() }))
      .catch((err) => console.error('Refund email failed:', err?.message));

    res.json(toOrderDto(order));
  } catch (err) {
    console.error('Refund error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * POST /api/orders/:id/note  (admin)
 * Body: { note }
 * Adds an internal admin note to the audit timeline.
 */
router.post('/:id/note', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { note } = req.body;
    if (!note || !String(note).trim()) {
      return res.status(400).json({ message: 'note is required' });
    }
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });
    const actor = await actorSnapshot(req);
    const log = await OrderAuditLog.create({
      order: order._id,
      orderRef: String(order._id).slice(-6),
      type: 'note',
      note: String(note).trim(),
      ...actor,
    });
    res.status(201).json(log);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * POST /api/orders/:id/courier  (admin)
 *
 * Records courier handoff info — 3rd-party delivery name (Lalamove, LBC,
 * Grab, J&T, etc.), tracking number, optional rider contact, and free-
 * form notes. Saving fires three side effects:
 *   1. OrderAuditLog entry (`courier_assigned` type) for the timeline.
 *   2. System chat message so the customer can see the courier + tracking
 *      number in their order chat and copy it to track on the courier's
 *      own app.
 *   3. Notification bell ring on the customer.
 *
 * Allowed from statuses: 'ready' (pre-handoff staging) and
 * 'out_for_delivery' (admin updating tracking after dispatch).
 */
router.post('/:id/courier', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { name, trackingNumber, trackingUrl, contactPhone, notes } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'courier name is required' });
    }
    if (!trackingNumber || !String(trackingNumber).trim()) {
      return res.status(400).json({ message: 'tracking number is required' });
    }

    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });
    if (order.deliveryMethod === 'pickup') {
      return res.status(400).json({ message: 'Pickup orders have no courier handoff. Use the for_pickup status instead.' });
    }
    if (!['ready', 'out_for_delivery'].includes(order.status)) {
      return res.status(400).json({
        message: `Courier info can only be set on orders that are ready or out for delivery (current: ${order.status}).`,
      });
    }

    order.courier = {
      name: String(name).trim(),
      trackingNumber: String(trackingNumber).trim(),
      trackingUrl: String(trackingUrl || '').trim(),
      contactPhone: String(contactPhone || '').trim(),
      notes: String(notes || '').trim(),
      handedOffAt: new Date(),
      handedOffBy: req.user.userId,
    };
    await order.save();

    const actor = await actorSnapshot(req);
    await OrderAuditLog.create({
      order: order._id,
      orderRef: String(order._id).slice(-6),
      type: 'courier_assigned',
      note: `${order.courier.name} — ${order.courier.trackingNumber}`,
      ...actor,
    });

    // Auto-post a customer-visible system chat message so the customer
    // can see + copy the tracking number from their order chat. The
    // body is intentionally information-dense — once the customer hits
    // their order chat they have everything they need.
    try {
      const { postSystemMessage } = await import('./chat.js');
      const bodyParts = [
        `Courier confirmed: **${order.courier.name}**`,
        `Tracking: \`${order.courier.trackingNumber}\``,
      ];
      if (order.courier.trackingUrl) bodyParts.push(`Track here: ${order.courier.trackingUrl}`);
      if (order.courier.contactPhone) bodyParts.push(`Rider: ${order.courier.contactPhone}`);
      if (order.courier.notes) bodyParts.push(`Note: ${order.courier.notes}`);
      await postSystemMessage({
        orderId: order._id,
        body: bodyParts.join(' · '),
        meta: { kind: 'courier', name: order.courier.name, trackingNumber: order.courier.trackingNumber },
      });
    } catch { /* non-fatal */ }

    // Bell notification — separate from the chat so the customer's
    // unread badge increments even if they haven't opened the order.
    try {
      const { default: Notification } = await import('../models/Notification.js');
      await Notification.create({
        type: 'order_status_update',
        title: 'Courier assigned',
        message: `${order.courier.name} — ${order.courier.trackingNumber}`,
        target: 'customer',
        user: order.customer,
        relatedData: { orderId: String(order._id), status: order.status },
        priority: 'normal',
      });
    } catch { /* non-fatal */ }

    res.json({ ok: true, courier: order.courier });
  } catch (err) {
    console.error('POST /orders/:id/courier error:', err);
    res.status(500).json({ message: err.message || 'Server error' });
  }
});

/**
 * GET /api/orders/:id/history  (admin)
 * Full audit trail for one order, newest first.
 */
router.get('/:id/history', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const logs = await OrderAuditLog.find({ order: req.params.id })
      .sort({ createdAt: -1 })
      .limit(200);
    res.json(logs);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * Customer-safe timeline of an order. The full audit log includes internal
 * actors and notes that aren't appropriate for the customer to see. This
 * endpoint returns a curated, plain-English event list:
 *
 *   - Order received
 *   - Approved by the store
 *   - Production started → finished (with stage transitions)
 *   - Quality check passed
 *   - Out for delivery / Ready for pickup
 *   - Completed
 *   - Cancelled / Rejected (with the customer-facing reason)
 *
 * Available to: the order's owner (always) and admin/staff (for support).
 */
router.get('/:id/timeline', authMiddleware, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id).select('customer');
    if (!order) return res.status(404).json({ message: 'Order not found' });
    const ownsOrder = String(order.customer) === String(req.user.userId);
    const isStaff = req.user.role === 'admin' || req.user.role === 'production_staff';
    if (!ownsOrder && !isStaff) {
      return res.status(403).json({ message: 'Not your order' });
    }

    const logs = await OrderAuditLog.find({ order: req.params.id })
      .sort({ createdAt: 1 })
      .lean();

    // Translate raw audit entries into customer-friendly events. Anything
    // we don't have a translation for is dropped so the customer doesn't
    // see internal jargon.
    const translate = (l) => {
      const at = l.createdAt;
      // Admin who performed the action — we only expose the role label
      // to the customer, never names ("Store team", "Production team").
      const actorLabel = l.performedByRole === 'production_staff' ? 'Production team' : 'Store team';

      if (l.type === 'created') {
        return { at, icon: 'receipt', title: 'Order received', body: 'We received your order and will review it shortly.' };
      }
      if (l.type === 'cancelled') {
        return {
          at,
          icon: 'x',
          title: l.performedByRole === 'customer' ? 'You cancelled this order' : 'Order cancelled',
          body: l.reason ? `Reason: ${l.reason}` : '',
        };
      }
      if (l.type === 'status_changed' || l.type === 'bulk_action') {
        const t = l.to;
        const customerVisible = {
          approved: { title: 'Order approved', body: `${actorLabel} approved your order — it's queued for production.` },
          in_production: { title: 'In production', body: 'Production has started. We\'ll mark it ready as soon as it passes quality check.' },
          ready: { title: 'Production finished', body: 'Your order passed QC. Preparing for ' + (l._noteForCustomer || 'delivery/pickup') + '.' },
          out_for_delivery: { title: 'Out for delivery', body: 'Your order is on its way to you.' },
          for_pickup: { title: 'Ready for pickup', body: 'Your order is ready at the store.' },
          completed: { title: 'Order completed', body: 'Thank you for choosing CustoMate! You can leave a review for each item.' },
          shipped: { title: 'Shipped', body: 'Your order has been shipped.' },
          delivered: { title: 'Delivered', body: 'Your order has been delivered.' },
          rejected: { title: 'Order rejected', body: l.reason ? `Reason: ${l.reason}` : '' },
          refunded: { title: 'Refunded', body: l.reason ? `Reason: ${l.reason}` : '' },
        };
        const m = customerVisible[t];
        if (!m) return null;
        return { at, icon: 'check', title: m.title, body: m.body };
      }
      if (l.type === 'refunded') {
        return { at, icon: 'money', title: 'Refund issued', body: l.reason ? `Reason: ${l.reason}` : `Amount: ₱${l.amount || 0}` };
      }
      return null;
    };

    const events = logs.map(translate).filter(Boolean);
    res.json(events);
  } catch (err) {
    console.error('Timeline error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * GET /api/orders/export.csv?status=&from=&to=
 * Returns a CSV of orders for the given filter. Streamed as text so big
 * exports don't bloat memory.
 */
router.get('/export/csv', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { status, from, to } = req.query;
    const filter = {};
    if (status && status !== 'all') filter.status = status;
    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = new Date(String(from));
      if (to) {
        const t = new Date(String(to));
        t.setUTCHours(23, 59, 59, 999);
        filter.createdAt.$lte = t;
      }
    }

    const orders = await Order.find(filter).sort({ createdAt: -1 }).limit(5000).populate('customer', 'name email');

    const escape = (v) => {
      if (v === undefined || v === null) return '';
      const s = String(v).replace(/"/g, '""');
      return /[",\n\r]/.test(s) ? `"${s}"` : s;
    };
    const header = [
      'Order ID', 'Created', 'Customer Name', 'Customer Email',
      'Items', 'Total Qty', 'Total Price', 'Status',
      'Payment Status', 'Paid Amount', 'Refunded Amount',
      'Is Bulk', 'Shipping Address',
    ].join(',');
    const rows = orders.map((o) => [
      String(o._id).slice(-8),
      new Date(o.createdAt).toISOString(),
      o.customer?.name || '',
      o.customer?.email || '',
      (o.items || []).length,
      o.totalQty || 0,
      o.totalPrice || 0,
      o.status,
      o.paymentStatus,
      o.paidAmount || 0,
      o.refundedAmount || 0,
      o.isBulk ? 'yes' : 'no',
      o.shippingAddress || '',
    ].map(escape).join(','));

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="orders-${new Date().toISOString().slice(0,10)}.csv"`);
    res.send([header, ...rows].join('\n'));
  } catch (err) {
    console.error('Export error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── Delivery / urgency endpoints ──────────────────────────────────────────

/**
 * Static tier table — used by the frontend to render the tier picker without
 * hard-coding business rules in two places.
 */
router.get('/delivery/tiers', (_req, res) => {
  res.json({
    tiers: URGENCY_TIERS.map((t) => ({
      tier: t.tier,
      label: t.label,
      minLeadDays: t.minLeadDays,
      maxLeadDays: t.maxLeadDays,
      surchargePct: t.surchargePct,
      productionPriority: t.productionPriority,
      softCapPerDay: t.softCapPerDay,
      color: t.color,
      description: t.description,
    })),
  });
});

// Public, server-sourced shipping information used by the customer Shipping page.
router.get('/shipping/info', (_req, res) => {
  res.json({
    updatedAt: new Date().toISOString(),
    coverage: 'Nationwide across the Philippines, subject to courier serviceability for the delivery address.',
    regions: SHIPPING_REGIONS,
    couriers: DELIVERY_COURIERS,
    fees: {
      deliveryBelowThreshold: DELIVERY_FEE_UNDER_THRESHOLD,
      freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
      pickup: PICKUP_FEE,
      taguigRiderFeeCovered: true,
    },
    pickup: { address: PICKUP_ADDRESS, fee: PICKUP_FEE },
    deliveryNotes: [
      'The system shipping fee is ₱100 when the merchandise subtotal is below ₱500 and free at or above ₱500.',
      'Third-party courier rider fees are quoted for the destination and may be paid directly to the courier. Taguig City rider fees are shouldered by the store, as stated in checkout.',
      'The estimated production lead time is selected at checkout. Courier transit time depends on destination and courier availability; the system does not publish fixed region-specific transit-day promises.',
    ],
    productionTiers: URGENCY_TIERS.map((tier) => ({
      id: tier.tier,
      name: tier.label,
      minBusinessDays: tier.minLeadDays,
      maxBusinessDays: tier.tier === 'standard' ? null : tier.maxLeadDays,
      surchargePercent: Math.round(tier.surchargePct * 100),
      description: tier.description,
    })),
  });
});

/**
 * Preview the urgency tier, lead time, rush fee, and capacity for a given
 * delivery date + subtotal. Used by the checkout UI to show live pricing.
 *
 * Auth: customer (so we don't leak capacity info to anonymous scrapers).
 */
router.post('/delivery/quote', authMiddleware, async (req, res) => {
  try {
    const { requestedDeliveryDate, subtotal } = req.body || {};
    if (!requestedDeliveryDate) {
      return res.status(400).json({ ok: false, reason: 'Delivery date is required.' });
    }
    const subNum = Number(subtotal);
    if (!Number.isFinite(subNum) || subNum < 0) {
      return res.status(400).json({ ok: false, reason: 'Invalid subtotal.' });
    }
    const quote = await quoteDelivery({
      requestedDeliveryDate,
      subtotal: subNum,
    });
    res.json(quote);
  } catch (err) {
    console.error('Delivery quote error:', err);
    res.status(500).json({ ok: false, reason: 'Server error' });
  }
});

/**
 * Per-tier capacity for a window of dates — powers the admin calendar's
 * "what's already booked" heatmap and the customer-side date picker's
 * "saturated" marker.
 *
 * Query: ?from=ISO&to=ISO (inclusive, max 90 days span)
 */
router.get('/delivery/availability', authMiddleware, async (req, res) => {
  try {
    const from = req.query.from ? new Date(String(req.query.from)) : new Date();
    const to = req.query.to ? new Date(String(req.query.to)) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      return res.status(400).json({ message: 'Invalid date range' });
    }
    const spanDays = Math.ceil((to - from) / (24 * 60 * 60 * 1000));
    if (spanDays > 90) {
      return res.status(400).json({ message: 'Date range too large (max 90 days).' });
    }
    const days = [];
    const cur = new Date(from);
    cur.setUTCHours(0, 0, 0, 0);
    const end = new Date(to);
    end.setUTCHours(0, 0, 0, 0);
    while (cur <= end) {
      const tiers = await getTierAvailability(new Date(cur));
      days.push({ date: cur.toISOString().slice(0, 10), tiers });
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    res.json({ days });
  } catch (err) {
    console.error('Delivery availability error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * Admin priority calendar — orders grouped by requestedDeliveryDate,
 * each day's orders sorted by urgency tier desc + lead time asc so the
 * production team sees the most-at-risk orders first.
 *
 * Query: ?from=ISO&to=ISO (defaults: today → today+30d)
 */
router.get('/delivery/calendar', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const from = req.query.from
      ? new Date(String(req.query.from))
      : new Date();
    const to = req.query.to
      ? new Date(String(req.query.to))
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      return res.status(400).json({ message: 'Invalid date range' });
    }
    from.setUTCHours(0, 0, 0, 0);
    to.setUTCHours(23, 59, 59, 999);

    // Tier sort weight — higher = more urgent.
    const tierWeight = { priority: 4, rush: 3, express: 2, standard: 1 };

    const orders = await Order.find({
      requestedDeliveryDate: { $gte: from, $lte: to },
      status: { $nin: ['cancelled', 'rejected'] },
    })
      .populate('customer', 'name email')
      .sort({ requestedDeliveryDate: 1, createdAt: 1 });

    // Group by day key
    const byDay = new Map();
    for (const o of orders) {
      const key = o.requestedDeliveryDate.toISOString().slice(0, 10);
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key).push(o);
    }

    const days = [];
    for (const [date, list] of byDay) {
      // Priority sort: urgency desc → due date asc → createdAt asc
      list.sort((a, b) => {
        const wa = tierWeight[a.urgencyTier] || 1;
        const wb = tierWeight[b.urgencyTier] || 1;
        if (wa !== wb) return wb - wa;
        return new Date(a.createdAt) - new Date(b.createdAt);
      });
      const counts = list.reduce(
        (acc, o) => {
          acc[o.urgencyTier] = (acc[o.urgencyTier] || 0) + 1;
          acc.total++;
          return acc;
        },
        { total: 0 },
      );
      // Highest urgency present that day → used for color coding the cell
      const highestTier = list.reduce((hi, o) => {
        const w = tierWeight[o.urgencyTier] || 1;
        return w > (tierWeight[hi] || 0) ? o.urgencyTier : hi;
      }, 'standard');

      days.push({
        date,
        highestTier,
        counts,
        orders: list.map(toOrderDto),
      });
    }
    // Fill empty days so the frontend can render a clean grid
    const allDays = [];
    const cur = new Date(from);
    cur.setUTCHours(0, 0, 0, 0);
    const endDay = new Date(to);
    endDay.setUTCHours(0, 0, 0, 0);
    while (cur <= endDay) {
      const key = cur.toISOString().slice(0, 10);
      const existing = days.find((d) => d.date === key);
      allDays.push(
        existing || {
          date: key,
          highestTier: null,
          counts: { total: 0 },
          orders: [],
        },
      );
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    res.json({ from: from.toISOString(), to: to.toISOString(), days: allDays });
  } catch (err) {
    console.error('Calendar error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * Admin priority queue — flat list of active orders sorted by urgency for
 * a "what should I work on next" view. Excludes terminal statuses.
 */
router.get('/queue/priority', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const tierWeight = { priority: 4, rush: 3, express: 2, standard: 1 };
    const orders = await Order.find({
      status: { $nin: ['cancelled', 'rejected', 'completed', 'delivered', 'refunded'] },
    })
      .populate('customer', 'name email')
      .lean();

    orders.sort((a, b) => {
      const wa = tierWeight[a.urgencyTier] || 1;
      const wb = tierWeight[b.urgencyTier] || 1;
      if (wa !== wb) return wb - wa;
      // Same tier → ascending requestedDeliveryDate (sooner first)
      const da = a.requestedDeliveryDate ? new Date(a.requestedDeliveryDate).getTime() : Infinity;
      const db = b.requestedDeliveryDate ? new Date(b.requestedDeliveryDate).getTime() : Infinity;
      if (da !== db) return da - db;
      return new Date(a.createdAt) - new Date(b.createdAt);
    });

    res.json(orders.map((o) => toOrderDto(o)));
  } catch (err) {
    console.error('Priority queue error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * Admin overdue orders — any active order whose requestedDeliveryDate is in
 * the past. These are the orders at risk of SLA breach, so the calendar
 * surfaces them in a top banner. Sorted by how many days overdue (worst
 * first) so the admin sees the deepest misses before the near-misses.
 *
 * Terminal statuses (delivered/completed/cancelled/rejected/refunded) are
 * excluded — only orders still in-flight count as "overdue".
 */
router.get('/delivery/overdue', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const now = new Date();
    now.setUTCHours(0, 0, 0, 0);
    const orders = await Order.find({
      requestedDeliveryDate: { $lt: now },
      status: { $nin: ['cancelled', 'rejected', 'completed', 'delivered', 'refunded'] },
    })
      .populate('customer', 'name email')
      .lean();

    // Sort by days-overdue desc so the worst offenders bubble to the top.
    orders.sort((a, b) => {
      const da = a.requestedDeliveryDate ? new Date(a.requestedDeliveryDate).getTime() : 0;
      const db = b.requestedDeliveryDate ? new Date(b.requestedDeliveryDate).getTime() : 0;
      return da - db; // earlier delivery date = MORE overdue
    });

    const withLateness = orders.map((o) => {
      const due = o.requestedDeliveryDate ? new Date(o.requestedDeliveryDate) : null;
      const daysLate = due
        ? Math.max(1, Math.floor((now.getTime() - due.getTime()) / 86400000))
        : 0;
      return { ...toOrderDto(o), daysLate };
    });

    res.json({ count: withLateness.length, orders: withLateness });
  } catch (err) {
    console.error('Overdue orders error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── QUOTATION WORKFLOW ROUTES ───────────────────────────────────────────
//
// These power the new flow: customer submits request → admin sends quote →
// customer accepts → customer uploads downpayment proof → admin verifies →
// production runs → customer uploads balance proof → admin verifies →
// release. Hard payment gates live in Order.checkTransitionPrecondition.

/**
 * POST /orders/:id/quotation
 *
 * Admin sends a quotation. Body: { lineItems: [{label, amount}], total,
 * downpaymentPct? } — defaults to 50% downpayment. Order must currently be
 * in quote_requested or quoted (re-quote). Sets quotation + transitions
 * status to 'quoted' atomically.
 */
router.post('/:id/quotation', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { lineItems, total, downpaymentPct = 50 } = req.body;
    if (!Array.isArray(lineItems) || lineItems.length === 0) {
      return res.status(400).json({ message: 'lineItems is required' });
    }
    const totalNum = Number(total);
    if (!Number.isFinite(totalNum) || totalNum <= 0) {
      return res.status(400).json({ message: 'total must be a positive number' });
    }
    const pct = Math.max(10, Math.min(100, Number(downpaymentPct) || 50));

    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });
    if (!['quote_requested', 'quoted'].includes(order.status)) {
      return res.status(400).json({ message: `Cannot send quote from status ${order.status}` });
    }

    // Archive the previous quote (if any) into revisions[] for the audit trail.
    if (order.quotation && order.quotation.sentAt) {
      order.quotation.revisions.push({
        sentAt: order.quotation.sentAt,
        sentBy: order.quotation.sentBy,
        total: order.quotation.total,
        lineItems: order.quotation.lineItems,
      });
    }

    const downpaymentAmount = Math.round((totalNum * pct) / 100);
    const balanceAmount = Math.round(totalNum - downpaymentAmount);

    order.quotation = {
      ...(order.quotation || {}),
      lineItems: lineItems.map((li) => ({ label: String(li.label || '').slice(0, 200), amount: Math.max(0, Number(li.amount) || 0) })),
      total: totalNum,
      downpaymentAmount,
      balanceAmount,
      sentAt: new Date(),
      sentBy: req.user.userId,
      acceptedAt: null,
      declinedAt: null,
      declinedReason: '',
      revisions: order.quotation?.revisions || [],
    };
    order.payments = order.payments || {};
    order.payments.downpayment = { ...(order.payments.downpayment || {}), amount: downpaymentAmount };
    order.payments.balance = { ...(order.payments.balance || {}), amount: balanceAmount };
    order.status = 'quoted';
    // Bring totalPrice in line with the quoted total so admin tables show real numbers.
    order.totalPrice = totalNum;
    await order.save();

    // Quote Card in chat (special meta so frontend renders with Accept button).
    await postSystemMessage({
      orderId: order._id,
      body: `📄 Quotation sent — ₱${totalNum.toLocaleString()} total. Downpayment ₱${downpaymentAmount.toLocaleString()} (${pct}%), balance ₱${balanceAmount.toLocaleString()} on release.`,
      meta: { type: 'quotation', quotation: order.quotation.toObject ? order.quotation.toObject() : order.quotation },
    });

    res.json({ ok: true, order });
  } catch (err) {
    console.error('POST /:id/quotation error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * POST /orders/:id/quotation/accept
 *
 * Customer accepts the quote. Only the order owner can call this. Order
 * must be in 'quoted' status. Flips to 'accepted' and posts a system msg.
 */
router.post('/:id/quotation/accept', authMiddleware, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });
    if (String(order.customer) !== String(req.user.userId)) {
      return res.status(403).json({ message: 'Only the customer can accept this quote' });
    }
    if (order.status !== 'quoted') {
      return res.status(400).json({ message: `Cannot accept quote from status ${order.status}` });
    }
    order.quotation.acceptedAt = new Date();
    order.status = 'accepted';
    await order.save();

    await postSystemMessage({
      orderId: order._id,
      body: `✅ Customer accepted the quotation of ₱${order.quotation.total.toLocaleString()}. Please send the 50% downpayment of ₱${order.payments.downpayment.amount.toLocaleString()} and upload a screenshot of the payment here.`,
      meta: { type: 'quote_accepted' },
    });

    res.json({ ok: true, order });
  } catch (err) {
    console.error('POST /:id/quotation/accept error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * POST /orders/:id/quotation/decline
 *
 * Customer declines — order stays 'quoted' so admin can revise via chat.
 * Records the reason so admin sees it without scrolling chat.
 */
router.post('/:id/quotation/decline', authMiddleware, async (req, res) => {
  try {
    const { reason } = req.body;
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });
    if (String(order.customer) !== String(req.user.userId)) {
      return res.status(403).json({ message: 'Only the customer can decline' });
    }
    if (order.status !== 'quoted') {
      return res.status(400).json({ message: `Cannot decline from status ${order.status}` });
    }
    order.quotation.declinedAt = new Date();
    order.quotation.declinedReason = String(reason || '').slice(0, 500);
    // Drop back to quote_requested so admin sees a "quote needed" bucket again.
    order.status = 'quote_requested';
    await order.save();

    await postSystemMessage({
      orderId: order._id,
      body: `↩️ Customer declined the quote. Reason: "${order.quotation.declinedReason || 'not provided'}". Please discuss in chat and send a revised quote.`,
      meta: { type: 'quote_declined', reason: order.quotation.declinedReason },
    });
    res.json({ ok: true, order });
  } catch (err) {
    console.error('POST /:id/quotation/decline error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * POST /orders/:id/payment-proof
 *
 * Customer uploads payment proof for either the downpayment or balance.
 * Body: { type: 'downpayment'|'balance', method, reference, proofUrls[] }.
 * proofUrls can be data URLs — they get uploaded to Cloudinary if available.
 */
router.post('/:id/payment-proof', authMiddleware, async (req, res) => {
  try {
    const { type, method, reference, proofUrls } = req.body;
    if (!['downpayment', 'balance'].includes(type)) {
      return res.status(400).json({ message: 'type must be "downpayment" or "balance"' });
    }
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });
    if (String(order.customer) !== String(req.user.userId)) {
      return res.status(403).json({ message: 'Only the customer can upload payment proof' });
    }
    // Gate which stage accepts which type.
    if (type === 'downpayment' && order.status !== 'accepted') {
      return res.status(400).json({ message: 'Downpayment proof only accepted after quote is accepted' });
    }
    if (type === 'balance' && order.status !== 'ready') {
      return res.status(400).json({ message: 'Balance proof only accepted when order is Ready' });
    }

    // Upload data URLs to Cloudinary so the chat doesn't carry ~MB blobs.
    const urls = Array.isArray(proofUrls) ? proofUrls : [];
    const uploaded = [];
    for (const u of urls.slice(0, 5)) {
      if (typeof u === 'string' && u.startsWith('data:')) {
        try {
          const cdnUrl = await uploadImage(u, {
            folder: `payment-proofs/${order._id}`,
            tags: [type, 'payment-proof'],
          });
          uploaded.push(cdnUrl);
        } catch (err) {
          console.warn('Payment proof upload failed:', err.message);
          uploaded.push(u); // fallback: keep data URL
        }
      } else if (typeof u === 'string' && u) {
        uploaded.push(u);
      }
    }

    order.payments[type].method = String(method || 'gcash').slice(0, 30);
    order.payments[type].reference = String(reference || '').slice(0, 100);
    order.payments[type].proofUrls = uploaded;
    order.payments[type].submittedAt = new Date();
    // Clear any prior rejection so admin sees the fresh attempt as pending.
    order.payments[type].rejectedAt = null;
    order.payments[type].rejectionReason = '';
    await order.save();

    await postSystemMessage({
      orderId: order._id,
      body: `💸 Customer uploaded ${type === 'downpayment' ? 'DOWNPAYMENT' : 'BALANCE'} payment proof — ${uploaded.length} image(s). Please verify.`,
      meta: { type: 'payment_proof', stage: type, proofUrls: uploaded, method: order.payments[type].method, reference: order.payments[type].reference, amount: order.payments[type].amount },
    });

    res.json({ ok: true, order });
  } catch (err) {
    console.error('POST /:id/payment-proof error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * POST /orders/:id/payments/:type/verify
 *
 * Admin marks the downpayment or balance as verified. For downpayment,
 * this auto-transitions the order to 'downpayment_paid'. For balance,
 * it just stamps verifiedAt — release is then unblocked by the state
 * machine gate in checkTransitionPrecondition.
 */
router.post('/:id/payments/:type/verify', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { type } = req.params;
    if (!['downpayment', 'balance'].includes(type)) {
      return res.status(400).json({ message: 'type must be "downpayment" or "balance"' });
    }
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    if (!order.payments[type].submittedAt) {
      return res.status(400).json({ message: 'No payment proof submitted yet for this stage' });
    }

    order.payments[type].verifiedAt = new Date();
    order.payments[type].verifiedBy = req.user.userId;

    // Downpayment verification auto-advances accepted → downpayment_paid.
    if (type === 'downpayment' && order.status === 'accepted') {
      order.status = 'downpayment_paid';
      order.paymentStatus = 'partial';
      order.paidAmount = order.payments.downpayment.amount;
    }
    // Balance verification stamps paidAmount = total. Status stays at 'ready'
    // — admin still needs to flip it to out_for_delivery / for_pickup.
    if (type === 'balance') {
      order.paymentStatus = 'paid';
      order.paidAmount = (order.payments.downpayment.amount || 0) + (order.payments.balance.amount || 0);
    }

    await order.save();

    await postSystemMessage({
      orderId: order._id,
      body: `✅ ${type === 'downpayment' ? 'Downpayment' : 'Balance payment'} of ₱${order.payments[type].amount.toLocaleString()} verified. ${type === 'downpayment' ? 'You may now approve the order to start production.' : 'Order is ready to be released to the customer.'}`,
      meta: { type: 'payment_verified', stage: type, amount: order.payments[type].amount },
    });

    res.json({ ok: true, order });
  } catch (err) {
    console.error('POST /:id/payments/:type/verify error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/**
 * POST /orders/:id/payments/:type/reject
 *
 * Admin rejects payment proof and asks customer to re-upload. Records
 * reason which is shown in chat as a system message so customer sees
 * what to fix.
 */
router.post('/:id/payments/:type/reject', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { type } = req.params;
    const { reason } = req.body;
    if (!['downpayment', 'balance'].includes(type)) {
      return res.status(400).json({ message: 'type must be "downpayment" or "balance"' });
    }
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ message: 'reason is required' });
    }
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    order.payments[type].rejectedAt = new Date();
    order.payments[type].rejectionReason = String(reason).slice(0, 500);
    order.payments[type].submittedAt = null;  // Clear so customer must re-upload
    await order.save();

    await postSystemMessage({
      orderId: order._id,
      body: `⚠️ ${type === 'downpayment' ? 'Downpayment' : 'Balance'} payment proof rejected. Reason: ${order.payments[type].rejectionReason}. Please re-upload a clear screenshot.`,
      meta: { type: 'payment_rejected', stage: type, reason: order.payments[type].rejectionReason },
    });

    res.json({ ok: true, order });
  } catch (err) {
    console.error('POST /:id/payments/:type/reject error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
