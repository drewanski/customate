import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCart } from '../hooks/useCart';
import { formatPeso } from '../utils/format';
import { getProductThumbnail } from '../utils/productThumbnail';
import { ShoppingBag, Minus, Plus, Trash2, ArrowRight, Tag, Truck, ShieldCheck, ChevronLeft, Info, Zap } from 'lucide-react';
import { estimateOrderTotal, formatPeso as fmtPeso } from '../utils/pricing';

export function Cart() {
  const { items, updateQuantity, removeItem, totalAmount } = useCart();
  const navigate = useNavigate();

  const itemCount = items.reduce((sum, item) => sum + Number(item?.quantity || 0), 0);

  // Rush toggle drives the +₱20/item fee. Persisted in sessionStorage so
  // the same value is read on Checkout — guarantees the price the customer
  // sees on Cart equals what they see on Checkout (and what the admin sees
  // pre-filled in the Quote Builder).
  const [rush, setRush] = React.useState<boolean>(() => {
    try { return sessionStorage.getItem('cm_rush') === '1'; } catch { return false; }
  });
  React.useEffect(() => {
    try { sessionStorage.setItem('cm_rush', rush ? '1' : '0'); } catch {}
  }, [rush]);

  // Single estimate object — same shape used by every page that shows a
  // price. The numbers here MATCH what the admin sees pre-filled in the
  // Quote Builder. No more "cart says X, checkout says Y" drift.
  // Defensive filter: an item without a product can't be priced or
  // rendered without crashing. useCart drops these on load, but belt-
  // and-braces in case a stale snapshot leaves one in the live array.
  const safeItems = items.filter(
    (it) => it && it.product && typeof it.product.name === 'string',
  );
  const itemsForEstimate = safeItems.map((it) => ({
    sku: it.product?.sku,
    name: it.product?.name,
    quantity: it.quantity,
    customization: it.customization,
  }));
  const estimate = estimateOrderTotal(itemsForEstimate as any, { rush });

  const handlePlaceOrder = () => {
    if (!safeItems.length) return;
    navigate('/checkout');
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <div className="max-w-6xl mx-auto px-6 lg:px-8 py-8 md:py-12">
        {/* Back link */}
        <Link
          to="/products"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-slate-900 mb-6 transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
          Continue shopping
        </Link>

        {/* Header */}
        <div className="flex items-end justify-between mb-8">
          <div>
            <h1 className="text-3xl md:text-4xl font-black text-slate-900 tracking-tight">Your cart</h1>
            <p className="text-slate-500 mt-1">
              {safeItems.length === 0
                ? 'Your cart is currently empty'
                : `${itemCount} ${itemCount === 1 ? 'item' : 'items'} ready for checkout`}
            </p>
          </div>
        </div>

        {/* Empty state — uses safeItems so an unusable persisted entry
            doesn't trick the UI into rendering a broken "items" branch. */}
        {safeItems.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-12 text-center">
            <div className="w-20 h-20 mx-auto rounded-2xl bg-slate-100 flex items-center justify-center mb-5">
              <ShoppingBag className="w-10 h-10 text-slate-400" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 mb-2">Your cart is empty</h2>
            <p className="text-sm text-slate-500 mb-6 max-w-sm mx-auto">
              Once you add a product, it'll show up here. Start with our most popular items.
            </p>
            <Link
              to="/products"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full font-bold text-sm text-white bg-gradient-to-br from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-lg shadow-blue-200 transition-all hover:-translate-y-0.5"
            >
              Browse products
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        ) : (
          <div className="grid lg:grid-cols-3 gap-6 lg:gap-8">
            {/* Items list */}
            <div className="lg:col-span-2 space-y-3">
              {safeItems.map((item) => (
                <div
                  key={item.id}
                  className="bg-white rounded-2xl border border-slate-100 shadow-sm hover:shadow-md transition-shadow p-4 md:p-5"
                >
                  <div className="flex gap-4">
                    {/* Image — prefer the captured 3D design snapshot so the
                        customer sees exactly what they designed; fall back
                        to the base product photo only when no snapshot exists. */}
                    <div className="relative shrink-0 w-20 h-20 md:w-28 md:h-28 rounded-xl overflow-hidden bg-gradient-to-br from-slate-50 to-blue-50/50 border border-slate-100">
                      <img
                        src={(item.customization as any).previewImage || getProductThumbnail(item.product)}
                        alt={item.product.name}
                        className="w-full h-full object-contain"
                      />
                      {(item.customization as any).previewImage && (
                        <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white shadow-sm">
                          Custom
                        </span>
                      )}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <h3 className="font-bold text-slate-900 text-sm md:text-base leading-tight">{item.product.name}</h3>
                        <button
                          onClick={() => removeItem(item.id)}
                          className="shrink-0 p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                          aria-label="Remove item"
                          title="Remove"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Customization details — pills */}
                      <div className="flex flex-wrap gap-1 mb-3">
                        {item.customization.size && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-bold text-slate-700">
                            Size: {item.customization.size}
                          </span>
                        )}
                        {item.customization.placement && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-bold text-slate-700">
                            {item.customization.placement}
                          </span>
                        )}
                        {item.customization.text && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-[10px] font-bold text-blue-700 max-w-[14ch] truncate">
                            "{item.customization.text}"
                          </span>
                        )}
                      </div>

                      {/* Bottom row: quantity + price (uses the same
                          estimateOrderTotal engine as the summary so the
                          per-line number here matches Line total below
                          AND the Estimated total on Checkout). */}
                      <div className="flex items-center justify-between gap-3">
                        <div className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-full p-1">
                          <button
                            onClick={() => updateQuantity(item.id, Math.max(1, item.quantity - 1))}
                            disabled={item.quantity <= 1}
                            className="w-7 h-7 rounded-full bg-white text-slate-700 hover:bg-blue-50 hover:text-blue-600 flex items-center justify-center transition-colors disabled:opacity-40"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-9 text-center font-bold text-sm text-slate-900">{item.quantity}</span>
                          <button
                            onClick={() => updateQuantity(item.id, item.quantity + 1)}
                            className="w-7 h-7 rounded-full bg-white text-slate-700 hover:bg-blue-50 hover:text-blue-600 flex items-center justify-center transition-colors"
                            aria-label="Increase quantity"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        {(() => {
                          // Find the matching estimate line by index in the
                          // safeItems array (1-to-1 mapping with the lines
                          // that estimateOrderTotal produced above).
                          const idx = safeItems.indexOf(item);
                          const line = estimate.lines[idx];
                          if (!line) return null;
                          return (
                            <div className="text-right">
                              <p className="text-base md:text-lg font-black text-slate-900">{fmtPeso(line.net)}</p>
                              {item.quantity > 1 && (
                                <p className="text-[10px] text-slate-400 font-semibold">{fmtPeso(line.unit.unit)} each</p>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Order summary */}
            <div>
              <div className="sticky top-24 bg-white rounded-2xl shadow-lg border border-slate-100 overflow-hidden">
                <div className="p-5 md:p-6 border-b border-slate-100">
                  <h2 className="font-black text-slate-900 text-lg tracking-tight">Estimated cost</h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">Final price set by the store after design review</p>
                </div>

                {/* Disclaimer — custom merch is quotation-based, so we owe
                    the customer a clear "this is an estimate" warning right
                    next to the price. Avoids any "you said it was ₱X" calls. */}
                <div className="mx-5 mt-4 md:mx-6 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[12px] leading-snug">
                  <p className="font-bold flex items-center gap-1.5 mb-1">
                    <Info className="w-3.5 h-3.5" /> This is an estimate, not the final price.
                  </p>
                  <p>After you submit your request, the store will review your design and send a final quote in the order chat. You'll only pay the 50% downpayment after you accept the quote.</p>
                </div>

                <div className="p-5 md:p-6 space-y-2.5 text-sm">
                  {/* Per-item itemized breakdown — base + print size fee,
                      with bulk discount as a separate line when applicable. */}
                  {estimate.lines.map((l, i) => (
                    <div key={i} className="rounded-xl bg-slate-50 px-3 py-2.5 border border-slate-100">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 text-sm truncate">{l.name}</span>
                        <span className="text-xs font-semibold text-slate-600 flex-shrink-0">×{l.quantity}</span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-1 space-y-0.5">
                        <div className="flex justify-between">
                          <span>{l.unit.baseLabel}</span>
                          <span>{fmtPeso(l.unit.base)}</span>
                        </div>
                        {l.unit.printSizeFee > 0 && (
                          <div className="flex justify-between">
                            <span>{l.unit.printSizeLabel} print</span>
                            <span>+{fmtPeso(l.unit.printSizeFee)}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-[10px] text-slate-500">
                          <span>{l.unit.printingMethodLabel}</span>
                        </div>
                        {l.bulkDiscount > 0 && (
                          <div className="flex justify-between text-emerald-700 font-semibold">
                            <span>Bulk discount (≥30 pcs · −₱10/pc)</span>
                            <span>−{fmtPeso(l.bulkDiscount)}</span>
                          </div>
                        )}
                      </div>
                      <div className="flex justify-between items-baseline pt-1.5 mt-1.5 border-t border-slate-200">
                        <span className="text-[11px] text-slate-500 font-semibold">Line total</span>
                        <span className="text-sm font-bold text-slate-900">{fmtPeso(l.net)}</span>
                      </div>
                    </div>
                  ))}

                  {/* Rush order toggle — drives a +₱20/item fee. Admin can
                      reduce or waive it in the Quote Builder later. */}
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-orange-50 border border-orange-200 cursor-pointer hover:bg-orange-100/60 transition-colors">
                    <input type="checkbox" checked={rush} onChange={(e) => setRush(e.target.checked)} className="mt-0.5 w-4 h-4 accent-orange-600" />
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-orange-900 text-sm flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5" /> Rush order
                      </p>
                      <p className="text-[11px] text-orange-700 leading-snug">+₱20 per item. Store may reduce or waive this in the final quote.</p>
                    </div>
                    {rush && (
                      <span className="text-sm font-black text-orange-700 flex-shrink-0">+{fmtPeso(estimate.rushFee)}</span>
                    )}
                  </label>

                  <div className="flex justify-between text-slate-600 pt-1">
                    <span>Items ({itemCount} {itemCount === 1 ? 'pc' : 'pcs'})</span>
                    <span className="font-semibold text-slate-900">{fmtPeso(estimate.itemsGross)}</span>
                  </div>
                  {estimate.bulkDiscountTotal > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Bulk discount total</span>
                      <span className="font-semibold">−{fmtPeso(estimate.bulkDiscountTotal)}</span>
                    </div>
                  )}
                  {estimate.rushFee > 0 && (
                    <div className="flex justify-between text-orange-700">
                      <span>Rush fee</span>
                      <span className="font-semibold">+{fmtPeso(estimate.rushFee)}</span>
                    </div>
                  )}

                  <div className="pt-3 border-t border-slate-100 flex items-baseline justify-between">
                    <span className="font-bold text-slate-900">Estimated total</span>
                    <span className="text-xl font-black text-slate-900">{fmtPeso(estimate.total)}</span>
                  </div>
                </div>

                <div className="p-5 md:p-6 bg-slate-50 border-t border-slate-100 space-y-3">
                  <button
                    onClick={handlePlaceOrder}
                    className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-bold text-sm text-white bg-gradient-to-br from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-lg shadow-blue-200 hover:shadow-xl hover:shadow-blue-300 transition-all hover:-translate-y-0.5"
                  >
                    Continue to order details
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  {/* Trust indicators */}
                  <div className="flex items-center gap-3 pt-2 text-[10px] text-slate-500">
                    <div className="flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="font-semibold">Secure checkout</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Tag className="w-3.5 h-3.5 text-blue-600" />
                      <span className="font-semibold">Discounts apply</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
