import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Canvas, ThreeEvent, useThree, useFrame } from '@react-three/fiber';
import {
  Html,
  OrbitControls,
  PivotControls,
  useGLTF,
  ContactShadows,
  AccumulativeShadows,
  RandomizedLight,
} from '@react-three/drei';
import * as THREE from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { DesignElement } from '../types/design';

/**
 * Environment presets use local lights only, so the 3D preview does not wait
 * on a remote HDR download before showing the product:
 *   - studio:      neutral white box (default — accurate colors)
 *   - golden:      warm amber, low-sun cinematic look
 *   - sunset:      pink/purple dusk, dramatic
 *   - workshop:    industrial grey, soft fluorescent feel
 *   - showroom:    bright product-shoot look, cool tones
 *   - night:       dark with rim lighting, neon-friendly
 */
export type EnvironmentPreset = 'studio' | 'golden' | 'sunset' | 'workshop' | 'showroom' | 'night';

export const ENVIRONMENT_META: Record<EnvironmentPreset, {
  label: string;
  ambient: number;
  keyIntensity: number;
  keyColor: string;
  fillIntensity: number;
  rim?: { color: string; intensity: number };
  toneMappingExposure: number;
  emoji: string;
}> = {
  studio:   { label: 'Studio',      ambient: 0.75, keyIntensity: 1.6, keyColor: '#ffffff', fillIntensity: 0.65,                                       toneMappingExposure: 1.12, emoji: '⚪' },
  golden:   { label: 'Golden Hour', ambient: 0.25, keyIntensity: 1.4, keyColor: '#ffd6a0', fillIntensity: 0.3, rim: { color: '#ff9a6c', intensity: 0.8 }, toneMappingExposure: 1.15, emoji: '🌅' },
  sunset:   { label: 'Sunset',      ambient: 0.30, keyIntensity: 1.2, keyColor: '#ff8ab0', fillIntensity: 0.4, rim: { color: '#a78bfa', intensity: 1.0 }, toneMappingExposure: 1.10, emoji: '🌆' },
  workshop: { label: 'Workshop',   ambient: 0.40, keyIntensity: 1.0, keyColor: '#f1f5f9', fillIntensity: 0.6,                                        toneMappingExposure: 0.95, emoji: '🔧' },
  showroom: { label: 'Showroom',   ambient: 0.55, keyIntensity: 1.2, keyColor: '#ffffff', fillIntensity: 0.7,                                        toneMappingExposure: 1.05, emoji: '✨' },
  night:    { label: 'Night',      ambient: 0.10, keyIntensity: 0.6, keyColor: '#a5b4fc', fillIntensity: 0.2, rim: { color: '#22d3ee', intensity: 1.4 }, toneMappingExposure: 1.25, emoji: '🌙' },
};

/**
 * Camera preset views — angles you'd commonly want to inspect a product from.
 * The CameraController inside the Canvas smoothly interpolates between presets.
 * Values are [x, y, z] in world space; positive z = "front" of the product.
 */
export type CameraPreset = 'front' | 'three-quarter-left' | 'three-quarter-right' | 'side' | 'back' | 'top' | 'detail';

export const CAMERA_META: Record<CameraPreset, { label: string; offset: [number, number, number]; emoji: string }> = {
  front:                 { label: 'Front',         offset: [0,    0,    1.0], emoji: '⬆' },
  'three-quarter-left':  { label: '3/4 Left',      offset: [-0.7, 0.15, 0.7], emoji: '↖' },
  'three-quarter-right': { label: '3/4 Right',     offset: [0.7,  0.15, 0.7], emoji: '↗' },
  side:                  { label: 'Side',          offset: [1.0,  0,    0],   emoji: '➡' },
  back:                  { label: 'Back',          offset: [0,    0,    -1.0], emoji: '⬇' },
  top:                   { label: 'Top',           offset: [0,    1.0,  0.1], emoji: '⬆' },
  detail:                { label: 'Close-up',      offset: [0,    0.05, 0.55], emoji: '🔍' },
};

/**
 * ProductCustomizer3D
 * Single canonical 3D customizer. Decals are placed via raycast — the user clicks
 * the model surface and the decal is projected onto that exact spot using the hit
 * point + face normal. This is the standard three.js DecalGeometry approach and
 * handles arbitrary curved surfaces (mug, jersey contour, tote bag) correctly.
 *
 * Interactions:
 *   - Orbit / zoom: drag empty space, scroll wheel (OrbitControls, damped, polar-bounded)
 *   - Place: click on the model surface (when a decal is selected and unplaced, or via the
 *     "drag-to-position" mode while a decal is selected) — re-anchors that decal to the hit
 *   - Select: click an existing decal → PivotControls gizmo appears for translate/rotate/scale
 */

type ProductType =
  | 'shirt'
  | 'jersey'
  | 'mug'
  | 'tumbler'
  | 'tote'
  | 'mousepad'
  | 'fan'
  | 'default';

interface ProductModelConfig {
  path: string;
  scale: number;
  position: [number, number, number];
  rotation: [number, number, number];
  camera: [number, number, number];
  defaultDecalSize: number;
  // Max decal width as a fraction of the mesh's smaller surface dimension.
  // Keeps text within the flat visible front area on apparel/flat products.
  // Leave unset for cylindrical products (mug, tumbler) so wrapping is allowed.
  maxDecalFraction?: number;
  // When true, this product can be displayed on a body mannequin (try-on mode).
  // Shirts/jerseys = true. Mugs/mousepads = false.
  wearable?: boolean;
  // Vertical offset to apply to the garment when try-on is active. Each garment
  // model has its origin in a slightly different place, so this is tuned per
  // product so the garment collar reaches the body's neck.
  tryOnOffsetY?: number;
}

export type BodySize = 'small' | 'medium' | 'large';
export type BodyGender = 'male' | 'female';
export type MaterialFinish = 'matte' | 'satin' | 'glossy' | 'textured';
export type PatternKind = 'none' | 'stripes-h' | 'stripes-v' | 'checker' | 'gradient';

export interface ProductAppearanceSettings {
  finish: MaterialFinish;
  pattern: PatternKind;
  patternAccent: string;
  meshColors: Record<string, string>;
  tryOn: boolean;
  bodySize: BodySize;
  bodyGender: BodyGender;
}

export const DEFAULT_PRODUCT_APPEARANCE: ProductAppearanceSettings = {
  finish: 'matte',
  pattern: 'none',
  patternAccent: '#000000',
  meshColors: {},
  tryOn: false,
  bodySize: 'medium',
  bodyGender: 'male',
};

// ─── product appearance presets ────────────────────────────────────────────
// Material finishes — applied to all product sub-meshes uniformly. Each preset
// tweaks roughness/metalness on the underlying MeshStandardMaterial.
export const MATERIAL_FINISHES: Record<MaterialFinish, {
  label: string;
  roughness: number;
  metalness: number;
  // Optional procedural normal/roughness map for the "textured" finish
  bumpiness?: number;
}> = {
  matte:    { label: 'Matte',    roughness: 0.95, metalness: 0.0 },
  satin:    { label: 'Satin',    roughness: 0.55, metalness: 0.0 },
  glossy:   { label: 'Glossy',   roughness: 0.20, metalness: 0.1 },
  textured: { label: 'Textured', roughness: 0.85, metalness: 0.0, bumpiness: 0.6 },
};

// Shared decal-material constants. Hoisted to module scope so we don't
// allocate a fresh Color/Vector2 on every decal rebuild (hot path during
// drag — the effect refires on every pose/size/opacity change).
const DECAL_EMISSIVE = new THREE.Color(0xffffff);
const DECAL_NORMAL_SCALE_HALF = new THREE.Vector2(0.5, 0.5);
const DECAL_NORMAL_SCALE_FULL = new THREE.Vector2(1, 1);

// ─── Fabric presets ────────────────────────────────────────────────────────
// One row per fabric material the customer can pick in the Options tab.
// `roughness`/`metalness` drive Three.js MeshStandardMaterial; `weave` picks
// the procedural bump pattern (built once and cached) so the texture
// actually changes between fabrics — cotton looks soft & matte, dri-fit
// shows a fine mesh dot pattern, linen has a coarse crossweave, etc.
export type FabricMaterial =
  | 'cotton'
  | 'cotton-poly'
  | 'poly'
  | 'drifit'
  | 'linen'
  | 'jersey'
  | 'silk';

type FabricPreset = {
  label: string;
  roughness: number;
  metalness: number;
  bumpScale: number;          // strength of the normal/bump map
  weave: 'plain' | 'mesh' | 'linen' | 'rib' | 'satin';
  repeat: number;             // how many tile repeats across the mesh
};

const FABRIC_PRESETS: Record<FabricMaterial, FabricPreset> = {
  // bumpScale lowered across the board — old values (0.35–0.75) made the
  // procedural patterns read as obvious checkerboards / dot grids instead
  // of as fabric texture. Real fabric weave should be barely perceptible
  // at normal zoom — material differences are conveyed primarily by
  // roughness/metalness, with bumpScale only as a subtle accent.
  'cotton':       { label: 'Cotton',        roughness: 0.95, metalness: 0.00, bumpScale: 0.06, weave: 'plain', repeat: 60 },
  'cotton-poly':  { label: 'Cotton-Poly',   roughness: 0.82, metalness: 0.02, bumpScale: 0.05, weave: 'plain', repeat: 60 },
  'poly':         { label: 'Polyester',     roughness: 0.48, metalness: 0.08, bumpScale: 0.03, weave: 'satin', repeat: 30 },
  'drifit':       { label: 'Dri-Fit',       roughness: 0.65, metalness: 0.04, bumpScale: 0.12, weave: 'mesh',  repeat: 80 },
  'linen':        { label: 'Linen',         roughness: 0.92, metalness: 0.00, bumpScale: 0.18, weave: 'linen', repeat: 40 },
  'jersey':       { label: 'Jersey Knit',   roughness: 0.74, metalness: 0.02, bumpScale: 0.10, weave: 'rib',   repeat: 50 },
  'silk':         { label: 'Silk Touch',    roughness: 0.22, metalness: 0.14, bumpScale: 0.02, weave: 'satin', repeat: 32 },
};

// Build a small (256×256) procedural weave normal map. Cached by weave kind
// so we don't regenerate the same canvas every frame. Each weave pattern
// draws a fake "lit from upper-left" gradient so when Three.js samples it
// as a normal map, the high-frequency dots/threads catch real lighting.
const _weaveCache: Partial<Record<FabricPreset['weave'], THREE.Texture>> = {};
function buildWeaveTexture(weave: FabricPreset['weave']): THREE.Texture {
  if (_weaveCache[weave]) return _weaveCache[weave] as THREE.Texture;
  const size = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d')!;
  // Neutral normal-map base color (R=128, G=128, B=255 = "flat" normal).
  g.fillStyle = '#8080ff';
  g.fillRect(0, 0, size, size);

  switch (weave) {
    case 'plain': {
      // Soft, low-frequency noise — should read as a faint fabric grain,
      // not a checkerboard. Sparse, jittered pixels at low alpha.
      const img = g.getImageData(0, 0, size, size);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        if (Math.random() > 0.7) continue;
        const v = (Math.random() - 0.5) * 12;
        d[i]     = Math.max(0, Math.min(255, d[i]     + v));
        d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + v));
      }
      g.putImageData(img, 0, 0);
      break;
    }
    case 'mesh': {
      // Athletic Dri-Fit micro-mesh — very fine, very faint perforations.
      // Smaller dots + much lower alpha than before; reads as texture from
      // arm's length, not as polka dots up close.
      g.fillStyle = 'rgba(0,0,0,0.10)';
      for (let y = 0; y < size; y += 5) {
        for (let x = (y % 10 === 0 ? 0 : 2.5); x < size; x += 5) {
          g.beginPath();
          g.arc(x, y, 0.7, 0, Math.PI * 2);
          g.fill();
        }
      }
      break;
    }
    case 'linen': {
      // Coarse natural slubs — only horizontal threads visible, irregular
      // spacing and lengths so it doesn't look like graph paper.
      g.strokeStyle = 'rgba(0,0,0,0.22)';
      for (let y = 0; y < size; y += 4 + Math.random() * 4) {
        g.lineWidth = 0.6 + Math.random() * 0.8;
        const startX = Math.random() * 30;
        const endX = size - Math.random() * 30;
        g.beginPath();
        g.moveTo(startX, y + (Math.random() - 0.5) * 1.5);
        g.lineTo(endX, y + (Math.random() - 0.5) * 1.5);
        g.stroke();
      }
      // A few cross threads, very sparse, for slub character.
      g.strokeStyle = 'rgba(0,0,0,0.12)';
      for (let x = 0; x < size; x += 12 + Math.random() * 12) {
        g.lineWidth = 0.5;
        g.beginPath();
        g.moveTo(x, 0); g.lineTo(x + (Math.random() - 0.5) * 3, size);
        g.stroke();
      }
      break;
    }
    case 'rib': {
      // Vertical ribbing — subtle, narrow stripes.
      for (let x = 0; x < size; x += 4) {
        const dark = (x / 4) % 2 === 0;
        g.fillStyle = dark ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.04)';
        g.fillRect(x, 0, 3, size);
      }
      break;
    }
    case 'satin': {
      // Subtle diagonal sheen — silk / smooth polyester.
      const grd = g.createLinearGradient(0, 0, size, size);
      grd.addColorStop(0,   'rgba(255,255,255,0.10)');
      grd.addColorStop(0.5, 'rgba(0,0,0,0.05)');
      grd.addColorStop(1,   'rgba(255,255,255,0.10)');
      g.fillStyle = grd;
      g.fillRect(0, 0, size, size);
      break;
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  _weaveCache[weave] = tex;
  return tex;
}

