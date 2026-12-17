import React from 'react';
import { Sparkles } from 'lucide-react';
import { shapeToDataUrl } from '../../utils/shapeGenerator';

interface Props {
  onApply: (changes: Partial<TemplateOutput>, templateId: string) => void;
  activeTemplateId?: string | null;
  activePreview?: Partial<TemplateOutput> & {
    textScale?: number;
    textPosition?: { x: number; y: number };
    imagePosition?: { x: number; y: number };
  };
  productName?: string;
}

/**
 * Shape of the values a template emits. Mirrors the relevant subset of the
 * studio's `customization` state — anything omitted is left untouched, so a
 * template can swap just text + colour without disturbing the user's
 * existing image or product colour.
 */
export interface TemplateOutput {
  text: string;
  font: string;
  color: string;
  productColor: string;
  textStroke: number;
  textStrokeColor: string;
  textShadow: number;
  textShadowColor: string;
  textLetterSpacing: number;
  image: string;
  imageScale: number;
}

function MiniProductPreview({
  productName, productColor, text, color, font, textLetterSpacing, textScale, image, imageScale, textStroke, textStrokeColor, textShadowColor,
  textPosition, imagePosition,
}: {
  productName?: string; productColor: string; text: string; color: string; font?: string; textLetterSpacing?: number; textScale?: number; image?: string; imageScale?: number;
  textStroke: number; textStrokeColor: string; textShadowColor: string;
  textPosition?: { x: number; y: number }; imagePosition?: { x: number; y: number };
}) {
  const kind = /tote|bag|purse/i.test(productName || '') ? 'bag'
    : /mug|tumbler|cup/i.test(productName || '') ? 'mug'
      : /mouse.?pad/i.test(productName || '') ? 'pad'
        : /fan/i.test(productName || '') ? 'fan' : 'shirt';
  const centerX = kind === 'mug' ? 47 : 50;
  const centerY = kind === 'shirt' ? 44 : kind === 'bag' ? 48 : 43;
  const designX = centerX - 17 + ((textPosition?.x ?? 50) / 100) * 34;
  const designY = centerY - 17 + ((textPosition?.y ?? 50) / 100) * 34;
  const artX = centerX - 17 + ((imagePosition?.x ?? 50) / 100) * 34;
  const artY = centerY - 17 + ((imagePosition?.y ?? 50) / 100) * 34;
  const shapeSize = 16 * Math.min(1.8, Math.max(.5, imageScale || 1));
  const fontSize = (text.length > 9 ? 5.5 : text.length > 6 ? 7 : 9) * Math.min(1.6, Math.max(.5, textScale || 1));

  return <div className="template-preview-scene" aria-hidden="true"><svg viewBox="0 0 100 82" className="template-preview-product">
    {kind === 'shirt' && <>
      <path d="M35 9 21 14 8 34l14 8 8-11-1 39h42l-1-39 8 11 14-8-13-20L65 9l-9-3c-2 6-10 9-16 7-3-1-5-3-6-7z" fill={productColor} stroke="#756f65" strokeWidth="1.25" strokeLinejoin="round" />
      <path d="M39 8c2 5 6 7 10 7s8-2 10-7" fill="none" stroke="#756f65" strokeWidth="1.25" />
    </>}
    {kind === 'bag' && <>
      <path d="M35 28v-9c0-10 6-15 15-15s15 5 15 15v9" fill="none" stroke="#756f65" strokeWidth="4" strokeLinecap="round" />
      <path d="M23 24h54l-4 49H27z" fill={productColor} stroke="#756f65" strokeWidth="1.25" strokeLinejoin="round" />
    </>}
    {kind === 'mug' && <>
      <path d="M23 20h48v49H27z" fill={productColor} stroke="#756f65" strokeWidth="1.25" strokeLinejoin="round" />
      <path d="M71 29h7c13 0 13 25 0 25h-7" fill="none" stroke="#756f65" strokeWidth="4" />
    </>}
    {kind === 'pad' && <rect x="15" y="16" width="70" height="52" rx="7" fill={productColor} stroke="#756f65" strokeWidth="1.25" />}
    {kind === 'fan' && <>
      <path d="M50 17c-7-14-26-13-32-3 5 11 14 19 30 22zM52 17c7-14 26-13 32-3-5 11-14 19-30 22zM48 21C39 8 21 13 18 27c8 8 18 11 30 10zM54 21c9-13 27-8 30 6-8 8-18 11-30 10zM50 20v45" fill={productColor} stroke="#756f65" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="50" cy="20" r="4" fill="#756f65" />
    </>}
    {image && <image href={image} x={artX - shapeSize / 2} y={artY - shapeSize / 2} width={shapeSize} height={shapeSize} preserveAspectRatio="xMidYMid meet" />}
    {text && <text x={designX} y={designY} textAnchor="middle" dominantBaseline="middle" fontFamily={font || 'Arial, sans-serif'} fontWeight="800" fontSize={fontSize} letterSpacing={Math.min(textLetterSpacing || 0, 2)} fill={color} stroke={textStroke ? textStrokeColor : 'none'} strokeWidth={Math.min(textStroke * .45, 1.8)} paintOrder="stroke fill" style={{ filter: textShadowColor ? `drop-shadow(0 1px 1px ${textShadowColor})` : undefined }}>{text}</text>}
  </svg></div>;
}

