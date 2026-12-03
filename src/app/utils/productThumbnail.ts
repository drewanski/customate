const cloudinaryBase = 'https://res.cloudinary.com/ciemolat/image/upload/f_auto,q_auto/';

const thumbnails = [
  {
    productKeys: ['tote', 'totebag'],
    skus: ['OT001', 'SKU-CANVAS-TOTE-BAG'],
    names: ['canvas tote bag', 'tote bag'],
    asset: 'display-of-a-plain-white-tote-bag-perfect-for-your-design-free-photo',
  },
  {
    productKeys: ['mousepad', 'mouse-pad'],
    skus: ['MP001', 'SKU-GAMING-MOUSEPAD', 'SKU-MOUSE-PAD'],
    names: ['gaming mousepad', 'mousepad', 'mouse pad'],
    asset: 'nmpc-india-xraypad-Aqua-control-PRO-gaming-mousepad-black',
  },
  {
    productKeys: ['jersey', 'sports-jersey'],
    skus: ['JR001', 'SKU-SPORTS-PERFORMANCE-JERSEY', 'SKU-PREMIUM-SPORTS-JERSEY'],
    names: ['sports performance jersey', 'premium sports jersey', 'sports jersey', 'jersey'],
    asset: 'Classic-Jersey-Mockup',
  },
  {
    productKeys: ['handfan', 'hand-fan'],
    skus: ['FF001', 'SKU-FOLDABLE-HAND-FAN', 'SKU-HAND-FAN'],
    names: ['foldable hand fan', 'hand fan', 'handfan'],
    asset: 'hand-fan-mockup-psd',
  },
  {
    productKeys: ['mug', 'ceramic-mug'],
    skus: ['MG001', 'SKU-CERAMIC-COFFEE-MUG', 'SKU-CERAMIC-MUG'],
    names: ['ceramic coffee mug', 'ceramic mug', 'mug'],
    asset: 'mug_isolated_on_background',
  },
  {
    productKeys: ['tshirt', 't-shirt', 'shirt'],
    skus: ['TS001', 'SKU-CLASSIC-T-SHIRT', 'SKU-CUSTOM-COTTON-T-SHIRT'],
    names: ['classic t-shirt', 'custom cotton t-shirt', 'white t-shirt', 'white tshirt', 'plain white t-shirt'],
    asset: 'PlainWhtieT',
  },
];

export function getProductThumbnail(product: { sku?: string; name?: string; image?: string; productKey?: string }) {
  const sku = product.sku?.trim().toUpperCase() ?? '';
  const name = product.name?.trim().toLowerCase() ?? '';
  const productKey = product.productKey?.trim().toLowerCase() ?? '';
  const match = thumbnails.find((entry) => entry.skus.includes(sku))
    ?? thumbnails.find((entry) => entry.productKeys.includes(productKey))
    ?? thumbnails.find((entry) => entry.names.some((alias) => name === alias || name.includes(alias)));

  return match ? cloudinaryBase + match.asset : product.image;
}
