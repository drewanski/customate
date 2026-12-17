import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api';
import { getProductThumbnail } from '../utils/productThumbnail';
import { productPriceRange } from '../utils/pricing';
import {
  Palette, Truck, ShieldCheck, Zap, Sparkles, Box,
  ArrowRight, Star, MousePointerClick, Brush, Eye, Package, CheckCircle2,
} from 'lucide-react';

export function Landing() {
  const [products, setProducts] = useState<any[]>([]);

  useEffect(() => {
    let cancelled = false;
    apiRequest('/inventory/public')
      .then((items) => { if (!cancelled) setProducts(Array.isArray(items) ? items : []); })
      .catch(() => { if (!cancelled) setProducts([]); });
    return () => { cancelled = true; };
  }, []);

  const featuredProducts = useMemo(() => {
    const liveProducts = products.filter((product) => getProductThumbnail(product)).slice(0, 3);
    return liveProducts.length ? liveProducts : [
      { name: 'Classic T-shirt', productKey: 'tshirt', category: 'Apparel', description: 'A classic tee, ready for your design.' },
      { name: 'Canvas tote bag', productKey: 'tote', category: 'Accessories', description: 'A reusable canvas tote, personalized by you.' },
      { name: 'Sports jersey', productKey: 'jersey', category: 'Apparel', description: 'A performance jersey made your own.' },
    ];
  }, [products]);
  const productPath = (product: any) => product._id || product.id ? `/product/${product._id || product.id}` : '/products';
  const heroProduct = featuredProducts[0];
  const secondaryProduct = featuredProducts[1];
  const features = [
    {
      icon: Palette,
      title: 'Full customization',
      description: 'Design with text, images, colors, materials, and patterns — see every detail in 3D.',
    },
    {
      icon: Zap,
      title: 'Fast production',
      description: 'Most orders ship within 3–5 business days. Rush options available at checkout.',
    },
    {
      icon: ShieldCheck,
      title: 'Quality guaranteed',
      description: 'Premium materials, vivid prints, and a 100% satisfaction guarantee.',
    },
    {
      icon: Truck,
      title: 'Free shipping',
      description: 'Free standard shipping nationwide on orders over ₱500.',
    },
  ];

  const steps = [
    { icon: MousePointerClick, title: 'Choose your product', description: 'T-shirts, mugs, tote bags, jerseys, and more.' },
    { icon: Brush, title: 'Customize freely', description: 'Add text, upload art, pick colors and materials.' },
    { icon: Eye, title: 'Preview in 3D', description: 'Rotate, zoom, even try it on a body model.' },
    { icon: Package, title: 'Order & track', description: 'Secure checkout, then track your order start to finish.' },
  ];

  return (
    <div className="bg-white">
      <section className="editorial-hero relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-16 md:py-24 grid lg:grid-cols-[1fr_1.05fr] gap-12 lg:gap-16 items-center">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-[.16em] uppercase mb-6"><Sparkles className="w-4 h-4" /> Made for your ideas</div>
            <h1 className="text-5xl md:text-6xl lg:text-7xl font-semibold leading-[.98] tracking-[-.055em] mb-6">Make it yours<span className="editorial-period">.</span></h1>
            <p className="text-lg leading-relaxed mb-8 max-w-lg">Create custom pieces that feel like you. Choose a product, make it your own in our 3D studio, and see every detail before it's made.</p>
            <div className="flex flex-wrap gap-3 mb-9">
              <Link to="/products" className="editorial-primary inline-flex items-center gap-2 px-6 py-3.5 rounded-full font-semibold text-sm">Explore products <ArrowRight className="w-4 h-4" /></Link>
              <Link to="/products" className="editorial-secondary inline-flex items-center gap-2 px-6 py-3.5 rounded-full font-semibold text-sm">Start designing</Link>
            </div>
            <div className="flex items-center gap-3 text-sm"><span className="flex text-amber-500">{[1,2,3,4,5].map((i)=><Star key={i} className="w-4 h-4 fill-current" />)}</span><span><strong>4.9/5</strong> from happy makers</span></div>
          </div>
          <div className="editorial-stage relative min-h-[360px] md:min-h-[500px] rounded-[2rem] overflow-hidden flex items-center justify-center">
            <div className="editorial-stage-note"><span className="editorial-live-dot" /> Your idea, in 3D</div>
            {heroProduct && <Link to={productPath(heroProduct)} className="editorial-product-link editorial-product-link-main" aria-label={`View ${heroProduct.name}`}><img src={getProductThumbnail(heroProduct)} alt={heroProduct.name} className="editorial-product editorial-product-main" /></Link>}
            {secondaryProduct && <Link to={productPath(secondaryProduct)} className="editorial-product-link editorial-product-link-side" aria-label={`View ${secondaryProduct.name}`}><img src={getProductThumbnail(secondaryProduct)} alt={secondaryProduct.name} className="editorial-product editorial-product-side" /></Link>}
            <div className="editorial-stage-caption"><span>{heroProduct?.name || 'Explore the collection'}</span><span>Product previews from our collection</span></div>
          </div>
        </div>
      </section>

      {/* ─── Features ───────────────────────────────────────────────────── */}
      {featuredProducts.length > 0 && (
        <section className="home-products-section py-16 md:py-20">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="home-products-heading flex items-end justify-between gap-5 mb-8">
              <div><p className="editorial-eyebrow mb-2">The collection</p><h2 className="text-3xl md:text-4xl font-semibold tracking-tight">Start with a favorite</h2></div>
              <Link to="/products" className="editorial-text-link hidden sm:inline-flex">View all products <ArrowRight className="w-4 h-4" /></Link>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {featuredProducts.map((product) => {
                const range = productPriceRange({ category: product.category, productKey: product.productKey, name: product.name, basePrice: product.price });
                return <Link key={product._id || product.id || product.sku || product.productKey || product.name} to={productPath(product)} className="home-product-card group">
                  <div className="home-product-image"><img src={getProductThumbnail(product)} alt={product.name} loading="lazy" /><span>{product.category}</span></div>
                  <div className="home-product-copy"><div><h3>{product.name}</h3><p>{product.description || 'Customize this product in our 3D studio.'}</p></div><strong>{range.label}</strong></div>
                </Link>;
              })}
            </div>
            <Link to="/products" className="editorial-text-link sm:hidden mt-6">View all products <ArrowRight className="w-4 h-4" /></Link>
          </div>
        </section>
      )}

      <section className="py-20 md:py-28 bg-gradient-to-br from-slate-50 to-blue-50/30">
        <div className="max-w-7xl mx-auto px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <h2 className="text-3xl md:text-4xl font-black text-slate-900 mb-4 tracking-tight">
              Why choose CustoMate
            </h2>
            <p className="text-lg text-slate-600">
              Premium materials, professional results, and a frictionless design experience.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {features.map((feature) => (
              <div
                key={feature.title}
                className="bg-white rounded-2xl p-6 shadow-sm hover:shadow-lg transition-shadow border border-slate-100"
              >
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-blue-100 mb-4">
                  <feature.icon className="w-5 h-5 text-blue-600" />
                </div>
                <h3 className="font-bold text-slate-900 mb-2">{feature.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{feature.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── Final CTA ──────────────────────────────────────────────────── */}
      <section className="py-20 md:py-28 bg-white">
        <div className="max-w-7xl mx-auto px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-blue-600 via-indigo-600 to-purple-700 p-10 md:p-16 text-center">
            {/* Decorative blobs inside */}
            <div className="absolute -top-32 -left-24 w-80 h-80 rounded-full bg-blue-400/30 blur-3xl" />
            <div className="absolute -bottom-32 -right-24 w-80 h-80 rounded-full bg-purple-400/40 blur-3xl" />

            {/* Grid pattern overlay */}
            <div
              className="absolute inset-0 opacity-[0.07]"
              style={{
                backgroundImage:
                  'linear-gradient(rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.6) 1px, transparent 1px)',
                backgroundSize: '32px 32px',
              }}
            />

            <div className="relative">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm text-white text-xs font-bold mb-6">
                <CheckCircle2 className="w-3.5 h-3.5" />
                No signup needed to start designing
              </div>
              <h2 className="text-3xl md:text-5xl font-black text-white mb-4 tracking-tight leading-tight">
                Ready to make it yours?
              </h2>
              <p className="text-lg md:text-xl text-white/85 mb-8 max-w-2xl mx-auto">
                Open the customizer and design your first product. It's free to play.
              </p>
              <div className="flex flex-wrap gap-3 justify-center">
                <Link
                  to="/products"
                  className="inline-flex items-center gap-2 px-7 py-3.5 rounded-full font-bold text-sm text-blue-600 bg-white hover:bg-slate-50 shadow-xl transition-all hover:-translate-y-0.5 hover:scale-105"
                >
                  Get started now
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-2 px-7 py-3.5 rounded-full font-bold text-sm text-white bg-white/15 hover:bg-white/25 backdrop-blur-sm transition-all hover:-translate-y-0.5"
                >
                  Create an account
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