interface Template {
  id: string;
  name: string;
  category: 'sports' | 'minimal' | 'bold' | 'fun' | 'vintage';
  description: string;
  swatchA: string;          // flat product color shown behind the artwork
  textPreview: string;      // small text shown on the swatch
  build: () => Partial<TemplateOutput>;
}

const TEMPLATES: Template[] = [
  // ─── Sports / jersey ────────────────────────────────────────────────
  {
    id: 'jersey-stadium',
    name: 'Stadium Jersey',
    category: 'sports',
    description: 'Bold outlined number plate, athletic feel',
    swatchA: '#1e3a8a',
    textPreview: '23',
    build: () => ({
      text: '23',
      font: 'Impact',
      color: '#fbbf24',
      textStroke: 4,
      textStrokeColor: '#1e3a8a',
      textShadow: 3,
      textShadowColor: '#0f172a',
      textLetterSpacing: 0,
      productColor: '#1e3a8a',
    }),
  },
  {
    id: 'team-classic',
    name: 'Team Classic',
    category: 'sports',
    description: 'Red & white with chunky outline',
    swatchA: '#dc2626',
    textPreview: 'MVP',
    build: () => ({
      text: 'MVP',
      font: 'Impact',
      color: '#ffffff',
      textStroke: 3,
      textStrokeColor: '#7f1d1d',
      textShadow: 2,
      textShadowColor: '#000000',
      textLetterSpacing: 2,
      productColor: '#dc2626',
    }),
  },

  // ─── Minimal ─────────────────────────────────────────────────────────
  {
    id: 'minimal-black',
    name: 'Minimal Black',
    category: 'minimal',
    description: 'Clean wordmark, modern feel',
    swatchA: '#ffffff',
    textPreview: 'Aa',
    build: () => ({
      text: 'Less is More',
      font: 'Helvetica',
      color: '#0f172a',
      textStroke: 0,
      textStrokeColor: '#ffffff',
      textShadow: 0,
      textShadowColor: '#000000',
      textLetterSpacing: 4,
      productColor: '#ffffff',
    }),
  },
  {
    id: 'mono-circle',
    name: 'Mono Circle',
    category: 'minimal',
    description: 'Centered initial inside a circle',
    swatchA: '#0f172a',
    textPreview: 'C',
    build: () => ({
      text: 'C',
      font: 'Georgia',
      color: '#ffffff',
      textStroke: 0,
      textStrokeColor: '#ffffff',
      textShadow: 0,
      textShadowColor: '#000000',
      textLetterSpacing: 0,
      productColor: '#0f172a',
      image: shapeToDataUrl('circle', '#ffffff'),
      imageScale: 1.3,
    }),
  },

  // ─── Bold / streetwear ───────────────────────────────────────────────
  {
    id: 'street-loud',
    name: 'Street Loud',
    category: 'bold',
    description: 'Heavy stroke, neon pop, wide spacing',
    swatchA: '#000000',
    textPreview: 'LIVE',
    build: () => ({
      text: 'LIVE LOUD',
      font: 'Impact',
      color: '#22d3ee',
      textStroke: 5,
      textStrokeColor: '#000000',
      textShadow: 4,
      textShadowColor: '#22d3ee',
      textLetterSpacing: 6,
      productColor: '#000000',
    }),
  },
  {
    id: 'sunset-fade',
    name: 'Sunset Pop',
    category: 'bold',
    description: 'Warm orange on cream',
    swatchA: '#fed7aa',
    textPreview: 'SUN',
    build: () => ({
      text: 'SUNSET',
      font: 'Georgia',
      color: '#ea580c',
      textStroke: 2,
      textStrokeColor: '#7c2d12',
      textShadow: 5,
      textShadowColor: '#fed7aa',
      textLetterSpacing: 2,
      productColor: '#fed7aa',
    }),
  },

  // ─── Fun / playful ───────────────────────────────────────────────────
  {
    id: 'fun-star',
    name: 'Star Power',
    category: 'fun',
    description: 'Yellow star + bold tag',
    swatchA: '#facc15',
    textPreview: '★',
    build: () => ({
      text: 'STAR',
      font: 'Impact',
      color: '#1e293b',
      textStroke: 0,
      textStrokeColor: '#ffffff',
      textShadow: 2,
      textShadowColor: '#fde047',
      textLetterSpacing: 3,
      productColor: '#facc15',
      image: shapeToDataUrl('star', '#1e293b'),
      imageScale: 1.4,
    }),
  },
  {
    id: 'love-heart',
    name: 'Love Pop',
    category: 'fun',
    description: 'Heart graphic with playful script',
    swatchA: '#fbcfe8',
    textPreview: '♥',
    build: () => ({
      text: 'Love',
      font: 'Georgia',
      color: '#be123c',
      textStroke: 1,
      textStrokeColor: '#ffffff',
      textShadow: 3,
      textShadowColor: '#fbcfe8',
      textLetterSpacing: 0,
      productColor: '#fbcfe8',
      image: shapeToDataUrl('heart', '#be123c'),
      imageScale: 1.3,
    }),
  },

  // ─── Vintage ─────────────────────────────────────────────────────────
  {
    id: 'vintage-cream',
    name: 'Vintage Cream',
    category: 'vintage',
    description: 'Cream + olive serif look',
    swatchA: '#fef3c7',
    textPreview: 'EST',
    build: () => ({
      text: 'EST. 2026',
      font: 'Georgia',
      color: '#3f6212',
      textStroke: 0,
      textStrokeColor: '#ffffff',
      textShadow: 2,
      textShadowColor: '#a16207',
      textLetterSpacing: 2,
      productColor: '#fef3c7',
    }),
  },
  {
    id: 'retro-navy',
    name: 'Retro Navy',
    category: 'vintage',
    description: 'Navy & gold collegiate vibe',
    swatchA: '#1e3a5f',
    textPreview: 'CLUB',
    build: () => ({
      text: 'CLUB',
      font: 'Impact',
      color: '#d4a017',
      textStroke: 4,
      textStrokeColor: '#ffffff',
      textShadow: 3,
      textShadowColor: '#0f172a',
      textLetterSpacing: 4,
      productColor: '#1e3a5f',
    }),
  },
];