// 12-color palette + custom picker. These are the quick-click swatches users
// can apply to the whole product or to individual clicked sub-meshes.
const COLOR_PALETTE: { hex: string; name: string }[] = [
  { hex: '#ffffff', name: 'White' },
  { hex: '#000000', name: 'Black' },
  { hex: '#9ca3af', name: 'Gray' },
  { hex: '#ef4444', name: 'Red' },
  { hex: '#f97316', name: 'Orange' },
  { hex: '#facc15', name: 'Yellow' },
  { hex: '#22c55e', name: 'Green' },
  { hex: '#14b8a6', name: 'Teal' },
  { hex: '#3b82f6', name: 'Blue' },
  { hex: '#6366f1', name: 'Indigo' },
  { hex: '#a855f7', name: 'Purple' },
  { hex: '#ec4899', name: 'Pink' },
];

// Tiny canvas-rendered preview of each pattern for the picker thumbnails.
export function PatternThumbnail({ kind, base, accent, selected }: {
  kind: PatternKind;
  base: string;
  accent: string;
  selected: boolean;
}) {
  // Render the pattern at small size as inline SVG (faster than a canvas per render)
  const sz = 48;
  let content: React.ReactNode = null;
  if (kind === 'none') {
    content = <rect x={0} y={0} width={sz} height={sz} fill={base} />;
  } else if (kind === 'stripes-h') {
    content = (
      <>
        <rect x={0} y={0} width={sz} height={sz} fill={base} />
        {[0, 12, 24, 36].map((y) => (
          <rect key={y} x={0} y={y} width={sz} height={6} fill={accent} />
        ))}
      </>
    );
  } else if (kind === 'stripes-v') {
    content = (
      <>
        <rect x={0} y={0} width={sz} height={sz} fill={base} />
        {[0, 12, 24, 36].map((x) => (
          <rect key={x} x={x} y={0} width={6} height={sz} fill={accent} />
        ))}
      </>
    );
  } else if (kind === 'checker') {
    content = (
      <>
        <rect x={0} y={0} width={sz} height={sz} fill={base} />
        {[0, 1, 2, 3].flatMap((r) =>
          [0, 1, 2, 3].map((c) =>
            (r + c) % 2 === 0 ? (
              <rect key={`${r}-${c}`} x={c * 12} y={r * 12} width={12} height={12} fill={accent} />
            ) : null
          )
        )}
      </>
    );
  } else if (kind === 'gradient') {
    content = (
      <>
        <defs>
          <linearGradient id={`grad-${kind}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} />
            <stop offset="100%" stopColor={base} />
          </linearGradient>
        </defs>
        <rect x={0} y={0} width={sz} height={sz} fill={`url(#grad-${kind})`} />
      </>
    );
  }
  return (
    <svg
      width={sz}
      height={sz}
      viewBox={`0 0 ${sz} ${sz}`}
      className={`rounded-md ${selected ? 'ring-2 ring-blue-600 ring-offset-1' : 'ring-1 ring-slate-200'}`}
    >
      {content}
    </svg>
  );
}

// Procedural pattern overlays. Each generates a canvas texture at runtime that
// can be applied as a material map. Patterns combine with the base color.
export const PATTERN_LABELS: Record<PatternKind, string> = {
  'none': 'Solid',
  'stripes-h': 'Stripes ⇄',
  'stripes-v': 'Stripes ⇅',
  'checker': 'Checker',
  'gradient': 'Gradient',
};

// Human model paths (Universal Base Characters pack — Superhero Male/Female).
// The folder name has spaces and brackets; URL-encoded for browser fetch.
// Companion .bin and .png files must live in the same folder as the .gltf.
const HUMAN_FOLDER =
  '/models/Universal%20Base%20Characters%5BStandard%5D/Universal%20Base%20Characters%5BStandard%5D/Base%20Characters/Godot%20-%20UE';
const BODY_MODELS: Record<BodyGender, string> = {
  male: `${HUMAN_FOLDER}/Superhero_Male_FullBody.gltf`,
  female: `${HUMAN_FOLDER}/Superhero_Female_FullBody.gltf`,
};

// Non-uniform scales applied to the human GLB. We deliberately scale the body
// SMALLER than the garment in width so the T-pose arms tuck inside the
// sleeves rather than poking out — gives a more convincing "wearing it" look.
const BODY_SIZES: Record<BodySize, {
  widthScale: number;
  heightScale: number;
  // Procedural fallback proportions (used only if no GLB is provided)
  torsoWidth: number;
  torsoHeight: number;
  shoulderWidth: number;
  armLength: number;
  legLength: number;
  bodyScale: number;
  label: string;
}> = {
  small:  { widthScale: 0.62, heightScale: 0.95, torsoWidth: 0.32, torsoHeight: 0.80, shoulderWidth: 0.78, armLength: 0.70, legLength: 0.95, bodyScale: 0.90, label: 'S' },
  medium: { widthScale: 0.72, heightScale: 1.00, torsoWidth: 0.38, torsoHeight: 0.85, shoulderWidth: 0.92, armLength: 0.75, legLength: 1.00, bodyScale: 1.00, label: 'M' },
  large:  { widthScale: 0.85, heightScale: 1.05, torsoWidth: 0.46, torsoHeight: 0.90, shoulderWidth: 1.06, armLength: 0.80, legLength: 1.05, bodyScale: 1.10, label: 'L' },
};

const PRODUCT_MODELS: Record<ProductType, ProductModelConfig> = {
  shirt: {
    path: '/models-optimized/oversized_t-shirt.glb',
    scale: 1.45,
    // Position [0,0,0] paired with the auto-centering in ProductMesh puts
    // the shirt's geometric center exactly at world origin — the camera
    // (also looking at origin) then frames it dead-center on first open.
    // The `tryOnOffsetY` still applies on top of this for the mannequin
    // mode so try-on positioning isn't disturbed.
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    camera: [0, 0, 3.0],
    defaultDecalSize: 0.6,
    maxDecalFraction: 0.38,
    wearable: true,
    tryOnOffsetY: 0.65,
  },
  jersey: {
    path: '/models/sports_jersey.glb',
    scale: 1.25,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    camera: [0, 0, 3.8],
    defaultDecalSize: 0.6,
    maxDecalFraction: 0.35,
    wearable: true,
    tryOnOffsetY: 0.85,
  },
  mug: {
    // Mug + tote were starting bottom-aligned because the per-product
    // position offset was pulling them well below world origin even after
    // the auto-centering group ran. Zeroing the Y offset and slightly
    // upsizing the scale puts the mug dead-centre in the viewport at
    // first load. Camera Z tightened so the mug fills the frame.
    path: '/models/plain_mug.glb',
    scale: 1.8,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    camera: [0, 0, 2.2],
    defaultDecalSize: 0.45,
    // no maxDecalFraction — cylindrical wrap looks correct
  },
  tumbler: {
    path: '/models/plain_mug.glb', // fallback to mug; replace when tumbler glb exists
    scale: 1.6,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    camera: [0, 0, 2.4],
    defaultDecalSize: 0.4,
    // no maxDecalFraction — cylindrical wrap looks correct
  },
  tote: {
    // Tote GLB is unusually tall — at scale 0.28 with a 4.6m camera the
    // body fell out of frame and only the handles read. Dropping the scale
    // back down + pushing the camera out so the entire bag fits in the
    // viewport with margin to spare. Position stays at origin so the
    // auto-centering group handles the bbox centroid correctly.
    path: '/models-optimized/tote_bag.glb',
    scale: 0.22,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    camera: [0, 0, 5.8],
    defaultDecalSize: 0.55,
    maxDecalFraction: 0.55,
  },
  mousepad: {
    path: '/models-optimized/mouse_pad_keyboard_pad.glb',
    scale: 0.09,
    position: [0, -0.15, 0],
    rotation: [0, 0, 0],
    camera: [0, 1.6, 2.8],
    defaultDecalSize: 0.7,
    maxDecalFraction: 0.75,
  },
  fan: {
    // GLB native size: 0.1 × 0.65 × 1.05 with the long axis on Z. Rotated 90°
    // around Y so the long axis becomes X (horizontal on screen), giving a
    // proper front-facing view of the fan. Scale 2.4 makes it ~2.5 units wide.
    path: '/models/hw2_handfan.glb',
    scale: 2.4,
    position: [0, -0.55, 0],
    rotation: [0, Math.PI / 2, 0],
    camera: [0, 0.3, 4.5],
    defaultDecalSize: 0.55,
    maxDecalFraction: 0.55,
  },
  default: {
    path: '/models/plain_mug.glb',
    scale: 1.3,
    position: [0, -0.5, 0],
    rotation: [0, 0, 0],
    camera: [0, 0.2, 3.2],
    defaultDecalSize: 0.5,
  },
};

const EMPTY_ELEMENTS: DesignElement[] = [];

function resolveProductType(input?: string): ProductType {
  if (!input) return 'default';
  const k = input.toLowerCase();
  // Specific product matches first (SKU prefixes + product names)
  if (k.includes('shirt') || k.startsWith('ts')) return 'shirt';
  if (k.includes('jersey') || k.startsWith('jr')) return 'jersey';
  if (k.includes('tumbler') || k.startsWith('tb')) return 'tumbler';
  if (k.includes('mug') || k.startsWith('mg')) return 'mug';
  if (k.includes('mouse') || k.includes('mousepad') || k.startsWith('mp')) return 'mousepad';
  if (k.includes('tote') || k.includes('bag') || k.includes('pouch') || k.includes('purse') || k.startsWith('ot') || k.startsWith('cp')) return 'tote';
  if (k.includes('fan') || k.startsWith('ff')) return 'fan';
  // Category fallbacks (used when product.category is passed instead of SKU)
  if (k.includes('apparel') || k.includes('clothing')) return 'shirt';
  if (k.includes('drinkware') || k.includes('cup')) return 'mug';
  if (k.includes('bags')) return 'tote';
  if (k.includes('accessor')) return 'mousepad';
  return 'default';
}

// ─── text → canvas → texture ────────────────────────────────────────────────
function textToTexture(opts: {
  text: string;
  font: string;
  color: string;
  stroke?: number;
  strokeColor?: string;
  shadow?: number;
  shadowColor?: string;
  letterSpacing?: number;
  fontWeight?: 'normal' | 'bold' | 'black';
  italic?: boolean;
}): THREE.CanvasTexture {
  const { text, font, color, stroke = 0, strokeColor = '#ffffff', shadow = 0, shadowColor = '#000000', letterSpacing = 0, fontWeight = 'bold', italic = false } = opts;
  // High-resolution canvas — the decal is projected onto a curved surface and
  // viewed at varying angles, so we need a lot of source pixels to stay sharp.
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Canvas CSS font shorthand: [style] [weight] [size] [family]. Weight maps
  // to normal/bold/900 so the sidebar toggle has teeth; italic is a style
  // prefix so Pacifico/Permanent Marker stay legible when italic is off.
  const weightCss = fontWeight === 'black' ? '900' : fontWeight === 'normal' ? '400' : '700';
  const styleCss = italic ? 'italic' : 'normal';
  let fontSize = canvas.height * 0.78;
  ctx.font = `${styleCss} ${weightCss} ${fontSize}px ${font}`;
  // CSS letter-spacing — supported in modern Canvas 2D. Each px in UI scales
  // up to ~14px on the 2048-wide canvas so design intent carries over.
  (ctx as any).letterSpacing = `${letterSpacing * 14}px`;
  while (ctx.measureText(text).width > canvas.width * 0.92 && fontSize > 24) {
    fontSize -= 8;
    ctx.font = `${styleCss} ${weightCss} ${fontSize}px ${font}`;
  }

  const cx = canvas.width / 2;
  const cy = canvas.height / 2;

  // Drop shadow — set BEFORE drawing so the stroke + fill both inherit the blur
  if (shadow > 0) {
    ctx.shadowColor = shadowColor;
    ctx.shadowBlur = shadow * 14;
    ctx.shadowOffsetX = shadow * 3;
    ctx.shadowOffsetY = shadow * 3;
  }

  // Stroke (outline) drawn underneath the fill
  if (stroke > 0) {
    ctx.lineWidth = stroke * 14;
    ctx.strokeStyle = strokeColor;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeText(text || ' ', cx, cy);
  }

  // Reset shadow on the fill pass so the fill itself is crisp (only the
  // outline + edges of the fill carry the shadow, which looks cleaner).
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;

  ctx.fillStyle = color;
  ctx.fillText(text || ' ', cx, cy);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function useDecalTexture(el: DesignElement): THREE.Texture | null {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);

  useEffect(() => {
    let cancelled = false;
    let created: THREE.Texture | null = null;

    if (el.type === 'text') {
      const t = textToTexture({
        text: el.content,
        font: el.font || 'Arial, sans-serif',
        color: el.color || '#000000',
        stroke: (el as any).stroke,
        strokeColor: (el as any).strokeColor,
        shadow: (el as any).shadow,
        shadowColor: (el as any).shadowColor,
        letterSpacing: (el as any).letterSpacing,
        fontWeight: (el as any).fontWeight,
        italic: (el as any).italic,
      });
      created = t;
      setTexture(t);
    } else if (el.type === 'image' && el.content) {
      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin('anonymous');
      loader.load(
        el.content,
        (t) => {
          if (cancelled) {
            t.dispose();
            return;
          }
          t.colorSpace = THREE.SRGBColorSpace;
          t.anisotropy = 8;
          // Linear filtering with no mipmaps keeps logo edges crisp at small
          // sizes — mipmaps introduce a faint colored fringe when the texture
          // is downsampled below ~50%, which combined with transparent PNGs
          // produces the "dark border" effect.
          t.minFilter = THREE.LinearFilter;
          t.magFilter = THREE.LinearFilter;
          t.generateMipmaps = false;
          // Mirror by negating repeat + shifting offset so the texture flips
          // about its center, not its origin (which would put it off-decal).
          if ((el as any).flipX) { t.repeat.x = -1; t.offset.x = 1; }
          if ((el as any).flipY) { t.repeat.y = -1; t.offset.y = 1; }
          t.needsUpdate = true;
          created = t;
          setTexture(t);
        },
        undefined,
        () => setTexture(null),
      );
    } else {
      setTexture(null);
    }

    return () => {
      cancelled = true;
      if (created) created.dispose();
    };
  }, [el.type, el.content, el.font, el.color, (el as any).stroke, (el as any).strokeColor, (el as any).shadow, (el as any).shadowColor, (el as any).letterSpacing, (el as any).flipX, (el as any).flipY, (el as any).fontWeight, (el as any).italic]);

  return texture;
}

/**
 * Validates a user-supplied hex string; returns `fallback` if it isn't a
 * valid CSS color. Guards every pattern path from a mid-typing color input
 * crashing the Three material pipeline (`new THREE.Color("")` throws).
 */
function safeHex(input: string | undefined | null, fallback: string): string {
  const v = (input || '').trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) return v;
  return fallback;
}

// Build a procedural pattern texture (stripes/checker/gradient). The pattern
// uses `accentColor` over `baseColor` so it tints with whatever the user picks.
function buildPatternTexture(
  pattern: PatternKind,
  baseColor: string,
  accentColor: string,
): THREE.Texture | null {
  if (pattern === 'none') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  // Some GPU drivers refuse an additional 2D context when WebGL is already
  // heavy — fail soft, not hard.
  if (!ctx) return null;
  ctx.fillStyle = safeHex(baseColor, '#ffffff');
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = safeHex(accentColor, '#000000');

  if (pattern === 'stripes-h') {
    const stripeH = 32;
    for (let y = 0; y < c.height; y += stripeH * 2) {
      ctx.fillRect(0, y, c.width, stripeH);
    }
  } else if (pattern === 'stripes-v') {
    const stripeW = 32;
    for (let x = 0; x < c.width; x += stripeW * 2) {
      ctx.fillRect(x, 0, stripeW, c.height);
    }
  } else if (pattern === 'checker') {
    const cell = 64;
    for (let y = 0; y < c.height; y += cell) {
      for (let x = 0; x < c.width; x += cell) {
        if (((x / cell) + (y / cell)) % 2 === 0) {
          ctx.fillRect(x, y, cell, cell);
        }
      }
    }
  } else if (pattern === 'gradient') {
    const grad = ctx.createLinearGradient(0, 0, 0, c.height);
    grad.addColorStop(0, safeHex(accentColor, '#000000'));
    grad.addColorStop(1, safeHex(baseColor, '#ffffff'));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, c.width, c.height);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  // Tile the pattern across the mesh UVs. Most product GLBs lay out the
  // printable surface over only a fraction of UV space, so without tiling a
  // single pattern cell can cover an entire mesh (body lands on a white
  // checker cell, sleeves on a red one — looking like only the sleeves got
  // colored). Dense tiling guarantees each sub-mesh sees multiple pattern
  // cells regardless of its UV island size.
  // Gradient is NOT tiled — it should sweep the mesh once top-to-bottom.
  const r = pattern === 'gradient' ? 1 : 8;
  tex.repeat.set(r, r);
  tex.anisotropy = 8;
  return tex;
}

// ─── product mesh (loads GLB, applies base color, captures mesh refs) ──────
interface ProductMeshProps {
  url: string;
  baseColor?: string;
  // Per-sub-mesh color overrides (mesh name → hex). Used by click-to-paint.
  meshColors?: Record<string, string>;
  finish: MaterialFinish;
  pattern: PatternKind;
  patternAccent: string;
  /** Active fabric preset (cotton, drifit, linen, …). Empty/undefined → fall through to `finish`. */
  fabric?: string;
  // Which mesh is currently "selected" for paint mode (gets a subtle highlight)
  paintTargetName?: string | null;
  onMeshesReady: (meshes: THREE.Mesh[]) => void;
  onSurfaceClick: (e: ThreeEvent<MouseEvent>) => void;
  onSurfacePointerMissed?: () => void;
}

function ProductMesh({
  url,
  baseColor,
  meshColors,
  finish,
  pattern,
  patternAccent,
  fabric,
  paintTargetName,
  onMeshesReady,
  onSurfaceClick,
}: ProductMeshProps) {
  const { scene } = useGLTF(url);
  // Clone so per-instance material edits don't poison the cached GLTF
  const cloned = useMemo(() => scene.clone(true), [scene]);
  const meshesRef = useRef<THREE.Mesh[]>([]);

  // Panel revision #4 — auto-centering. Different GLBs ship with different
  // origin points (some center, some have origin at feet/floor, etc.). We
  // measure the bounding box of the cloned scene and translate it so its
  // geometric center sits at world (0, 0, 0). The orbit camera then frames
  // the product correctly from every angle without per-model fiddling.
  const centerOffset = useMemo(() => {
    const box = new THREE.Box3().setFromObject(cloned);
    const c = box.getCenter(new THREE.Vector3());
    return [-c.x, -c.y, -c.z] as [number, number, number];
  }, [cloned]);

  // Initial mount: clone the GLB's materials so we own them and capture meshes.
  useEffect(() => {
    const collected: THREE.Mesh[] = [];
    cloned.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        const mesh = c as THREE.Mesh;
        const mat = (mesh.material as THREE.Material | THREE.Material[]);
        const cloneMat = (m: THREE.Material) => m.clone();
        mesh.material = Array.isArray(mat) ? mat.map(cloneMat) : cloneMat(mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        // Track whether THIS mesh has its own (modeler-provided) UV map. If
        // yes → use the texture-based pattern path (clean, matches the GLB's
        // intended unwrap). If no → use the shader fallback that doesn't
        // need UVs. Tracked on userData so the apply effect can branch.
        const geom = mesh.geometry as THREE.BufferGeometry;
        const hadRealUVs = !!(geom && geom.attributes.uv);
        (mesh.userData as any).__hasRealUVs = hadRealUVs;

        if (geom && geom.attributes.position && !hadRealUVs) {
          // Generate planar UVs so we always have *something* to sample for
          // decals (which we never want to skip).
          if (!geom.boundingBox) geom.computeBoundingBox();
          const bb = geom.boundingBox!;
          const pos = geom.attributes.position;
          const uv = new Float32Array(pos.count * 2);
          for (let i = 0; i < pos.count; i++) {
            uv[i * 2] = (pos.getX(i) - bb.min.x) / (bb.max.x - bb.min.x || 1);
            uv[i * 2 + 1] = (pos.getY(i) - bb.min.y) / (bb.max.y - bb.min.y || 1);
          }
          geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        }

        collected.push(mesh);
      }
    });
    meshesRef.current = collected;
    onMeshesReady(collected);
  }, [cloned, onMeshesReady]);

  // Apply colors + finish + pattern every time those inputs change.
  //
  // TWO paths:
  //   1. Mesh ships with proper UVs (most product GLBs) → use a CanvasTexture
  //      so the pattern follows the modeler's intended unwrap. Clean bands,
  //      no smudging, gradient works correctly.
  //   2. Mesh has no UVs (e.g. sports_jersey.glb) → use a fragment-shader
  //      fallback that computes the pattern from normalized object-space
  //      coordinates. Less perfect but UV-free.
  useEffect(() => {
    const finishPreset = MATERIAL_FINISHES[finish] || MATERIAL_FINISHES.matte;
    // Fabric preset override — if the customer picked a fabric, its
    // roughness/metalness/normal map win over the generic finish. Falls
    // back to null when no fabric is set so non-wearable products are
    // unaffected.
    const fabricKey = (fabric || '').toLowerCase() as FabricMaterial;
    const fabricPreset = FABRIC_PRESETS[fabricKey] || null;
    const fabricNormal = fabricPreset ? buildWeaveTexture(fabricPreset.weave) : null;
    if (fabricNormal && fabricPreset) {
      // Set how many tiles cover the mesh — high repeat = fine grain.
      const r = fabricPreset.repeat;
      fabricNormal.repeat.set(r, r);
      fabricNormal.needsUpdate = true;
    }

    // Validate colors up front so downstream Three APIs never receive invalid
    // CSS — a half-typed hex from the color picker was a known crash source.
    const safeBase = safeHex(baseColor, '#ffffff');
    const safeAccent = safeHex(patternAccent, '#000000');

    // Shared CanvasTexture for the UV path — built once per pattern change.
    const patternTex =
      pattern !== 'none'
        ? buildPatternTexture(pattern, safeBase, safeAccent)
        : null;

    // Shader-mode integer for the no-UV fallback path.
    const patternMode =
      pattern === 'stripes-h' ? 1 :
      pattern === 'stripes-v' ? 2 :
      pattern === 'checker' ? 3 :
      pattern === 'gradient' ? 4 : 0;

    const accentVec = new THREE.Color(safeAccent);

    for (const mesh of meshesRef.current) {
      // Skip disposed / detached meshes — StrictMode double-invoke or a
      // product swap mid-pattern-change can leave stale references in the
      // ref array. Touching `.material` on a disposed mesh throws in Three.
      if (!mesh || !mesh.geometry || !mesh.material) continue;
        // A planar UV set is generated for models without authored UVs above,
        // so use a texture overlay whenever possible. The old object-space
        // shader fallback was too subtle on some GLBs and looked like a no-op.
        const useTexturePath = !!(mesh.geometry as THREE.BufferGeometry)?.attributes?.uv;
      const apply = (m: THREE.Material) => {
        if (!m || !('color' in m)) return;
        const std = m as THREE.MeshStandardMaterial;
        // Per-mesh color override (from click-to-paint) wins, else baseColor.
        // All colors are validated before hitting THREE.Color so a malformed
        // hex (e.g. "#ab" mid-typing) never crashes the material update.
        const raw = meshColors?.[mesh.name]
          || (baseColor && baseColor.toLowerCase() !== '#ffffff' ? baseColor : '#ffffff');
        std.color = new THREE.Color(safeHex(raw, '#ffffff'));
        std.roughness = finishPreset.roughness;
        std.metalness = finishPreset.metalness;

        // Fabric overrides finish when present. We always reset the normal
        // map to null first so switching fabrics-off cleans up cleanly.
        if (fabricPreset && fabricNormal) {
          std.roughness = fabricPreset.roughness;
          std.metalness = fabricPreset.metalness;
          std.normalMap = fabricNormal;
          std.normalScale = new THREE.Vector2(fabricPreset.bumpScale, fabricPreset.bumpScale);
        } else {
          std.normalMap = null;
          std.normalScale = new THREE.Vector2(1, 1);
        }
        std.needsUpdate = true;

        // ─── PATH A: real UVs → texture-based pattern ──────────────────
        // Clean, fast, follows the GLB's intended unwrap exactly.
        if (useTexturePath) {
          std.map = patternTex; // null clears any prior pattern
          std.needsUpdate = true;
          if (paintTargetName && mesh.name === paintTargetName) {
            std.emissive = new THREE.Color('#444477');
            std.emissiveIntensity = 0.3;
          } else {
            std.emissive = new THREE.Color('#000000');
            std.emissiveIntensity = 0;
          }
          return;
        }

        // ─── PATH B: no real UVs → fragment-shader fallback ────────────
        std.map = null;

        // Highlight selected mesh for paint mode
        if (paintTargetName && mesh.name === paintTargetName) {
          std.emissive = new THREE.Color('#444477');
          std.emissiveIntensity = 0.3;
        } else {
          std.emissive = new THREE.Color('#000000');
          std.emissiveIntensity = 0;
        }

        // Recompute the mesh's own bounds for the shader so the pattern
        // normalizes XYZ to 0..1 across the whole mesh.
        const meshGeom = mesh.geometry as THREE.BufferGeometry;
        if (meshGeom && !meshGeom.boundingBox) meshGeom.computeBoundingBox();
        const bbox = meshGeom?.boundingBox;
        const boundsMin = bbox
          ? new THREE.Vector3(bbox.min.x, bbox.min.y, bbox.min.z)
          : new THREE.Vector3(-1, -1, -1);
        const boundsSize = bbox
          ? new THREE.Vector3(
              Math.max(bbox.max.x - bbox.min.x, 1e-6),
              Math.max(bbox.max.y - bbox.min.y, 1e-6),
              Math.max(bbox.max.z - bbox.min.z, 1e-6),
            )
          : new THREE.Vector3(2, 2, 2);

        // Install (or update) the pattern shader hook. Uniforms are referenced
        // by both our closure and the compiled shader, so updating `.value`
        // propagates without a recompile.
        const userData = std.userData as { __patternUniforms?: any };
        if (!userData.__patternUniforms) {
          const uniforms = {
            uPatternMode: { value: patternMode },
            uPatternAccent: { value: accentVec.clone() },
            uPatternScale: { value: 6.0 }, // bands across the bounding box
            uBoundsMin: { value: boundsMin.clone() },
            uBoundsSize: { value: boundsSize.clone() },
          };
          userData.__patternUniforms = uniforms;

          std.onBeforeCompile = (shader) => {
            shader.uniforms.uPatternMode = uniforms.uPatternMode;
            shader.uniforms.uPatternAccent = uniforms.uPatternAccent;
            shader.uniforms.uPatternScale = uniforms.uPatternScale;
            shader.uniforms.uBoundsMin = uniforms.uBoundsMin;
            shader.uniforms.uBoundsSize = uniforms.uBoundsSize;

            shader.vertexShader = shader.vertexShader
              .replace(
                '#include <common>',
                `#include <common>\nvarying vec3 vObjPos;`
              )
              .replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>\nvObjPos = position;`
              );

            shader.fragmentShader = shader.fragmentShader
              .replace(
                '#include <common>',
                `#include <common>
                 varying vec3 vObjPos;
                 uniform int uPatternMode;
                 uniform vec3 uPatternAccent;
                 uniform float uPatternScale;
                 uniform vec3 uBoundsMin;
                 uniform vec3 uBoundsSize;`
              )
              .replace(
                '#include <color_fragment>',
                `#include <color_fragment>
                 if (uPatternMode != 0) {
                   // Normalize object-space position to 0..1 across the mesh's
                   // own bounding box. Now uPatternScale = 6 always means
                   // "6 bands across the mesh" regardless of GLB scale.
                   vec3 n = (vObjPos - uBoundsMin) / uBoundsSize;
                   float t = 0.0;
                   if (uPatternMode == 1) {
                     // horizontal stripes
                     t = step(0.5, fract(n.y * uPatternScale));
                   } else if (uPatternMode == 2) {
                     // vertical stripes
                     t = step(0.5, fract(n.x * uPatternScale));
                   } else if (uPatternMode == 3) {
                     // checker — bands on both axes, XOR'd
                     float bx = step(0.5, fract(n.x * uPatternScale));
                     float by = step(0.5, fract(n.y * uPatternScale));
                     t = mod(bx + by, 2.0);
                   } else if (uPatternMode == 4) {
                     // top-down gradient (1 at top, 0 at bottom)
                     t = clamp(n.y, 0.0, 1.0);
                   }
                   diffuseColor.rgb = mix(diffuseColor.rgb, uPatternAccent, t);
                 }`
              );
          };
        } else {
          // Refresh ALL uniforms on every change — keeps state consistent
          // even when the user switches products and the mesh's bounds change.
          userData.__patternUniforms.uPatternMode.value = patternMode;
          userData.__patternUniforms.uPatternAccent.value.copy(accentVec);
          userData.__patternUniforms.uBoundsMin.value.copy(boundsMin);
          userData.__patternUniforms.uBoundsSize.value.copy(boundsSize);
        }

        std.needsUpdate = true;
      };
      // One bad material shouldn't bring down the whole pattern pass — a
      // single mesh with a dead shader context used to crash the entire canvas.
      try {
        const mat = mesh.material as THREE.Material | THREE.Material[];
        if (Array.isArray(mat)) mat.forEach(apply); else apply(mat);
      } catch (err) {
        if (typeof window !== 'undefined' && (window as any).__CUSTOMATE_DEBUG__) {
          console.warn('Pattern apply failed for mesh', mesh?.name, err);
        }
      }
    }
    return () => patternTex?.dispose();
  }, [baseColor, meshColors, finish, pattern, patternAccent, fabric, paintTargetName]);

  return (
    // The outer group nudges the cloned scene so its bbox center lives at
    // local origin. The PRODUCT_MODELS.position offset is then applied by the
    // parent <group> wrapper — keeps existing per-product nudges working
    // while guaranteeing visual centering across every camera preset.
    <group position={centerOffset}>
      <primitive
        object={cloned}
        onPointerDown={onSurfaceClick}
      />
    </group>
  );
}

/**
 * Removes triangles from a DecalGeometry whose face normal points opposite
 * to the projection direction.
 *
 * Why: DecalGeometry projects through the full bounding-box depth and
 * relies on backface culling to hide the far side. But on double-sided
 * meshes (typical for t-shirts / totes where THREE imports the GLB with
 * material.side = DoubleSide), the back face is still rendered, producing
 * a mirrored decal on the opposite side of the product.
 *
 * Returns a NEW BufferGeometry with only forward-facing triangles, or
 * null if every triangle was facing away.
 */
function filterDecalByFacing(
  geometry: any,
  projectionDir: THREE.Vector3,
  minDot: number,
): THREE.BufferGeometry | null {
  const posAttr = geometry.getAttribute('position');
  const normAttr = geometry.getAttribute('normal');
  const uvAttr = geometry.getAttribute('uv');
  if (!posAttr || !normAttr) return geometry;

  const dir = projectionDir.clone().normalize();
  const triCount = posAttr.count / 3;
  const keepPos: number[] = [];
  const keepNorm: number[] = [];
  const keepUv: number[] = [];

  for (let t = 0; t < triCount; t++) {
    // Average the three vertex normals to get a stable face direction.
    // DecalGeometry copies the source mesh's vertex normals which is
    // good enough for orientation testing.
    const i = t * 3;
    let nx = 0, ny = 0, nz = 0;
    for (let v = 0; v < 3; v++) {
      nx += normAttr.getX(i + v);
      ny += normAttr.getY(i + v);
      nz += normAttr.getZ(i + v);
    }
    nx /= 3; ny /= 3; nz /= 3;
    const len = Math.hypot(nx, ny, nz) || 1;
    const dot = (nx * dir.x + ny * dir.y + nz * dir.z) / len;
    if (dot < minDot) continue; // facing away — drop the triangle

    for (let v = 0; v < 3; v++) {
      const k = i + v;
      keepPos.push(posAttr.getX(k), posAttr.getY(k), posAttr.getZ(k));
      keepNorm.push(normAttr.getX(k), normAttr.getY(k), normAttr.getZ(k));
      if (uvAttr) keepUv.push(uvAttr.getX(k), uvAttr.getY(k));
    }
  }

  if (keepPos.length === 0) return null;

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(keepPos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(keepNorm, 3));
  if (uvAttr && keepUv.length) {
    out.setAttribute('uv', new THREE.Float32BufferAttribute(keepUv, 2));
  }
  return out;
}

// ─── decal projected onto target mesh using DecalGeometry ──────────────────
interface ProjectedDecalProps {
  element: DesignElement;
  targetMesh: THREE.Mesh | null;
  allMeshes: THREE.Mesh[];
  selected: boolean;
  onSelect: () => void;
  onTransform: (next: Partial<DesignElement>) => void;
  maxDecalFraction?: number;
}

function ProjectedDecal({
  element,
  targetMesh,
  allMeshes,
  selected,
  onSelect,
  onTransform,
  maxDecalFraction,
}: ProjectedDecalProps) {
  const { scene } = useThree();
  const texture = useDecalTexture(element);

  // Fallback pose when the user hasn't clicked yet: anchor at the front face
  // of the target mesh's bounding box (in WORLD space). Used until the user
  // clicks the surface, which captures a real raycast pose.
  const pose = useMemo(() => {
    if (!targetMesh) return null;
    targetMesh.updateMatrixWorld(true);

    if (element.normal) {
      return {
        position: new THREE.Vector3(
          element.position.x,
          element.position.y,
          element.position.z ?? 0,
        ),
        normal: new THREE.Vector3(
          element.normal.x,
          element.normal.y,
          element.normal.z,
        ).normalize(),
      };
    }
    const bb = new THREE.Box3().setFromObject(targetMesh);
    const center = bb.getCenter(new THREE.Vector3());
    center.z = bb.max.z + 0.001;

    // Use the placement hint so the initial (un-clicked) decal lands where
    // the customer would expect it — e.g. upper-chest for "Center Front",
    // not at the geometric bounding-box mid-point (which is the belly).
    const placement = element.placement;
    const meshH = bb.max.y - bb.min.y;
    const meshW = bb.max.x - bb.min.x;
    if (placement === 'Left Chest') {
      center.y = bb.min.y + meshH * 0.72;
      center.x -= meshW * 0.18;
    } else if (placement === 'Full Front') {
      center.y = bb.min.y + meshH * 0.55;
    } else if (placement === 'Center Back') {
      center.y = bb.min.y + meshH * 0.68;
    } else {
      // "Center Front" and any unrecognized value → upper-chest area
      center.y = bb.min.y + meshH * 0.68;
    }

    const faceNormal = placement === 'Center Back'
      ? new THREE.Vector3(0, 0, -1)
      : new THREE.Vector3(0, 0, 1);
    return { position: center, normal: faceNormal };
  }, [
    targetMesh,
    element.normal?.x,
    element.normal?.y,
    element.normal?.z,
    element.position.x,
    element.position.y,
    element.position.z,
    element.placement,
  ]);

  const sizeVec = useMemo(() => {
    const bb = targetMesh ? new THREE.Box3().setFromObject(targetMesh) : null;
    const meshSize = bb ? bb.getSize(new THREE.Vector3()) : null;
    const base =
      (meshSize ? Math.min(meshSize.x, meshSize.y) * 0.5 : 0.4) *
      (element.scale || 1);
    const aspect = element.aspectRatio || (element.type === 'text' ? 4 : 1);

    let w = base * aspect;
    let h = base;

    if (meshSize && maxDecalFraction !== undefined) {
      const maxW = Math.min(meshSize.x, meshSize.y) * maxDecalFraction;
      if (w > maxW) {
        const s = maxW / w;
        w = maxW;
        h *= s;
      }
    }

    // Projection depth — keep it SHALLOW (under half the mesh thickness)
    // so the projection box never reaches the back of the garment. This
    // is the geometric guarantee that decals don't bleed through. We used
    // to use meshSize.z * 1.2 which punched right through, then relied on
    // a tight facing filter (0.5) to clean up — but that filter also
    // dropped wrinkle triangles whose normals deviated past 60°, leaving
    // visible HOLES in the print where the fabric creased. Solution:
    // shallow depth + loose facing filter = clean front render, no holes
    // on wrinkles, no bleed-through.
    const depth = meshSize
      ? Math.max(meshSize.z * 0.55, 0.25)
      : Math.max(w * 0.8, 0.25);
    return new THREE.Vector3(w, h, depth);
  }, [element.scale, element.aspectRatio, element.type, targetMesh, maxDecalFraction]);

  // Build orientation Euler from the surface normal (canonical lookAt pattern)
  const orientationEuler = useMemo(() => {
    if (!pose) return new THREE.Euler();
    const helper = new THREE.Object3D();
    helper.position.copy(pose.position);
    helper.lookAt(pose.position.clone().add(pose.normal));
    helper.rotateZ(THREE.MathUtils.degToRad(element.rotation || 0));
    return helper.rotation.clone();
  }, [pose, element.rotation]);

  // DecalGeometry outputs vertices in WORLD space (it applies mesh.matrixWorld
  // internally). The decal meshes must therefore live at the scene root so no
  // additional parent transform is applied on top.
  //
  // We project onto EVERY mesh in the product (jersey/shirt GLBs are often
  // multiple sub-meshes — collar, body, sleeves). A single-mesh projection
  // leaves gaps where letters fall on different sub-meshes.
  const decalMeshesRef = useRef<THREE.Mesh[]>([]);
  useEffect(() => {
    if (!texture || !pose) return;
    const projectTargets = allMeshes.length > 0 ? allMeshes : (targetMesh ? [targetMesh] : []);
    if (projectTargets.length === 0) return;

    const decals: THREE.Mesh[] = [];
    const geometries: DecalGeometry[] = [];
    const materials: THREE.Material[] = [];

    for (const m of projectTargets) {
      m.updateMatrixWorld(true);
      let geometry: DecalGeometry;
      try {
        geometry = new DecalGeometry(m, pose.position, orientationEuler, sizeVec);
      } catch (e) {
        continue;
      }
      // Skip empty geometries (no triangles hit the projection box on this mesh)
      const posAttr = geometry.getAttribute('position');
      if (!posAttr || posAttr.count === 0) {
        geometry.dispose();
        continue;
      }

      // ─── Front/back duplication fix ─────────────────────────────────
      // The projection box deliberately extends through the full mesh
      // depth so curved areas (sleeves, neck) get captured cleanly. But
      // on flat double-sided meshes like a t-shirt body, that means the
      // back face also lands inside the projection box and renders a
      // mirrored copy of the design.
      //
      // Solution: walk every triangle in the freshly-generated decal
      // geometry, compute its face normal, and keep only triangles whose
      // normal aligns with the user's chosen surface normal (front-
      // facing relative to where the decal was placed). Anything pointing
      // the opposite direction is the unwanted "back-side" geometry.
      // Loose facing filter (~78° cone) keeps wrinkle-tilted triangles
      // so the decal renders continuously across creases (no holes). The
      // tight depth above (meshSize.z * 0.55) is what prevents back-bleed
      // now — the box simply doesn't reach the back face, so we no longer
      // need an aggressive filter to clean it up.
      const filtered = filterDecalByFacing(geometry, pose.normal, 0.2);
      if (!filtered) {
        geometry.dispose();
        continue;
      }
      geometry = filtered as DecalGeometry;
      // MeshStandardMaterial so decals receive scene lighting (wrinkles cast
      // shadows on the fabric → on the decal too). The 0.15 emissive boost
      // keeps customer colors readable in shadowed areas without looking
      // like a glowing LED; toneMapped:false preserves vivid reds/whites
      // even when the rest of the scene gets tone-mapped. Inheriting the
      // source mesh's normalMap (at half scale) makes the decal "follow"
      // the fabric weave so it reads as printed-in rather than pasted-on.
      const sourceMat = m.material as THREE.MeshStandardMaterial;
      const sourceNormal = sourceMat?.normalMap ?? null;
      const sourceRoughness = typeof sourceMat?.roughness === 'number' ? sourceMat.roughness : 0.85;
      const material = new THREE.MeshStandardMaterial({
        map: texture,
        emissive: DECAL_EMISSIVE,
        emissiveMap: texture,
        emissiveIntensity: 0.15,
        roughness: Math.max(0.7, sourceRoughness),
        metalness: 0,
        normalMap: sourceNormal,
        normalScale: sourceNormal ? DECAL_NORMAL_SCALE_HALF : DECAL_NORMAL_SCALE_FULL,
        transparent: true,
        alphaTest: 0.05,
        depthTest: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -10,
        opacity: element.opacity ?? 1,
        toneMapped: false,
        // Pin front-face culling explicitly. MeshStandardMaterial defaults
        // to FrontSide, but some loaded GLB materials get flipped to
        // DoubleSide and the cloned material inherits that — which would
        // make the decal visible from inside the product (back of a tote,
        // inside of a fan). FrontSide guarantees back-face culling.
        side: THREE.FrontSide,
      });
      const decal = new THREE.Mesh(geometry, material);
      decal.renderOrder = selected ? 4 : 3;
      decal.userData.isDecal = true;
      scene.add(decal);
      decals.push(decal);
      geometries.push(geometry);
      materials.push(material);
    }
    decalMeshesRef.current = decals;

    return () => {
      for (const d of decals) scene.remove(d);
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      decalMeshesRef.current = [];
    };
  }, [scene, targetMesh, allMeshes, texture, pose, orientationEuler, sizeVec, element.opacity, selected]);

  if (!selected || !pose) return null;

  return (
    <PivotControls
      anchor={[0, 0, 0]}
      offset={[pose.position.x, pose.position.y, pose.position.z]}
      scale={0.6}
      fixed
      lineWidth={2}
      activeAxes={[true, true, true]}
      depthTest={false}
      onDrag={(matrix) => {
        const t = new THREE.Vector3();
        const q = new THREE.Quaternion();
        const s = new THREE.Vector3();
        matrix.decompose(t, q, s);
        const newPos = pose.position.clone().add(t);
        const newScale = (element.scale || 1) * Math.max(0.1, s.x);
        onTransform({
          position: { x: newPos.x, y: newPos.y, z: newPos.z },
          positionOrigin: { x: newPos.x, y: newPos.y, z: newPos.z },
          scale: newScale,
        });
      }}
    />
  );
}

// ─── mannequin body (try-on preview) ───────────────────────────────────────
// Procedural human-shape body built from primitives. Sits underneath the
// garment so users can see how the product fits across sizes. When a real
// human GLB is available, set ProductModelConfig.bodyModelPath and we'll load
// that instead — same outer behavior.
interface MannequinBodyProps {
  size: BodySize;
  gender: BodyGender;
  garmentCenter: THREE.Vector3;
  garmentSize: THREE.Vector3;
}

function MannequinBody({ size, gender, garmentCenter, garmentSize }: MannequinBodyProps) {
  const dims = BODY_SIZES[size];
  const skinColor = '#d9b8a1';
  const modelPath = BODY_MODELS[gender];

  // For the procedural fallback we need a width/height scale matched to garment
  // size. The GLB path computes its own scale internally based on its bbox.
  const proceduralHeight = 2.31;
  const proceduralBase = (garmentSize.y / proceduralHeight) * 1.8;

  return (
    <GLBMannequinWithFallback
      path={modelPath}
      garmentCenter={garmentCenter}
      garmentSize={garmentSize}
      widthMul={dims.widthScale}
      heightMul={dims.heightScale}
      fallback={
        <ProceduralBody
          dims={dims}
          skinColor={skinColor}
          widthScale={proceduralBase * dims.widthScale}
          heightScale={proceduralBase * dims.heightScale}
          worldPos={[garmentCenter.x, garmentCenter.y, garmentCenter.z]}
        />
      }
    />
  );
}

// Loads the GLB if it exists; renders the procedural fallback otherwise.
function GLBMannequinWithFallback({
  path, garmentCenter, garmentSize, widthMul, heightMul, fallback,
}: {
  path: string;
  garmentCenter: THREE.Vector3;
  garmentSize: THREE.Vector3;
  widthMul: number;
  heightMul: number;
  fallback: React.ReactNode;
}) {
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(path, { method: 'HEAD' })
      .then((r) => { if (!cancelled) setAvailable(r.ok); })
      .catch(() => { if (!cancelled) setAvailable(false); });
    return () => { cancelled = true; };
  }, [path]);

  if (available === null) return null;
  if (!available) return <>{fallback}</>;
  return (
    <Suspense fallback={null}>
      <GLBMannequin
        path={path}
        garmentCenter={garmentCenter}
        garmentSize={garmentSize}
        widthMul={widthMul}
        heightMul={heightMul}
      />
    </Suspense>
  );
}

// Original procedural body — kept as the fallback when no GLB is provided.
function ProceduralBody({
  dims, skinColor, widthScale, heightScale, worldPos,
}: {
  dims: typeof BODY_SIZES[BodySize];
  skinColor: string;
  widthScale: number;
  heightScale: number;
  worldPos: [number, number, number];
}) {

  // Body parts are positioned around a CENTERED torso (y=0 is torso center).
  const torsoCenterY = 0;
  const torsoTopY = dims.torsoHeight * 0.5;
  const torsoBottomY = -dims.torsoHeight * 0.5;
  const neckY = torsoTopY + 0.05;
  const headY = torsoTopY + 0.32;
  const armY = torsoTopY - 0.05;
  const armX = dims.shoulderWidth * 0.5 + 0.02;
  const legTopY = torsoBottomY;
  const legCenterY = legTopY - dims.legLength * 0.5;
  const legX = dims.torsoWidth * 0.42;

  return (
    <group scale={[widthScale, heightScale, widthScale]} position={worldPos}>
      {/* head */}
      <mesh position={[0, headY, 0]} castShadow>
        <sphereGeometry args={[0.14, 24, 24]} />
        <meshStandardMaterial color={skinColor} roughness={0.7} />
      </mesh>
      {/* neck */}
      <mesh position={[0, neckY, 0]} castShadow>
        <cylinderGeometry args={[0.06, 0.07, 0.10, 16]} />
        <meshStandardMaterial color={skinColor} roughness={0.7} />
      </mesh>
      {/* torso — wider at shoulders, tapering to waist */}
      <mesh position={[0, torsoCenterY, 0]} castShadow>
        <cylinderGeometry args={[dims.torsoWidth * 0.55, dims.torsoWidth * 0.45, dims.torsoHeight, 24]} />
        <meshStandardMaterial color={skinColor} roughness={0.7} />
      </mesh>
      {/* shoulders */}
      <mesh position={[0, torsoTopY - 0.04, 0]} castShadow>
        <cylinderGeometry args={[dims.shoulderWidth * 0.5, dims.torsoWidth * 0.55, 0.10, 24]} />
        <meshStandardMaterial color={skinColor} roughness={0.7} />
      </mesh>
      {/* arms */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * armX, armY, 0]}>
          <mesh position={[0, -dims.armLength * 0.5, 0]} castShadow>
            <cylinderGeometry args={[0.06, 0.05, dims.armLength, 16]} />
            <meshStandardMaterial color={skinColor} roughness={0.7} />
          </mesh>
          {/* hand */}
          <mesh position={[0, -dims.armLength - 0.05, 0]} castShadow>
            <sphereGeometry args={[0.055, 12, 12]} />
            <meshStandardMaterial color={skinColor} roughness={0.7} />
          </mesh>
        </group>
      ))}
      {/* legs */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * legX, legCenterY, 0]} castShadow>
          <cylinderGeometry args={[0.09, 0.07, dims.legLength, 16]} />
          <meshStandardMaterial color="#2a3a4a" roughness={0.8} />
        </mesh>
      ))}
    </group>
  );
}

interface GLBMannequinProps {
  path: string;
  // Garment to fit into — body is auto-scaled relative to garment size
  garmentSize: THREE.Vector3;
  garmentCenter: THREE.Vector3;
  widthMul: number;   // 0.85 (S) → 1.22 (L), multiplied on top of the auto-scale
  heightMul: number;  // 0.97 → 1.04
}

function GLBMannequin({ path, garmentSize, garmentCenter, widthMul, heightMul }: GLBMannequinProps) {
  const { scene } = useGLTF(path);
  const cloned = useMemo(() => scene.clone(true), [scene]);

  // Measure the GLB's natural bbox so we can scale it to fit the garment.
  const { naturalHeight, centerOffset } = useMemo(() => {
    const bb = new THREE.Box3().setFromObject(cloned);
    const size = bb.getSize(new THREE.Vector3());
    const center = bb.getCenter(new THREE.Vector3());
    return { naturalHeight: size.y || 1, centerOffset: center };
  }, [cloned]);

  // Scale so the garment occupies the upper-torso area of the body — body
  // height is ~2.8× garment height (matches real apparel proportions).
  const baseScale = (garmentSize.y * 2.8) / naturalHeight;
  const wScale = baseScale * widthMul;
  const hScale = baseScale * heightMul;

  // Align body bbox center with garment bbox center. Note: GLBs with internal
  // armature scene-graph transforms may render slightly higher/lower than
  // this formula suggests; in that case, tune `BODY_POSITION_TWEAK_Y` per
  // model (positive = body shifts up; negative = body shifts down).
  const BODY_POSITION_TWEAK_Y = 0;
  const posX = garmentCenter.x - centerOffset.x * wScale;
  const posY = garmentCenter.y - centerOffset.y * hScale + BODY_POSITION_TWEAK_Y;
  const posZ = garmentCenter.z - centerOffset.z * wScale;

  // Flip the body 180° around Y so it faces the camera (the GLB exports face
  // away from camera by default — without this we'd see the body's back).
  return (
    <group
      position={[posX, posY, posZ]}
      scale={[wScale, hScale, wScale]}
      rotation={[0, Math.PI, 0]}
    >
      <primitive object={cloned} />
    </group>
  );
}

/**
 * Tiny helper that keeps gl.toneMappingExposure in sync with the chosen
 * environment preset. Needs to live INSIDE the Canvas tree to access useThree.
 */
function ToneMappingUpdater({ exposure }: { exposure: number }) {
  const { gl } = useThree();
  useEffect(() => {
    gl.toneMappingExposure = exposure;
  }, [gl, exposure]);
  return null;
}

/**
 * Drives the perspective camera's `.zoom` from the UI zoom slider (50..150).
 * Uses PerspectiveCamera.zoom (a built-in factor that multiplies the view
 * matrix) instead of a CSS transform on the wrapper, so the product stays
 * mathematically centered in the Canvas regardless of sidebar widths or
 * container size changes. `updateProjectionMatrix` is required for the
 * zoom change to take effect.
 */
function CameraZoomUpdater({ zoom }: { zoom: number }) {
  const { camera } = useThree();
  useEffect(() => {
    const clamped = Math.max(50, Math.min(150, zoom)) / 100;
    (camera as THREE.PerspectiveCamera).zoom = clamped;
    camera.updateProjectionMatrix();
  }, [camera, zoom]);
  return null;
}

// ─── camera framer ──────────────────────────────────────────────────────────
function CameraSetup({ position }: { position: [number, number, number] }) {
  const { camera } = useThree();
  useEffect(() => {
    camera.position.set(position[0], position[1], position[2]);
    camera.lookAt(0, 0, 0);
  }, [camera, position[0], position[1], position[2]]);
  return null;
}

/**
 * Smooth camera controller — lerps the camera toward a target position
 * over multiple frames whenever the target changes. Used by the camera-
 * preset chips in the Studio toolbar (Front / 3/4 / Side / Back / Top / etc).
 *
 * Without this, snapping between angles is jarring. With it, transitions
 * feel like a product video.
 */
function SmoothCamera({
  target,
  baseDistance,
  enabled,
}: {
  target: [number, number, number] | null;
  baseDistance: number;
  enabled: boolean;
}) {
  const { camera, controls } = useThree() as any;
  const targetVec = useRef(new THREE.Vector3());
  const active = useRef(false);

  useEffect(() => {
    if (!target || !enabled) {
      active.current = false;
      return;
    }
    // Treat preset offsets as normalised direction vectors; scale by the
    // product's natural camera distance so close-up / top still frame OK.
    targetVec.current.set(
      target[0] * baseDistance,
      target[1] * baseDistance,
      target[2] * baseDistance
    );
    active.current = true;
  }, [target, baseDistance, enabled]);

  useFrame(() => {
    if (!active.current) return;
    camera.position.lerp(targetVec.current, 0.12);
    // OrbitControls overrides camera.lookAt on every update, so we must
    // update its TARGET and call .update() so it re-derives the look-at
    // direction from our new camera position.
    if (controls) {
      controls.target.set(0, 0, 0);
      controls.update();
    } else {
      camera.lookAt(0, 0, 0);
    }
    if (camera.position.distanceTo(targetVec.current) < 0.02) {
      active.current = false; // stop lerping when close enough
    }
  });
  return null;
}

// ─── main component ─────────────────────────────────────────────────────────
export interface ProductCustomizer3DProps {
  productType?: string;
  productName?: string;
  productColor?: string;
  /**
   * Fabric material preset code from the product's fabrics[] array
   * (e.g. 'cotton', 'drifit', 'linen'). When set, the model's MeshStandard
   * material is re-tuned (roughness/metalness) and a procedural weave
   * bump map is applied so the customer sees the texture they're paying for.
   * Falls through to the default finish when empty.
   */
  fabricMaterial?: string;
  view?: 'front' | 'back';
  placement?: string;
  onDesignChange?: (elements: DesignElement[]) => void;
  initialElements?: DesignElement[];
  activeElement?: string | null;
  onActiveElementChange?: (id: string | null) => void;
  onProductColorChange?: (color: string) => void;
  appearanceSettings?: ProductAppearanceSettings;
  onAppearanceChange?: (settings: ProductAppearanceSettings) => void;

  // ─── Pro Studio enhancements ────────────────────────────────────────────
  /** Lighting + HDR environment preset. Defaults to 'studio'. */
  environment?: EnvironmentPreset;
  /** Camera angle preset. Switching this smoothly animates the camera. */
  cameraPreset?: CameraPreset | null;
  /** Auto-rotate the model — cinematic showcase mode. */
  autoRotate?: boolean;
  /** Auto-rotate speed (in revolutions per minute, OrbitControls scale). */
  autoRotateSpeed?: number;
  /** Show the placement hint and enable click-to-place interactions. */
  placeOnClick?: boolean;
  /** Use realistic high-quality shadows (heavier — admin opt-in). */
  premiumShadows?: boolean;
  /**
   * Visual zoom percentage (50–150). Drives the Three camera.zoom so the
   * product frames tighter/looser without ever shifting off-center. We used
   * to do this with a CSS `transform: scale()` on the canvas wrapper, but
   * `transform-origin: center` resolves to stale pixel coordinates when the
   * box resizes (e.g. Layers panel opens) — the scaled canvas then drifted
   * off-center. Routing zoom through the camera keeps the shirt pinned.
   */
  zoom?: number;
}

function flatPositionFromWorld(point: { x: number; y: number; z: number }, meshes: THREE.Mesh[]) {
  const bounds = new THREE.Box3();
  meshes.forEach((mesh) => {
    mesh.updateMatrixWorld(true);
    bounds.union(new THREE.Box3().setFromObject(mesh));
  });
  const size = bounds.getSize(new THREE.Vector3());
  if (!Number.isFinite(size.x) || !Number.isFinite(size.y) || size.x < 1e-5 || size.y < 1e-5) return { x: 50, y: 50 };
  // Keep 3D positions consistent with the central 40% print-safe zone used
  // by the flat editor. Values outside it clamp to the edge of the safe zone.
  return {
    x: THREE.MathUtils.clamp((((point.x - bounds.min.x) / size.x) - 0.3) / 0.4 * 100, 0, 100),
    y: THREE.MathUtils.clamp((((bounds.max.y - point.y) / size.y) - 0.3) / 0.4 * 100, 0, 100),
  };
}

/** Accepts a layer dragged from the Layers panel and raycasts its drop point
 * onto the product mesh, so placing artwork does not require a separate click. */
function CanvasDesignDropTarget({
  meshes,
  elements,
  view,
  onDesignChange,
  onActiveElementChange,
}: {
  meshes: THREE.Mesh[];
  elements: DesignElement[];
  view: 'front' | 'back';
  onDesignChange?: (elements: DesignElement[]) => void;
  onActiveElementChange?: (id: string | null) => void;
}) {
  const { gl, camera } = useThree();
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const pointer = useMemo(() => new THREE.Vector2(), []);
  const processedFlatRevisions = useRef(new Map<string, number>());

  useEffect(() => {
    const canvas = gl.domElement;
    const isLayerDrag = (event: DragEvent) =>
      Array.from(event.dataTransfer?.types || []).includes('application/x-customate-layer');
    const handleDragOver = (event: DragEvent) => {
      if (!isLayerDrag(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      canvas.style.cursor = 'copy';
    };
    const handleDragLeave = (event: DragEvent) => {
      if (event.relatedTarget && canvas.contains(event.relatedTarget as Node)) return;
      canvas.style.cursor = '';
    };
    const handleDrop = (event: DragEvent) => {
      if (!isLayerDrag(event)) return;
      event.preventDefault();
      canvas.style.cursor = '';
      const id = event.dataTransfer?.getData('application/x-customate-layer');
      const element = elements.find((item) => item.id === id);
      if (!element || element.locked || meshes.length === 0) return;

      const bounds = canvas.getBoundingClientRect();
      pointer.set(
        ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
        -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(meshes, true).find((item) => item.face);
      if (!hit?.face) return;

      const normal = hit.face.normal.clone().applyMatrix3(
        new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld),
      ).normalize();
      const anchor = hit.point.clone().addScaledVector(normal, 0.001);
      const flatPosition = flatPositionFromWorld(anchor, meshes);
      onDesignChange?.(elements.map((item) => item.id === id ? {
        ...item,
        position: { x: anchor.x, y: anchor.y, z: anchor.z },
        positionOrigin: { x: anchor.x, y: anchor.y, z: anchor.z },
        flatPosition,
        surface: view,
        normal: { x: normal.x, y: normal.y, z: normal.z },
        meshName: hit.object.name,
      } : item));
      onActiveElementChange?.(id);
    };

    canvas.addEventListener('dragover', handleDragOver);
    canvas.addEventListener('dragleave', handleDragLeave);
    canvas.addEventListener('drop', handleDrop);
    return () => {
      canvas.style.cursor = '';
      canvas.removeEventListener('dragover', handleDragOver);
      canvas.removeEventListener('dragleave', handleDragLeave);
      canvas.removeEventListener('drop', handleDrop);
    };
  }, [gl, camera, raycaster, pointer, meshes, elements, view, onDesignChange, onActiveElementChange]);

  // A 2D drag is stored as normalized print-area coordinates. When the 3D
  // canvas is mounted again, map that point into the visible product bounds
  // and raycast it onto the real mesh so both views share the same placement.
  useEffect(() => {
    if (!onDesignChange || meshes.length === 0) return;
    const bounds = new THREE.Box3();
    meshes.forEach((mesh) => {
      mesh.updateMatrixWorld(true);
      bounds.union(new THREE.Box3().setFromObject(mesh));
    });
    if (bounds.isEmpty()) return;
    const projected = [
      new THREE.Vector3(bounds.min.x, bounds.min.y, bounds.min.z), new THREE.Vector3(bounds.min.x, bounds.min.y, bounds.max.z),
      new THREE.Vector3(bounds.min.x, bounds.max.y, bounds.min.z), new THREE.Vector3(bounds.min.x, bounds.max.y, bounds.max.z),
      new THREE.Vector3(bounds.max.x, bounds.min.y, bounds.min.z), new THREE.Vector3(bounds.max.x, bounds.min.y, bounds.max.z),
      new THREE.Vector3(bounds.max.x, bounds.max.y, bounds.min.z), new THREE.Vector3(bounds.max.x, bounds.max.y, bounds.max.z),
    ].map((corner) => corner.project(camera));
    const minX = Math.min(...projected.map((point) => point.x));
    const maxX = Math.max(...projected.map((point) => point.x));
    const minY = Math.min(...projected.map((point) => point.y));
    const maxY = Math.max(...projected.map((point) => point.y));
    const moved = new Map<string, { position: { x: number; y: number; z: number }; normal: { x: number; y: number; z: number }; meshName?: string }>();

    for (const element of elements) {
      if (!element.flatPosition || !element.flatPositionRevision || processedFlatRevisions.current.get(element.id) === element.flatPositionRevision) continue;
      const x = element.flatPosition.x / 100;
      const y = element.flatPosition.y / 100;
      pointer.set(minX + (0.3 + x * 0.4) * (maxX - minX), maxY - (0.3 + y * 0.4) * (maxY - minY));
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(meshes, true).find((item) => item.face);
      if (!hit?.face) continue;
      const normal = hit.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld)).normalize();
      const anchor = hit.point.clone().addScaledVector(normal, 0.001);
      moved.set(element.id, {
        position: { x: anchor.x, y: anchor.y, z: anchor.z },
        normal: { x: normal.x, y: normal.y, z: normal.z },
        meshName: hit.object.name,
      });
      processedFlatRevisions.current.set(element.id, element.flatPositionRevision);
    }

    if (moved.size) {
      onDesignChange(elements.map((element) => {
        const placement = moved.get(element.id);
        return placement ? { ...element, ...placement, positionOrigin: placement.position } : element;
      }));
    }
  }, [camera, elements, meshes, onDesignChange, pointer, raycaster]);

  return null;
}

export function ProductCustomizer3D({
  productType,
  productColor: productColorProp,
  fabricMaterial,
  view = 'front',
  onDesignChange,
  initialElements,
  activeElement,
  onActiveElementChange,
  onProductColorChange,
  appearanceSettings: appearanceSettingsProp,
  onAppearanceChange,
  environment = 'studio',
  cameraPreset = null,
  autoRotate = false,
  autoRotateSpeed = 1.5,
  placeOnClick = false,
  premiumShadows = false,
  zoom = 100,
}: ProductCustomizer3DProps) {
  const envMeta = ENVIRONMENT_META[environment] || ENVIRONMENT_META.studio;
  // Smooth camera target — derived from preset + product's natural distance.
  const baseCameraDistance = useMemo(() => {
    const type = resolveProductType(productType);
    const c = PRODUCT_MODELS[type].camera;
    return Math.sqrt(c[0] * c[0] + c[1] * c[1] + c[2] * c[2]);
  }, [productType]);
  const cameraTarget = cameraPreset ? CAMERA_META[cameraPreset].offset : null;
  // Local override for product color, used when no callback is provided so
  // users can still recolor the product even without parent wiring.
  const [localColor, setLocalColor] = useState<string | undefined>(undefined);
  const productColor = localColor ?? productColorProp;
  useEffect(() => {
    // A loaded saved design may replace the parent color while this scene is
    // still mounted; clear the local picker override so the new color wins.
    setLocalColor(undefined);
  }, [productColorProp]);
  const handleProductColorChange = useCallback((c: string) => {
    setLocalColor(c);
    onProductColorChange?.(c);
  }, [onProductColorChange]);
  const type = useMemo(() => resolveProductType(productType), [productType]);
  const config = PRODUCT_MODELS[type];

  const [meshes, setMeshes] = useState<THREE.Mesh[]>([]);
  // Appearance state
  const [finish, setFinish] = useState<MaterialFinish>(appearanceSettingsProp?.finish ?? DEFAULT_PRODUCT_APPEARANCE.finish);
  const [pattern, setPattern] = useState<PatternKind>(appearanceSettingsProp?.pattern ?? DEFAULT_PRODUCT_APPEARANCE.pattern);
  const [patternAccent, setPatternAccent] = useState<string>(appearanceSettingsProp?.patternAccent ?? DEFAULT_PRODUCT_APPEARANCE.patternAccent);
  // Per-sub-mesh color overrides (set via click-to-paint). Empty by default;
  // when empty, every sub-mesh uses the base productColor.
  const [meshColors, setMeshColors] = useState<Record<string, string>>(appearanceSettingsProp?.meshColors ?? {});
  // Which sub-mesh is currently selected for paint mode (null = not painting).
  // When non-null, clicks on the model recolor THIS mesh rather than placing decals.
  const [paintTargetName, setPaintTargetName] = useState<string | null>(null);
  const [paintColor, setPaintColor] = useState<string>('#ef4444');
  // Whether the appearance panel is expanded
  const [appearanceOpen, setAppearanceOpen] = useState(false);

  const updateAppearance = useCallback((patch: Partial<ProductAppearanceSettings>) => {
    const next: ProductAppearanceSettings = {
      finish,
      pattern,
      patternAccent,
      meshColors,
      // Keep legacy fields stable for previously saved designs. The body
      // mannequin preview has been replaced by the explicit AI lifestyle mockup.
      tryOn: false,
      bodySize: 'medium',
      bodyGender: 'male',
      ...patch,
    };
    setFinish(next.finish);
    setPattern(next.pattern);
    setPatternAccent(next.patternAccent);
    setMeshColors(next.meshColors);
    onAppearanceChange?.(next);
  }, [finish, pattern, patternAccent, meshColors, onAppearanceChange]);

  // Parent owns appearance state so undo/redo and explicit saved designs
  // restore the same fabric, pattern, finish, and per-part paint settings.
  useEffect(() => {
    if (!appearanceSettingsProp) return;
    setFinish(appearanceSettingsProp.finish ?? DEFAULT_PRODUCT_APPEARANCE.finish);
    setPattern(appearanceSettingsProp.pattern ?? DEFAULT_PRODUCT_APPEARANCE.pattern);
    setPatternAccent(appearanceSettingsProp.patternAccent ?? DEFAULT_PRODUCT_APPEARANCE.patternAccent);
    setMeshColors(appearanceSettingsProp.meshColors ?? {});
  }, [appearanceSettingsProp]);
  // Fully controlled: parent owns the elements array. We don't keep a local
  // copy — that previously caused an infinite update loop because onDesignChange
  // would round-trip back to us as a new initialElements reference.
  const elements = initialElements ?? EMPTY_ELEMENTS;
  const elementsRef = useRef<DesignElement[]>(elements);
  elementsRef.current = elements;

  const updateElements = useCallback(
    (next: DesignElement[] | ((prev: DesignElement[]) => DesignElement[])) => {
      const resolved =
        typeof next === 'function'
          ? (next as (prev: DesignElement[]) => DesignElement[])(elementsRef.current)
          : next;
      onDesignChange?.(resolved);
    },
    [onDesignChange],
  );

  // Click on product surface: dispatches based on mode.
  //   Paint mode (paintTargetName !== null): apply paintColor to the clicked sub-mesh
  //   Decal mode (activeElement !== null): re-anchor the active decal to the click
  const handleSurfaceClick = useCallback(
    (e: ThreeEvent<MouseEvent>) => {
      const hit = e.intersections[0];
      if (!hit) return;
      const clickedMeshName = (hit.object as THREE.Mesh).name;

      // Paint mode wins over decal mode when both are active.
      if (paintTargetName !== null) {
        e.stopPropagation();
        // First click: lock onto this mesh as the paint target & color it.
        // Subsequent clicks: paint each clicked mesh with the current paint color.
        updateAppearance({ meshColors: { ...meshColors, [clickedMeshName]: paintColor } });
        setPaintTargetName(clickedMeshName);
        return;
      }

      if (!activeElement || !hit.face) return;
      e.stopPropagation();

      // Convert face normal to world space
      const normalMatrix = new THREE.Matrix3().getNormalMatrix(
        hit.object.matrixWorld,
      );
      const worldNormal = hit.face.normal
        .clone()
        .applyMatrix3(normalMatrix)
        .normalize();

      // Nudge slightly out of surface to prevent z-fighting at decal edges
      const anchor = hit.point.clone().addScaledVector(worldNormal, 0.001);
      const flatPosition = flatPositionFromWorld(anchor, meshes);

      updateElements((prev) =>
        prev.map((el) =>
          el.id === activeElement
            ? {
                ...el,
                position: { x: anchor.x, y: anchor.y, z: anchor.z },
                positionOrigin: { x: anchor.x, y: anchor.y, z: anchor.z },
                flatPosition,
                surface: view,
                normal: {
                  x: worldNormal.x,
                  y: worldNormal.y,
                  z: worldNormal.z,
                },
                meshName: clickedMeshName,
              }
            : el,
        ),
      );
    },
    [activeElement, paintTargetName, paintColor, meshColors, meshes, updateAppearance, updateElements, view],
  );

  // For each element, resolve which mesh it should project onto.
  // Default: the largest mesh (= the main body) if none recorded.
  const mainMesh = useMemo(() => {
    if (!meshes.length) return null;
    let best = meshes[0];
    let bestArea = -Infinity;
    for (const m of meshes) {
      m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox!;
      const size = new THREE.Vector3();
      bb.getSize(size);
      const area = size.x * size.y + size.y * size.z + size.x * size.z;
      if (area > bestArea) {
        bestArea = area;
        best = m;
      }
    }
    return best;
  }, [meshes]);

  const meshFor = useCallback(
    (el: DesignElement): THREE.Mesh | null => {
      if (el.meshName) {
        return meshes.find((m) => m.name === el.meshName) || mainMesh;
      }
      return mainMesh;
    },
    [meshes, mainMesh],
  );


  // r3f's internal ResizeObserver occasionally misses the initial layout pass
  // and leaves the canvas stuck at the 300×150 HTML default. Forward our
  // wrapper's resize events to window.resize, which r3f does pick up.
  const wrapperRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!wrapperRef.current) return;
    const ro = new ResizeObserver(() => {
      window.dispatchEvent(new Event('resize'));
    });
    ro.observe(wrapperRef.current);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={wrapperRef} className="w-full h-full relative" style={{ minHeight: 400 }}>
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: config.camera, fov: 35, near: 0.1, far: 100 }}
        onPointerMissed={() => onActiveElementChange?.(null)}
        // preserveDrawingBuffer is required for canvas.toDataURL() to return
        // actual pixels — without it, WebGL clears the backbuffer between
        // frames and snapshots come back transparent. Used by AI design
        // critique to send a screenshot to Gemini Vision.
        gl={{
          preserveDrawingBuffer: true,
          antialias: true,
          // ACES Filmic tone mapping = the modern industry standard for
          // realistic, film-like color rendering. Without this, lights blow
          // out white and shadows look muddy. With it, the whole scene gets
          // a noticeably more "photo-quality" look.
          toneMapping: THREE.ACESFilmicToneMapping,
          outputColorSpace: THREE.SRGBColorSpace,
        }}
        // Exposure tuned per environment preset (golden hour brighter, etc)
        onCreated={({ gl }) => {
          gl.toneMappingExposure = envMeta.toneMappingExposure;
        }}
        style={{ width: '100%', height: '100%' }}
      >
        {!cameraPreset && (
          <CameraSetup position={config.camera} />
        )}


        {/* Smooth animated camera for preset angles */}
        <SmoothCamera
          target={cameraTarget}
          baseDistance={baseCameraDistance}
          enabled={!!cameraPreset}
        />

        {/* Live tone-mapping-exposure update on environment change */}
        <ToneMappingUpdater exposure={envMeta.toneMappingExposure} />

        {/* Drive camera zoom from the toolbar slider. */}
        <CameraZoomUpdater zoom={zoom} />

        {/* Lighting — tuned per environment preset for cinematic feel */}
        <ambientLight intensity={envMeta.ambient} />
        <directionalLight
          position={[3, 5, 4]}
          intensity={envMeta.keyIntensity}
          color={envMeta.keyColor}
          castShadow
          shadow-mapSize-width={premiumShadows ? 2048 : 1024}
          shadow-mapSize-height={premiumShadows ? 2048 : 1024}
          shadow-bias={-0.0001}
        />
        <directionalLight position={[-3, 2, -4]} intensity={envMeta.fillIntensity} />
        {envMeta.rim && (
          <directionalLight
            position={[0, 3, -6]}
            intensity={envMeta.rim.intensity}
            color={envMeta.rim.color}
          />
        )}

        <Suspense
          fallback={
            <Html center>
              <div className="px-3 py-1.5 rounded-full bg-white/90 text-xs font-semibold text-slate-600 shadow">
                Loading model…
              </div>
            </Html>
          }
        >
          <group
            position={[
              config.position[0],
              config.position[1],
              config.position[2],
            ]}
            rotation={[
              config.rotation[0],
              config.rotation[1] + (view === 'back' ? Math.PI : 0),
              config.rotation[2],
            ]}
            scale={config.scale}
          >
            <ProductMesh
              url={config.path}
              baseColor={productColor}
              meshColors={meshColors}
              finish={finish}
              pattern={pattern}
              patternAccent={patternAccent}
              fabric={fabricMaterial}
              paintTargetName={paintTargetName}
              onMeshesReady={setMeshes}
              onSurfaceClick={handleSurfaceClick}
            />
          </group>

          {/*
           * Decals MUST render at the scene root (outside the product <group>):
           * DecalGeometry generates vertices in WORLD space using the target
           * mesh's matrixWorld. If we placed the decal inside the group, the
           * group's transform would be re-applied and the decal would float
           * off the surface (e.g. "under the shirt").
           */}
          {/* Filter out hidden layers — the Layers panel toggles this flag
              when the eye icon is clicked. Locked layers still render but
              ignore selection / drag events. */}
          {elements.filter((el) => !el.hidden).map((el) => (
            <ProjectedDecal
              key={el.id}
              element={el}
              targetMesh={meshFor(el)}
              allMeshes={meshes}
              selected={el.id === activeElement}
              onSelect={() => !el.locked && onActiveElementChange?.(el.id)}
              maxDecalFraction={config.maxDecalFraction}
              onTransform={(patch) =>
                updateElements((prev) =>
                  prev.map((x) =>
                    x.id === el.id ? {
                      ...x,
                      ...patch,
                      flatPosition: patch.position ? flatPositionFromWorld(patch.position, meshes) : x.flatPosition,
                      surface: patch.position ? view : x.surface,
                    } : x,
                  ),
                )
              }
            />
          ))}

          {/* Realistic contact shadows — much better than the flat plane.
              Fades from product outline outward, depth-blurred. The premium
              path uses AccumulativeShadows for product-photography quality. */}
          {premiumShadows ? (
            <AccumulativeShadows
              position={[0, -1.299, 0]}
              frames={60}
              alphaTest={0.85}
              scale={10}
              opacity={0.5}
            >
              <RandomizedLight amount={8} radius={4} intensity={0.7} ambient={0.25} position={[5, 5, -10]} />
            </AccumulativeShadows>
          ) : (
            <ContactShadows
              position={[0, -1.299, 0]}
              opacity={0.45}
              scale={12}
              blur={2.5}
              far={3}
              resolution={512}
              color={environment === 'night' ? '#1e293b' : '#0f172a'}
            />
          )}
        </Suspense>

        <OrbitControls
          makeDefault
          enableDamping
          dampingFactor={0.08}
          enablePan={false}
          // Pin the orbit target at world origin so the product stays
          // dead-center in frame no matter how the sidebar width changes.
          // Without this, resizes shift the perceived center of the viewport
          // and the product appears drifted to one side.
          target={[0, 0, 0]}
          minDistance={1.5}
          maxDistance={12}
          minPolarAngle={Math.PI / 6}
          maxPolarAngle={Math.PI - Math.PI / 6}
          autoRotate={autoRotate}
          autoRotateSpeed={autoRotateSpeed}
        />
        <CanvasDesignDropTarget
          meshes={meshes}
          elements={elements}
          view={view}
          onDesignChange={onDesignChange}
          onActiveElementChange={onActiveElementChange}
        />
      </Canvas>

      {/* Placement hint */}
      {activeElement && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-slate-900/80 backdrop-blur text-[11px] font-semibold text-white shadow-lg pointer-events-none">
          {placeOnClick ? 'Click the product to place · drag the handles to fine-tune' : 'Drag the product to rotate · turn on Place mode to place a layer'}
        </div>
      )}

      {/* Customize/Appearance panel was removed — its Product Color / Size /
          Fabric controls live in the studio PRODUCT sidebar tab, and
          Material Finish + Pattern were moved there too so the Customize
          button no longer duplicated what the sidebar already offered.
          The appearance state is still driven through `updateAppearance`,
          but the UI is sidebar-only now. */}
      <div className="absolute top-4 right-4 z-10 flex flex-col items-end gap-2" style={{ display: 'none' }}>
        <button
          onClick={() => setAppearanceOpen((v) => !v)}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold shadow-md transition-all ${
            appearanceOpen
              ? 'bg-gradient-to-br from-blue-500 to-blue-700 text-white hover:from-blue-600 hover:to-blue-800 scale-105'
              : 'bg-white text-slate-700 hover:bg-slate-50 hover:scale-105'
          }`}
        >
          <span className="text-base leading-none">🎨</span>
          <span>Customize</span>
        </button>

        {appearanceOpen && (
          <div className="w-72 max-h-[calc(100vh-8rem)] overflow-y-auto bg-white shadow-2xl rounded-2xl text-xs">
            {/* Header */}
            <div className="px-4 py-3 border-b border-slate-100 sticky top-0 bg-white rounded-t-2xl">
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold text-slate-800">Customize Appearance</div>
                <button
                  onClick={() => setAppearanceOpen(false)}
                  className="text-slate-400 hover:text-slate-700 text-lg leading-none"
                  aria-label="Close panel"
                >
                  ×
                </button>
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                Choose colors, materials, and patterns
              </div>
            </div>

            <div className="px-4 py-3 space-y-4">
              {/* Material finish */}
              <section>
                <div className="flex items-center gap-1.5 mb-2">
                  <span className="text-[13px]">✨</span>
                  <div className="font-bold text-slate-800 text-[11px] uppercase tracking-wide">
                    Material Finish
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(Object.keys(MATERIAL_FINISHES) as MaterialFinish[]).map((k) => (
                    <button
                      key={k}
                      onClick={() => updateAppearance({ finish: k })}
                      className={`flex flex-col items-center gap-1 px-1 py-1.5 rounded-lg font-semibold text-[10px] transition-all ${
                        finish === k
                          ? 'bg-blue-600 text-white shadow-md scale-105'
                          : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {/* tiny visual swatch showing the finish character */}
                      <span
                        className={`w-5 h-5 rounded-full ${
                          k === 'matte' ? 'bg-slate-300' :
                          k === 'satin' ? 'bg-gradient-to-br from-slate-200 to-slate-400' :
                          k === 'glossy' ? 'bg-gradient-to-br from-white to-slate-400 shadow-inner' :
                          'bg-[repeating-conic-gradient(from_0deg,_#cbd5e1_0deg_10deg,_#94a3b8_10deg_20deg)]'
                        }`}
                      />
                      <span>{MATERIAL_FINISHES[k].label}</span>
                    </button>
                  ))}
                </div>
              </section>

              {/* Color */}
              <section>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px]">🎨</span>
                    <div className="font-bold text-slate-800 text-[11px] uppercase tracking-wide">
                      {paintTargetName ? 'Paint Part' : 'Product Color'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <div
                      className="w-4 h-4 rounded border border-slate-300"
                      style={{ backgroundColor: paintTargetName ? paintColor : (productColor || '#ffffff') }}
                    />
                    <span className="font-mono text-[9px] text-slate-500 uppercase">
                      {paintTargetName ? paintColor : (productColor || '#ffffff')}
                    </span>
                  </div>
                </div>
                {paintTargetName && (
                  <div className="text-[10px] text-blue-600 mb-1.5 font-semibold">
                    → Painting: {paintTargetName || 'click a part on the model'}
                  </div>
                )}
                <div className="grid grid-cols-6 gap-1.5 mb-2">
                  {COLOR_PALETTE.map((c) => {
                    const currentColor = paintTargetName
                      ? paintColor
                      : (productColor || '#ffffff');
                    return (
                      <button
                        key={c.hex}
                        onClick={() => {
                          if (paintTargetName) {
                            setPaintColor(c.hex);
                            updateAppearance({ meshColors: { ...meshColors, [paintTargetName]: c.hex } });
                          } else {
                            handleProductColorChange(c.hex);
                          }
                        }}
                        className={`w-8 h-8 rounded-lg transition-transform ${
                          currentColor.toLowerCase() === c.hex.toLowerCase()
                            ? 'ring-2 ring-blue-600 ring-offset-2 scale-110'
                            : 'ring-1 ring-slate-200 hover:scale-110 hover:ring-slate-400'
                        }`}
                        style={{ backgroundColor: c.hex }}
                        title={c.name}
                      />
                    );
                  })}
                </div>
                <label className="flex items-center gap-2 text-[10px] text-slate-600 cursor-pointer">
                  <input
                    type="color"
                    value={paintTargetName ? paintColor : (productColor || '#ffffff')}
                    onChange={(e) => {
                      if (paintTargetName) {
                        setPaintColor(e.target.value);
                        updateAppearance({ meshColors: { ...meshColors, [paintTargetName]: e.target.value } });
                      } else {
                        handleProductColorChange(e.target.value);
                      }
                    }}
                    className="w-7 h-7 rounded cursor-pointer border border-slate-200"
                  />
                  <span>Custom color</span>
                </label>
              </section>

              {/* Click-to-paint mode */}
              <section>
                <div className="flex items-center gap-1.5 mb-2">
                  <span className="text-[13px]">🖌️</span>
                  <div className="font-bold text-slate-800 text-[11px] uppercase tracking-wide">
                    Paint Mode
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => {
                      if (paintTargetName !== null) {
                        setPaintTargetName(null);
                      } else {
                        setPaintTargetName('');
                      }
                    }}
                    className={`flex-1 px-2 py-2 rounded-lg font-semibold text-[11px] transition-all ${
                      paintTargetName !== null
                        ? 'bg-blue-600 text-white shadow-md'
                        : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {paintTargetName !== null ? '● Painting on' : 'Paint individual parts'}
                  </button>
                  <button
                    onClick={() => {
                      updateAppearance({ meshColors: {} });
                      setPaintTargetName(null);
                    }}
                    className="px-2.5 py-2 rounded-lg font-semibold text-[11px] bg-slate-50 text-slate-700 hover:bg-slate-100"
                    title="Clear all per-part paint"
                  >
                    Clear
                  </button>
                </div>
                {paintTargetName !== null && (
                  <div className="mt-1.5 px-2 py-1.5 rounded-md bg-blue-50 text-[10px] text-blue-700 leading-snug">
                    {paintTargetName === ''
                      ? '1. Click any part of the 3D model →  2. pick a color above'
                      : `Selected: ${paintTargetName}. Pick a color above or click another part.`}
                  </div>
                )}
              </section>

              {/* Pattern overlay */}
              <section>
                <div className="flex items-center gap-1.5 mb-2">
                  <span className="text-[13px]">🪡</span>
                  <div className="font-bold text-slate-800 text-[11px] uppercase tracking-wide">
                    Pattern
                  </div>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {(Object.keys(PATTERN_LABELS) as PatternKind[]).map((k) => (
                    <button
                      key={k}
                      onClick={() => updateAppearance({ pattern: k })}
                      className="flex flex-col items-center gap-0.5"
                      title={PATTERN_LABELS[k]}
                    >
                      <PatternThumbnail
                        kind={k}
                        base={(productColor || '#ffffff')}
                        accent={patternAccent || '#000000'}
                        selected={pattern === k}
                      />
                      <span
                        className={`text-[9px] font-semibold ${
                          pattern === k ? 'text-blue-600' : 'text-slate-500'
                        }`}
                      >
                        {k === 'none' ? 'Solid' : k === 'stripes-h' ? 'Stripe' : k === 'stripes-v' ? 'Vert' : k.charAt(0).toUpperCase() + k.slice(1)}
                      </span>
                    </button>
                  ))}
                </div>
                {pattern !== 'none' && (
                  <div className="mt-2.5 pt-2.5 border-t border-slate-100">
                    <div className="text-[10px] text-slate-600 mb-1.5 font-semibold">Accent color</div>
                    <div className="flex gap-1.5 flex-wrap items-center">
                      {COLOR_PALETTE.slice(0, 6).map((c) => (
                        <button
                          key={c.hex}
                          onClick={() => updateAppearance({ patternAccent: c.hex })}
                          className={`w-6 h-6 rounded-md transition-transform ${
                            patternAccent.toLowerCase() === c.hex.toLowerCase()
                              ? 'ring-2 ring-blue-600 ring-offset-1 scale-110'
                              : 'ring-1 ring-slate-200 hover:scale-110'
                          }`}
                          style={{ backgroundColor: c.hex }}
                          title={c.name}
                        />
                      ))}
                      <input
                        type="color"
                        value={patternAccent}
                        onChange={(e) => updateAppearance({ patternAccent: e.target.value })}
                        className="w-6 h-6 rounded cursor-pointer border border-slate-200"
                        title="Custom accent"
                      />
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}
      </div>


      {/* Animation keyframes */}
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(-4px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}

// Preload all GLBs once so first-render of the studio is fast
Object.values(PRODUCT_MODELS).forEach((m) => {
  if (m.path) useGLTF.preload(m.path);
});

export default ProductCustomizer3D;