const CATEGORIES: { id: Template['category']; label: string }[] = [
  { id: 'sports',  label: 'Sports' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'bold',    label: 'Bold' },
  { id: 'fun',     label: 'Fun' },
  { id: 'vintage', label: 'Vintage' },
];

/**
 * Curated template gallery. Each tile is a hand-tuned combo of font, colour,
 * effects, and optional shape graphic. Clicking applies the whole bundle in
 * one go — perfect for "I don't know where to start" customers and for fast
 * capstone-defense demos.
 */
export function TemplatesPanel({ onApply, activeTemplateId, activePreview, productName }: Props) {
  const [active, setActive] = React.useState<Template['category'] | 'all'>('all');
  const visible = active === 'all' ? TEMPLATES : TEMPLATES.filter((t) => t.category === active);

  return (
    <div className="bg-[#f4f2ec] rounded-2xl p-4 border border-slate-100 space-y-3">
      <div className="flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-fuchsia-600" />
        <h3 className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Design Templates</h3>
        <span className="text-[10px] text-slate-500 font-semibold">· One-click presets</span>
      </div>

      {/* Category filter chips */}
      <div className="flex flex-wrap gap-1.5">
        {([{ id: 'all', label: 'All' }, ...CATEGORIES] as { id: string; label: string }[]).map((c) => (
          <button
            key={c.id}
            onClick={() => setActive(c.id as any)}
            className={`px-2 py-1 rounded-full text-[10px] font-bold transition ${
              active === c.id
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-700 hover:border-blue-300'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Template tiles */}
      <div className="grid grid-cols-2 gap-2">
        {visible.map((t) => {
          const preset = t.build();
          const selected = activeTemplateId === t.id;
          const preview = selected ? { ...preset, ...activePreview } : preset;
          return <button
            key={t.id}
            onClick={() => onApply(preset, t.id)}
            aria-pressed={selected}
            className={`template-card text-left bg-white rounded-xl border overflow-hidden transition-all ${selected ? 'is-selected' : 'border-slate-200 hover:border-slate-400 hover:shadow-md hover:-translate-y-0.5'}`}
            title={t.description}
          >
            <div className="template-preview h-20 flex items-center justify-center relative overflow-hidden">
              {selected && <span className="template-selected-badge">Selected</span>}
              <MiniProductPreview
                productName={productName}
                productColor={preview.productColor || t.swatchA}
                text={selected ? (preview.text ?? '') : t.textPreview}
                color={preview.color || '#111111'}
                font={preview.font}
                textLetterSpacing={preview.textLetterSpacing}
                textScale={selected ? activePreview?.textScale : 1}
                image={preview.image || undefined}
                imageScale={preview.imageScale}
                textStroke={preview.textStroke || 0}
                textStrokeColor={preview.textStrokeColor || '#ffffff'}
                textShadowColor={preview.textShadowColor || ''}
                textPosition={selected ? activePreview?.textPosition : undefined}
                imagePosition={selected ? activePreview?.imagePosition : undefined}
              />
            </div>
            <div className="px-2.5 py-1.5">
              <p className="template-card-name text-[11px] font-black text-slate-900">{t.name}</p>
              <p className="template-card-description text-[9px] text-slate-500">{t.description}</p>
            </div>
          </button>;
        })}
      </div>
    </div>
  );
}
