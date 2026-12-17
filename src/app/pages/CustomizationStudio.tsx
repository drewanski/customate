import React, { useEffect, useState, useRef, useCallback } from 'react';
import * as THREE from 'three';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Select } from '../components/Select';
import { Textarea } from '../components/Textarea';
import { StudioBadge, StudioButton as Button, StudioCard, StudioTab, StudioTooltip } from '../components/studio/StudioPrimitives';
import { apiRequest } from '../api';
import { useCart } from '../hooks/useCart';
import { useAuth } from '../hooks/useAuth';
import { RotateCw, ZoomIn, Upload, Save, ChevronLeft, ChevronRight, Type, Image as ImageIcon, Settings2, Trash2, Maximize2, Box, Wand2, Sparkles, Eraser, Crop as CropIcon, Layers } from 'lucide-react';
import { ImageRefineModal } from '../components/customizer/ImageRefineModal';
import { ShapesPanel } from '../components/customizer/ShapesPanel';
import { TemplatesPanel } from '../components/customizer/TemplatesPanel';
import { useRecentColors } from '../hooks/useRecentColors';
import { autoStickerize } from '../utils/autoStickerize';
import { nudgeDesignElementOnSurface } from '../utils/designTransform';
import { AIDesignAssistant } from '../components/AIDesignAssistant';
import { AIDesignCritique } from '../components/AIDesignCritique';
import {
  ProductCustomizer3D,
  EnvironmentPreset,
  CameraPreset,
  ProductAppearanceSettings,
  DEFAULT_PRODUCT_APPEARANCE,
  MATERIAL_FINISHES,
  MaterialFinish,
  PATTERN_LABELS,
  PatternKind,
  PatternThumbnail,
} from '../components/ProductCustomizer3D';
import { FlatProductPreview } from '../components/FlatProductPreview';
import { ProStudioToolbar } from '../components/studio/ProStudioToolbar';
import { LayersPanel } from '../components/studio/LayersPanel';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { WebGLCheck } from '../components/WebGLCheck';
import { NotFound } from './NotFound';
import { ToastContainer, ToastType } from '../components/Toast';
import { FileUpload } from '../components/FileUpload';
import { formatPeso } from '../utils/format';
import { DesignElement } from '../types/design';
import { AIMockupModal } from '../components/AIMockupModal';
import {
  analyzeDesign,
  probeImageDimensions,
  hasBlockingIssues,
  getPrintSpec,
  type Issue,
} from '../utils/printQuality';
import { estimateUnitPrice, getDesignLayerPricing, resolveProductCategory } from '../utils/pricing';
import { DesignQualityPanel } from '../components/DesignQualityPanel';
import { SizeGuideModal } from '../components/SizeGuideModal';

function getStudioPrintType(product: any) {
  const key = [product?.type, product?.category, product?.sku, product?.productKey, product?.name].filter(Boolean).join(' ').toLowerCase();
  if (key.includes('shirt')) return 'shirt';
  if (key.includes('jersey')) return 'jersey';
  if (key.includes('mug') || key.includes('cup')) return 'mug';
  if (key.includes('tumbler') || key.includes('bottle')) return 'tumbler';
  if (key.includes('mouse') || key.includes('pad')) return 'mousepad';
  if (key.includes('fan')) return 'fan';
  if (key.includes('tote') || key.includes('bag') || key.includes('purse')) return 'tote';
  return 'default';
}

const FALLBACK_PRODUCTS = [
  { id: 'TS001', sku: 'TS001', name: 'Custom Cotton T-Shirt', category: 'Apparel', price: 350, image: '/products/sports-jersey.webp' },
  { id: 'JR001', sku: 'JR001', name: 'Sports Performance Jersey', category: 'Apparel', price: 550, image: '/products/sports-jersey.webp' },
  { id: 'MG001', sku: 'MG001', name: 'Ceramic Coffee Mug', category: 'Drinkware', price: 150, image: '/products/tumbler.webp' },
  { id: 'TB001', sku: 'TB001', name: 'Stainless Steel Tumbler', category: 'Drinkware', price: 450, image: '/products/tumbler.webp' },
  { id: 'MP001', sku: 'MP001', name: 'Gaming Mousepad', category: 'Accessories', price: 250, image: '/products/mouse-pad.webp' },
  { id: 'FF001', sku: 'FF001', name: 'Foldable Hand Fan', category: 'Accessories', price: 45, image: '/products/hand-fan.webp' },
  { id: 'OT001', sku: 'OT001', name: 'Canvas Tote Bag', category: 'Bags', price: 120, image: '/products/tote-bag.webp' },
  { id: 'CP001', sku: 'CP001', name: 'Small Coin Purse', category: 'Bags', price: 75, image: '/products/tote-bag.webp' },
];

type StudioHistorySnapshot = {
  elements: DesignElement[];
  customization: Record<string, any>;
  appearanceSettings: ProductAppearanceSettings;
};

function getFallbackProduct(productId?: string) {
  if (!productId) return FALLBACK_PRODUCTS[0];
  const normalized = productId.toLowerCase();
  return FALLBACK_PRODUCTS.find((item) => (
    item.id.toLowerCase() === normalized ||
    item.sku.toLowerCase() === normalized ||
    item.name.toLowerCase().replace(/\s+/g, '-') === normalized
  )) || FALLBACK_PRODUCTS[0];
}

// CSS preview gradients for fabric swatches in the picker. The actual 3D
// material lives in ProductCustomizer3D — this is just an at-a-glance
// preview so the chip is recognisable before the 3D updates.
function fabricSwatchCss(material: string): string {
  switch ((material || '').toLowerCase()) {
    case 'cotton':       return 'repeating-linear-gradient(45deg, #f4ede4 0 2px, #ece2d3 2px 4px)';
    case 'cotton-poly':  return 'repeating-linear-gradient(35deg, #efe8db 0 2px, #ddd1bd 2px 5px)';
    case 'poly':         return 'linear-gradient(135deg, #e2e8f0, #cbd5e1)';
    case 'drifit':       return 'radial-gradient(circle at 30% 30%, #93c5fd 0 1px, transparent 1.5px), linear-gradient(135deg, #dbeafe, #bfdbfe)';
    case 'linen':        return 'repeating-linear-gradient(0deg, #e7dcc5 0 2px, #d4c5a0 2px 5px), repeating-linear-gradient(90deg, transparent 0 1px, rgba(0,0,0,0.07) 1px 2px)';
    case 'jersey':       return 'repeating-linear-gradient(60deg, #c7d2fe 0 2px, #a5b4fc 2px 4px)';
    case 'silk':         return 'linear-gradient(135deg, #fef3c7, #fcd34d, #fef3c7)';
    default:             return 'linear-gradient(135deg, #f1f5f9, #cbd5e1)';
  }
}

export function CustomizationStudio() {
  const { productId } = useParams();
  const navigate = useNavigate();
  const [urlParams] = useSearchParams();
  const { addItem } = useCart();
  const { user, loading: authLoading } = useAuth();
  const isAuthenticated = Boolean(user) && localStorage.getItem('isAuthenticated') === 'true';
  const [product, setProduct] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [quantity, setQuantity] = useState(() => {
    const n = parseInt(urlParams.get('qty') || '1', 10);
    return isNaN(n) || n < 1 ? 1 : n;
  });
  const [justAdded, setJustAdded] = useState(false);
  const [toasts, setToasts] = useState<Array<{ id: string; message: string; type: ToastType }>>([]);
  const [activeSidebarTab, setActiveSidebarTab] = useState<'text' | 'image' | 'ai' | 'options'>('text');
  const [activeStudioStep, setActiveStudioStep] = useState<'create' | 'review' | 'cart'>('create');
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [refineModalOpen, setRefineModalOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  // Cross-session palette of the colors this user has actually used.
  // Updated whenever they pick a text/stroke/shadow color so they don't
  // have to re-pick the brand colors on every design session.
  const { colors: recentColors, remember: rememberColor } = useRecentColors();
  // AI design critique modal — gives 3 tips on the current design
  const [critiqueOpen, setCritiqueOpen] = useState(false);
  // ─── AI Lifestyle Mockup ──────────────────────────────────────────────
  // Modal toggle + snapshot. Snapshot is captured at the moment the user
  // clicks "Lifestyle preview" so the mockup matches what's on the canvas
  // right then. We pass it down to AIMockupModal which handles the API call.
  const [mockupOpen, setMockupOpen] = useState(false);
  const [mockupSnapshot, setMockupSnapshot] = useState<string>('');

  // ─── Pro Studio: lighting, camera presets, showcase mode, layers ──────
  const [environment, setEnvironment] = useState<EnvironmentPreset>('studio');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset | null>(null);
  const [autoRotate, setAutoRotate] = useState(false);
  const [appearanceSettings, setAppearanceSettings] = useState<ProductAppearanceSettings>(DEFAULT_PRODUCT_APPEARANCE);
  const [layersOpen, setLayersOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const studioContainerRef = useRef<HTMLDivElement>(null);

  // ─── Design history (undo/redo) ────────────────────────────────────────
  // We keep a stack of design-element snapshots. Every "real" change pushes
  // a snapshot. Undo pops back, redo re-applies. Keep stack bounded to 50
  // entries so memory stays sane.
  const historyRef = useRef<{ past: StudioHistorySnapshot[]; future: StudioHistorySnapshot[] }>({ past: [], future: [] });
  const suppressHistoryRef = useRef(false);
  const lastHistoryGroupAtRef = useRef(0);
  const studioReadyRef = useRef(false);
  const [historyVersion, setHistoryVersion] = useState(0); // bump to re-render undo/redo enabled state

  // ─── Save / Load designs ───────────────────────────────────────────────
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [savedSnapshots, setSavedSnapshots] = useState<any[]>([]);
  const [savedDesignsLoading, setSavedDesignsLoading] = useState(false);
  // True whenever there's an unsaved change. Drives the beforeunload warning.
  const [isDirty, setIsDirty] = useState(false);
  const [isPreview3D, setIsPreview3D] = useState(true);
  const [precisionMode, setPrecisionMode] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  // Mobile: whether the sidebar sheet is currently open (slides up from bottom).
  // On desktop the sidebar is always visible; this flag is ignored.
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  // State for 3D designer elements
  const [designElements, setDesignElements] = useState<DesignElement[]>([]);
  const [activeDesignElement, setActiveDesignElement] = useState<string | null>(null);
  // Ref mirror so undo/redo + the change handler can read the latest value
  // without re-creating callbacks on every render.
  const designElementsRef = useRef<DesignElement[]>(designElements);
  useEffect(() => {
    designElementsRef.current = designElements;
  }, [designElements]);

  useEffect(() => {
    if (designElements.length === 0) setLayersOpen(false);
  }, [designElements.length]);
  // These refs let event handlers read the latest history helpers without
  // referencing their later declarations during the first render.
  const captureHistorySnapshotRef = useRef<(() => StudioHistorySnapshot) | null>(null);
  const recordHistorySnapshotRef = useRef<(() => void) | null>(null);

  // Convert existing customization to design elements will be added after customization state declaration

  // Handle design changes from 3D designer.
  // NOTE: element.position is now 3D world-space coords (driven by the in-canvas
  // raycast / gizmo), not the 0–100 slider percentages. We only mirror back the
  // content/style fields, not the 3D pose — pose lives on designElements.
  const handleDesignChange = useCallback((elements: DesignElement[]) => {
    // The 3D child only reports user interactions (surface placement/gizmo
    // transforms), so this always represents a real editable action.
    if (!suppressHistoryRef.current) recordHistorySnapshotRef.current?.();

    setDesignElements(elements);
    setIsDirty(true);

    // Only the original sidebar-bound layers mirror into the legacy
    // customization fields. Extra layers stay independent instead of
    // accidentally creating duplicate text_1/image_1 elements.
    const textElement = elements.find(el => el.id === 'text_1');
    const imageElement = elements.find(el => el.id === 'image_1');
    const previousTextElement = designElementsRef.current.find(el => el.id === textElement?.id);
    const previousImageElement = designElementsRef.current.find(el => el.id === imageElement?.id);
    const moved = (next?: DesignElement, previous?: DesignElement) => !!next && !!previous && (
      Math.abs(next.position.x - previous.position.x) > 0.00001 ||
      Math.abs(next.position.y - previous.position.y) > 0.00001 ||
      Math.abs((next.position.z ?? 0) - (previous.position.z ?? 0)) > 0.00001 ||
      next.normal?.x !== previous.normal?.x ||
      next.normal?.y !== previous.normal?.y ||
      next.normal?.z !== previous.normal?.z
    );
    const textWasMoved = moved(textElement, previousTextElement);
    const imageWasMoved = moved(imageElement, previousImageElement);

    setCustomizationState(prev => ({
      ...prev,
      text: textElement?.content ?? (designElementsRef.current.some(el => el.id === 'text_1') ? '' : prev.text),
      color: textElement?.color ?? prev.color,
      font: textElement?.font ?? prev.font,
      textRotation: textElement?.rotation ?? prev.textRotation,
      textScale: textElement?.scale ?? prev.textScale,
      image: imageElement?.content ?? (designElementsRef.current.some(el => el.id === 'image_1') ? '' : prev.image),
      imageScale: imageElement?.scale ?? prev.imageScale,
      imageRotation: imageElement?.rotation ?? prev.imageRotation,
      imageOpacity: imageElement?.opacity ?? prev.imageOpacity,
      imageFlipX: imageElement ? !!imageElement.flipX : prev.imageFlipX,
      imageFlipY: imageElement ? !!imageElement.flipY : prev.imageFlipY,
      textPosition: textWasMoved ? { x: 50, y: 50, z: 0 } : prev.textPosition,
      imagePosition: imageWasMoved ? { x: 50, y: 50, z: 0 } : prev.imagePosition,
    }));
  }, []);

  const applyHistorySnapshot = useCallback((snapshot: StudioHistorySnapshot) => {
    const text = snapshot.elements.find((element) => element.id === 'text_1') || snapshot.elements.find((element) => element.type === 'text');
    const image = snapshot.elements.find((element) => element.id === 'image_1') || snapshot.elements.find((element) => element.type === 'image');
    setDesignElements(snapshot.elements);
    setCustomizationState((previous) => ({
      ...previous,
      ...snapshot.customization,
      text: text?.content ?? snapshot.customization.text ?? '',
      image: image?.content || '',
    }));
    setAppearanceSettings(snapshot.appearanceSettings);
    setActiveDesignElement((active) => snapshot.elements.some((element) => element.id === active)
      ? active
      : snapshot.elements[0]?.id || null);
  }, []);

  // ─── Undo / Redo ────────────────────────────────────────────────────────
  // Declared HERE (before early returns) to keep hook order stable per React's
  // rules-of-hooks. `addToast` is captured by closure but stable enough since
  // it's only used inside the handlers.
  const handleUndo = useCallback(() => {
    const h = historyRef.current;
    if (h.past.length === 0) return;
    const currentSnapshot = captureHistorySnapshotRef.current?.();
    if (!currentSnapshot) return;
    const prev = h.past.pop()!;
    h.future.push(currentSnapshot);
    lastHistoryGroupAtRef.current = 0;
    applyHistorySnapshot(prev);
    setIsDirty(true);
    setHistoryVersion((v) => v + 1);
  }, [applyHistorySnapshot]);

  const handleRedo = useCallback(() => {
    const h = historyRef.current;
    if (h.future.length === 0) return;
    const currentSnapshot = captureHistorySnapshotRef.current?.();
    if (!currentSnapshot) return;
    const next = h.future.pop()!;
    h.past.push(currentSnapshot);
    lastHistoryGroupAtRef.current = 0;
    applyHistorySnapshot(next);
    setIsDirty(true);
    setHistoryVersion((v) => v + 1);
  }, [applyHistorySnapshot]);

  // ─── Fullscreen ─────────────────────────────────────────────────────────
  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await (studioContainerRef.current || document.documentElement).requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch (err) {
      console.warn('Fullscreen failed:', err);
    }
  }, []);

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // ─── Beforeunload warning when there are unsaved changes ───────────────
  // Modern browsers ignore custom messages but DO show a generic "are you
  // sure you want to leave?" prompt when preventDefault is called. Good
  // enough to prevent accidental loss of work after a long design session.
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Required for legacy Chrome
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  // ─── Keyboard shortcuts ─────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const tag = target?.tagName;
      if (target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;

      const meta = e.ctrlKey || e.metaKey;
      if (meta && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (meta && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (activeDesignElement) {
          handleDesignChange(designElementsRef.current.filter((el) => el.id !== activeDesignElement));
          setActiveDesignElement(null);
        }
      } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && activeDesignElement) {
        // Arrow keys move in surface-relative 3D units, not percentage values
        // that could send decals far outside the product model.
        e.preventDefault();
        const step = e.shiftKey ? 0.05 : 0.01;
        const active = designElementsRef.current.find((el) => el.id === activeDesignElement);
        if (!active?.normal || active.locked) return;
        const horizontal = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
        const vertical = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
        handleDesignChange(designElementsRef.current.map((el) => el.id === activeDesignElement
          ? nudgeDesignElementOnSurface(el, horizontal, vertical, step)
          : el));
      } else if ((e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_') && activeDesignElement) {
        // Scale the active layer with +/-.
        e.preventDefault();
        const inc = (e.key === '+' || e.key === '=') ? 0.1 : -0.1;
        handleDesignChange(designElementsRef.current.map((el) => {
          if (el.id !== activeDesignElement || el.locked) return el;
          const cur = el.scale ?? 1;
          return { ...el, scale: Math.max(0.25, Math.min(3, Number((cur + inc).toFixed(2)))) };
        }));
      } else if (e.key.toLowerCase() === 'r' && !meta && activeDesignElement) {
        // Rotate the active layer. R = +15deg, Shift+R = -15deg.
        e.preventDefault();
        const delta = e.shiftKey ? -15 : 15;
        handleDesignChange(designElementsRef.current.map((el) => {
          if (el.id !== activeDesignElement || el.locked) return el;
          const cur = el.rotation ?? 0;
          return { ...el, rotation: ((cur + delta) % 360 + 360) % 360 };
        }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo, toggleFullscreen, activeDesignElement, handleDesignChange]);

  const canvasRef = useRef<HTMLDivElement>(null);

  const addToast = (message: string, type: ToastType) => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
  };

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const [view, setView] = useState<'front' | 'back'>('front');
  const [zoom, setZoom] = useState(128);
  // ─── Print-quality state ────────────────────────────────────────────────
  // Issues list is recomputed any time the customization or image dims change.
  // Keep dimensions per image layer so print checks include artwork added
  // from the Layers panel, not only the primary upload slot.
  const [imageDimsByLayer, setImageDimsByLayer] = useState<Record<string, { source: string; dimensions: { width: number; height: number } | null }>>({});
  const imageProbeCacheRef = useRef(new Map<string, Promise<{ width: number; height: number } | null>>());
  const [qualityIssues, setQualityIssues] = useState<Issue[]>([]);

  // Size-guide modal trigger (panel revision #1)
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);

  const [customization, setCustomizationState] = useState({
    template: '',
    text: '',
    font: 'Arial',
    color: '#000000',
    productColor: '#ffffff',
    size: 'M',
    shirtType: '', // panel revision #2 — set when product offers shirt-type variants
    fabric: '',    // selected fabric code (e.g. 'cotton', 'drifit') — drives 3D material + price
    placement: 'Center Front',
    image: '',
    textPosition: { x: 50, y: 50, z: 0 },
    imagePosition: { x: 50, y: 50, z: 0 },
    textRotation: 0,
    textSize: 24,
    textScale: 1,
    imageScale: 1,
    imageRotation: 0,
    textSurface: undefined as any,
    imageSurface: undefined as any,
    // ─ Polish-pass additions ─────────────────────────────────────────────
    imageFlipX: false,           // mirror horizontally
    imageFlipY: false,           // mirror vertically
    imageOpacity: 1,             // 0..1 — opacity of the decal
    textStroke: 0,               // 0..6 — px stroke width
    textStrokeColor: '#ffffff',  // outline color (high-contrast against fill)
    textShadow: 0,               // 0..10 — shadow blur radius
    textShadowColor: '#000000',  // shadow color
    textLetterSpacing: 0,        // -5..20 px letter spacing
    // Typographic weight / style — flow through to textToTexture() so the
    // user can actually dial the type down to a thin sans or up to a slab.
    // Before this, every text decal rendered 'bold' regardless of the
    // picked font, so Playfair looked the same weight as Impact.
    textWeight: 'bold' as 'normal' | 'bold' | 'black',
    textItalic: false,
    // ─ Quotation-workflow pricing fields ─────────────────────────────────
    // These map 1:1 to the pricing engine. Defaults are safe values for
    // a cotton shirt with a logo print — overridden below as soon as the
    // product loads so the customer's first view matches the real price.
    productCategory: 'cotton_shirt' as 'cotton_shirt' | 'polyester_wearable' | 'tote' | 'mug' | 'other',
    printingMethod: 'dtf' as 'dtf' | 'sublimation' | 'standard',
    printSize: 'logo' as 'none' | 'logo' | 'a4' | 'a3' | 'a2',
  });

  const captureHistorySnapshot = useCallback((): StudioHistorySnapshot => ({
    elements: [...designElementsRef.current],
    customization: { ...customization, image: '' },
    appearanceSettings: { ...appearanceSettings, meshColors: { ...appearanceSettings.meshColors } },
  }), [customization, appearanceSettings]);

  const recordHistorySnapshot = useCallback(() => {
    const now = Date.now();
    if (now - lastHistoryGroupAtRef.current > 500) {
      historyRef.current.past.push(captureHistorySnapshot());
      if (historyRef.current.past.length > 50) historyRef.current.past.shift();
    }
    lastHistoryGroupAtRef.current = now;
    historyRef.current.future = [];
    setHistoryVersion((version) => version + 1);
  }, [captureHistorySnapshot]);

  captureHistorySnapshotRef.current = captureHistorySnapshot;
  recordHistorySnapshotRef.current = recordHistorySnapshot;

  // Route all studio edits through one setter so changes from text, artwork,
  // positioning and product options share dirty-state and undo behavior.
  const setCustomization: React.Dispatch<React.SetStateAction<typeof customization>> = (value) => {
    if (studioReadyRef.current && !suppressHistoryRef.current) recordHistorySnapshot();
    if (studioReadyRef.current) setIsDirty(true);
    setCustomizationState(value);
  };

  const getSurfaceBasis = useCallback((normal?: { x: number; y: number; z: number }) => {
    if (!normal) return null;

    const n = new THREE.Vector3(normal.x, normal.y, normal.z).normalize();
    const fallback = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(fallback, n).normalize();
    const v = new THREE.Vector3().crossVectors(n, u).normalize();

    return { normal: n, u, v };
  }, []);

  const applyPositionToElement = useCallback((element: DesignElement | undefined, sliderState: { x: number; y: number; z: number }) => {
    if (!element || !element.normal) return element;

    const basis = getSurfaceBasis(element.normal);
    if (!basis) return element;

    const xOffset = ((sliderState.x - 50) / 50) * 0.45;
    const yOffset = ((sliderState.y - 50) / 50) * 0.45;
    const zOffset = (sliderState.z / 50) * 0.35;

    const delta = new THREE.Vector3()
      .copy(basis.u)
      .multiplyScalar(xOffset)
      .addScaledVector(basis.v, yOffset)
      .addScaledVector(basis.normal, zOffset);

    const origin = element.positionOrigin || element.position;
    return {
      ...element,
      position: {
        x: origin.x + delta.x,
        y: origin.y + delta.y,
        z: (origin.z ?? 0) + delta.z,
      },
    };
  }, [getSurfaceBasis]);

  useEffect(() => {
    setDesignElements((prev) =>
      prev.map((element) => {
        if (element.id === 'text_1') {
          return applyPositionToElement(element, customization.textPosition);
        }
        if (element.id === 'image_1') {
          return applyPositionToElement(element, customization.imagePosition);
        }
        return element;
      })
    );
  }, [customization.textPosition, customization.imagePosition, applyPositionToElement]);


  // ─── Print-size → decal-scale sync ────────────────────────────────────
  // The print-size picker (Logo / A4 / A3 / A2) doubles as the size of the
  // actual decal on the 3D model. Tapping a different print size snaps
  // both the text and image scales to a sensible default for that print:
  // The presets are fractions of the product's maximum printable width.
  // Keeping them at or below 1.0 prevents preset selection from silently
  // placing artwork beyond the defined print area.
  useEffect(() => {
    const scaleMap: Record<string, number> = { logo: 0.3, a4: 0.7, a3: 0.9, a2: 1, none: 0.7 };
    const target = scaleMap[customization.printSize] ?? 0.95;
    setCustomization((c) => ({
      ...c,
      textScale: target,
      imageScale: target,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customization.printSize]);

  // ─── Print-quality plumbing ────────────────────────────────────────────
  // Probe every image layer for print-resolution checks.
  useEffect(() => {
    let cancelled = false;
    const imageLayers = designElements.filter((element) => element.type === 'image' && !!element.content);
    if (imageLayers.length === 0) {
      setImageDimsByLayer({});
      return;
    }
    Promise.all(imageLayers.map(async (element) => {
      let probe = imageProbeCacheRef.current.get(element.content);
      if (!probe) {
        probe = probeImageDimensions(element.content);
        imageProbeCacheRef.current.set(element.content, probe);
      }
      return [element.id, element.content, await probe] as const;
    }))
      .then((results) => {
        if (!cancelled) {
          const next = Object.fromEntries(results.map(([id, source, dimensions]) => [id, { source, dimensions }]));
          setImageDimsByLayer((previous) => {
            const sameKeys = Object.keys(previous).length === Object.keys(next).length && Object.keys(next).every((key) => key in previous);
            const sameValues = sameKeys && Object.keys(next).every((key) => {
              const a = previous[key];
              const b = next[key];
              return a.source === b.source && (a.dimensions === b.dimensions || (!!a.dimensions && !!b.dimensions && a.dimensions.width === b.dimensions.width && a.dimensions.height === b.dimensions.height));
            });
            return sameValues ? previous : next;
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [designElements]);

  // ─── Snapshot ────────────────────────────────────────────────────────
  // Grab a high-res PNG of the 3D scene. Relies on the canvas being
  // mounted with preserveDrawingBuffer:true (see ProductCustomizer3D).
  const handleSnapshot = useCallback(() => {
    const canvas = document.querySelector('canvas') as HTMLCanvasElement | null;
    if (!canvas) {
      addToast('3D canvas not ready yet', 'error');
      return;
    }
    try {
      const dataUrl = canvas.toDataURL('image/png', 1.0);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `customate-design-${Date.now()}.png`;
      a.click();
      addToast('Snapshot saved!', 'success');
    } catch (err: any) {
      addToast('Snapshot failed — try again', 'error');
    }
  }, []);

  const handleShareSnapshot = useCallback(async () => {
    const canvas = document.querySelector('canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    try {
      const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 1.0));
      if (!blob) throw new Error('No blob');
      if (navigator.share && (navigator.canShare?.({ files: [new File([blob], 'design.png', { type: 'image/png' })] }))) {
        await navigator.share({
          title: 'My CustoMate Design',
          text: 'Check out my custom design on CustoMate!',
          files: [new File([blob], 'design.png', { type: 'image/png' })],
        });
        addToast('Shared!', 'success');
      } else {
        // Fallback: copy image to clipboard
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        addToast('Image copied to clipboard!', 'success');
      }
    } catch (err) {
      addToast('Share unavailable — try downloading instead', 'info');
    }
  }, []);

  // Re-run the full analysis whenever anything that affects print output
  // changes. Result list is sorted error → warning → info.
  useEffect(() => {
    const typeKey = getStudioPrintType(product);

    const issues = designElements.flatMap((element) => {
      if (element.hidden) return [];
      const isText = element.type === 'text';
      const imageProbe = isText ? undefined : imageDimsByLayer[element.id];
      const imageDims = imageProbe?.source === element.content ? imageProbe.dimensions : undefined;
      const label = isText ? (element.content || 'Text layer') : 'Image artwork';
      if (!isText && element.content && imageProbe?.source === element.content && !imageDims) {
        return [{
          code: `${element.id}_IMAGE_DIMENSIONS_UNKNOWN`,
          severity: 'warning' as const,
          message: `${label}: image resolution could not be checked automatically.`,
          hint: 'Use a high-resolution source image and inspect the preview before ordering.',
        }];
      }
      return analyzeDesign({
        productType: typeKey,
        imageSrc: isText ? undefined : element.content,
        imageDims,
        text: isText ? element.content : undefined,
        textSize: isText && element.id === 'text_1' ? customization.textSize : 24,
        textColor: element.color || customization.color,
        productColor: customization.productColor,
        imageScale: isText ? undefined : element.scale,
        textScale: isText ? element.scale : undefined,
        layerScale: element.scale,
      }).map((issue) => ({ ...issue, code: `${element.id}_${issue.code}`, message: `${label}: ${issue.message}` }));
    });
    setQualityIssues(issues);
  }, [
    product,
    imageDimsByLayer,
    designElements,
    customization.textSize,
    customization.color,
    customization.productColor,
  ]);

  const qualityCheckLoading = designElements.some((element) => !element.hidden && element.type === 'image' && !!element.content && imageDimsByLayer[element.id]?.source !== element.content);
  const checkoutBlocked = qualityCheckLoading || hasBlockingIssues(qualityIssues);

  // Rebuild design elements when slider-driven content/style fields change,
  // BUT preserve the 3D pose (position, normal, meshName) captured by the
  // in-canvas raycast/gizmo. If no pose yet, ProductCustomizer3D defaults
  // the element to the front face of the bounding box.
  useEffect(() => {
    setDesignElements(prev => {
      const findPrev = (id: string) => prev.find(e => e.id === id);
      // Layers other than the sidebar-managed defaults (text_1 / image_1)
      // were created via the LayersPanel "+ Add" buttons. They have their
      // own content + transform, so we keep them untouched and only
      // refresh the two sidebar-default slots from the customization state.
      const extras = prev.filter(e => e.id !== 'text_1' && e.id !== 'image_1');
      const next: DesignElement[] = [...extras];

      if (customization.text) {
        const existing = findPrev('text_1');
        next.push({
          id: 'text_1',
          type: 'text',
          content: customization.text,
          position: existing?.normal ? existing.position : { x: 0, y: 0, z: 0 },
          positionOrigin: existing?.positionOrigin,
          normal: existing?.normal,
          meshName: existing?.meshName,
          surface: existing?.surface ?? customization.textSurface,
          placement: customization.placement,
          scale: customization.textScale || 1,
          rotation: customization.textRotation || 0,
          color: customization.color || '#000000',
          font: customization.font || 'Arial',
          opacity: 1,
          aspectRatio: 4,
          // Text effects — pass straight through to the canvas renderer
          stroke: customization.textStroke || 0,
          strokeColor: customization.textStrokeColor || '#ffffff',
          shadow: customization.textShadow || 0,
          shadowColor: customization.textShadowColor || '#000000',
          letterSpacing: customization.textLetterSpacing || 0,
          fontWeight: customization.textWeight,
          italic: !!customization.textItalic,
        } as any);
      }

      if (customization.image) {
        const existing = findPrev('image_1');
        next.push({
          id: 'image_1',
          type: 'image',
          content: customization.image,
          position: existing?.normal ? existing.position : { x: 0, y: 0, z: 0 },
          positionOrigin: existing?.positionOrigin,
          normal: existing?.normal,
          meshName: existing?.meshName,
          surface: existing?.surface ?? customization.imageSurface,
          placement: customization.placement,
          scale: customization.imageScale || 1,
          rotation: customization.imageRotation || 0,
          color: '#000000',
          opacity: customization.imageOpacity ?? 1,
          aspectRatio: 1,
          flipX: !!customization.imageFlipX,
          flipY: !!customization.imageFlipY,
        });
      }

      return next;
    });
  }, [
    customization.text,
    customization.image,
    customization.textScale,
    customization.imageScale,
    customization.textRotation,
    customization.imageRotation,
    customization.color,
    customization.font,
    customization.placement,
    customization.textSurface,
    customization.imageSurface,
    customization.textStroke,
    customization.textStrokeColor,
    customization.textShadow,
    customization.textShadowColor,
    customization.textLetterSpacing,
    customization.textWeight,
    customization.textItalic,
    customization.imageOpacity,
    customization.imageFlipX,
    customization.imageFlipY,
  ]);

  // Auto-select the first element so the click-to-place hint appears
  useEffect(() => {
    if (!activeDesignElement && designElements.length > 0) {
      setActiveDesignElement(designElements[0].id);
    }
  }, [activeDesignElement, designElements]);

  useEffect(() => {
    if (!productId) return;
    studioReadyRef.current = false;
    setLoading(true);
    apiRequest(`/inventory/${productId}`)
      .then((data) => {
        setProduct(data);
        // Auto-derive product category + safe initial printing method based
        // on the product. Cotton shirt → DTF, Polyester wearable → DTF (with
        // option to switch to Sublimation), Mug → Sublimation, Tote → Standard.
        const n = String(data?.name || '').toLowerCase();
        const cat: 'cotton_shirt' | 'polyester_wearable' | 'tote' | 'mug' | 'other' =
          /\bmug\b/.test(n) ? 'mug'
          : /tote|bag/.test(n) ? 'tote'
          : /jersey|polyester|drifit|dri-fit/.test(n) ? 'polyester_wearable'
          : /shirt|tee|t-shirt|cotton/.test(n) ? 'cotton_shirt'
          : 'other';
        const method: 'dtf' | 'sublimation' | 'standard' =
          cat === 'mug' ? 'sublimation'
          : cat === 'tote' ? 'standard'
          : 'dtf';  // safe default for both cotton & polyester
        setCustomization((c) => ({ ...c, productCategory: cat, printingMethod: method }));
      })
      .catch(() => setProduct(import.meta.env.DEV ? getFallbackProduct(productId) : null))
      .finally(() => {
        studioReadyRef.current = true;
        setLoading(false);
      });
  }, [productId]);

  // Designs are fetched only for signed-in users and are never auto-restored
  // into the canvas. A new studio visit always starts from product defaults.
  useEffect(() => {
    if (loading || authLoading || !product) return;
    if (!isAuthenticated) {
      setSavedSnapshots([]);
      setSavedDesignsLoading(false);
      setLastSavedAt(null);
      return;
    }

    let cancelled = false;
    setSavedDesignsLoading(true);
    apiRequest('/designs')
      .then((designs) => {
        if (cancelled) return;
        const currentProductKey = String(product.sku || product.id || product._id || productId || '');
        const normalized = (Array.isArray(designs) ? designs : [])
          .filter((design: any) => String(design.product || '') === currentProductKey)
          .map((design: any) => ({
            _id: design._id,
            savedAt: design.createdAt || new Date(design.ts || Date.now()).toISOString(),
            productName: design.elements?.productName || product.name,
            customization: design.elements?.customization || {},
            designElements: Array.isArray(design.elements?.designElements) ? design.elements.designElements : [],
            environment: design.elements?.environment,
            appearanceSettings: design.elements?.appearanceSettings,
          }));
        setSavedSnapshots(normalized);
      })
      .catch((error) => {
        if (!cancelled) {
          setSavedSnapshots([]);
          addToast(error?.message || 'Could not load your saved designs.', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setSavedDesignsLoading(false);
      });

    return () => { cancelled = true; };
  }, [loading, authLoading, isAuthenticated, product, productId]);

  if (loading) {
    return (
      <div className="h-full min-h-0 overflow-hidden bg-[#F8FAFC] flex flex-col">
        {/* Header skeleton */}
        <div className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-6">
          <div className="flex items-center gap-4">
            <div className="w-8 h-8 rounded-full bg-slate-200 animate-pulse" />
            <div className="space-y-1.5">
              <div className="w-48 h-3 rounded-full bg-slate-200 animate-pulse" />
              <div className="w-32 h-2 rounded-full bg-slate-100 animate-pulse" />
            </div>
          </div>
          <div className="w-28 h-9 rounded-full bg-slate-200 animate-pulse" />
        </div>
        {/* Body skeleton */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <div className="w-20 bg-white border-r border-slate-200 flex flex-col items-center py-6 gap-6">
            {[0, 1, 2].map((i) => (
              <div key={i} className="w-12 h-12 rounded-2xl bg-slate-100 animate-pulse" />
            ))}
          </div>
          <div className="w-80 bg-white border-r border-slate-200 p-6 space-y-4">
            <div className="w-24 h-2 rounded-full bg-slate-200 animate-pulse" />
            <div className="w-full h-24 rounded-xl bg-slate-100 animate-pulse" />
            <div className="w-full h-10 rounded-xl bg-slate-100 animate-pulse" />
            <div className="w-full h-10 rounded-xl bg-slate-100 animate-pulse" />
            <div className="w-full h-32 rounded-2xl bg-slate-100 animate-pulse" />
          </div>
          <div className="flex-1 flex items-center justify-center bg-[#F1F5F9]">
            <div className="flex flex-col items-center gap-3">
              <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
              <p className="text-slate-500 font-semibold text-sm">Loading your studio…</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <NotFound
        title="Product not found"
        message="We couldn't find the product you wanted to customize. It may have been removed or the link is broken."
      />
    );
  }
  
  // Font roster designed for apparel / product print. Mixes system-safe
  // sans/serif/mono with the Google Fonts loaded in index.css (see the
  // "studio-fonts" <link> block). If a font fails to resolve, the browser
  // falls back through the family stack so text never disappears.
  const fontOptions = [
    { value: 'Inter, Arial, sans-serif', label: 'Inter — modern sans' },
    { value: 'Arial, sans-serif', label: 'Arial — safe sans' },
    { value: 'Helvetica, Arial, sans-serif', label: 'Helvetica — classic sans' },
    { value: 'Montserrat, Arial, sans-serif', label: 'Montserrat — geometric' },
    { value: '"Oswald", "Arial Narrow", sans-serif', label: 'Oswald — tall & bold' },
    { value: '"Bebas Neue", Impact, sans-serif', label: 'Bebas Neue — jersey caps' },
    { value: 'Impact, "Arial Black", sans-serif', label: 'Impact — poster block' },
    { value: '"Anton", Impact, sans-serif', label: 'Anton — heavy display' },
    { value: '"Playfair Display", Georgia, serif', label: 'Playfair — editorial serif' },
    { value: 'Georgia, "Times New Roman", serif', label: 'Georgia — soft serif' },
    { value: '"Times New Roman", Times, serif', label: 'Times New Roman' },
    { value: '"Pacifico", "Brush Script MT", cursive', label: 'Pacifico — script' },
    { value: '"Permanent Marker", "Comic Sans MS", cursive', label: 'Permanent Marker' },
    { value: '"Comic Sans MS", "Comic Sans", sans-serif', label: 'Comic Sans — playful' },
    { value: '"Courier New", Courier, monospace', label: 'Courier — mono' },
    { value: '"JetBrains Mono", "Courier New", monospace', label: 'JetBrains Mono' },
  ];
  
  const placementOptions = [
    { value: 'Center Front', label: 'Center Front' },
    { value: 'Center Back', label: 'Center Back' },
    { value: 'Left Chest', label: 'Left Chest' },
    { value: 'Full Front', label: 'Full Front' },
  ];
  
  // Fabric surcharge — look up the picked fabric code against the
  // product's fabrics[]. Falls through to 0 if the product has no fabrics
  // configured or the customer hasn't picked yet.
  const pickedFabric = Array.isArray(product?.fabrics)
    ? product.fabrics.find((f: any) => f.code === customization.fabric)
    : null;
  const pickedShirtType = Array.isArray(product?.shirtTypes)
    ? product.shirtTypes.find((t: any) => t.code === customization.shirtType)
    : null;
  const pricingCustomization = {
    ...customization,
    designConfig: {
      ...(customization as any).designConfig,
      designElements,
    },
    productCategory: resolveProductCategory({
      category: product.category,
      productKey: product.productKey,
      name: product.name,
    }),
    fabricPriceModifier: Number(pickedFabric?.priceModifier) || 0,
    shirtTypePriceModifier: Number(pickedShirtType?.priceModifier) || 0,
    basePrice: product.price,
  };
  const unitEstimate = estimateUnitPrice({ name: product.name, customization: pricingCustomization });
  const unitPrice = unitEstimate.unit;
  const baseSubtotal = unitEstimate.base * quantity;
  const fabricSubtotal = (Number(pickedFabric?.priceModifier) || 0) * quantity;
  const extrasSubtotal = (unitEstimate.printSizeFee + (Number(pickedShirtType?.priceModifier) || 0)) * quantity;
  const designLayerPricing = getDesignLayerPricing(pricingCustomization);
  const designSubtotal = unitEstimate.designFee * quantity;
  const printTypeKey = getStudioPrintType(product);
  const printSpec = getPrintSpec(printTypeKey);
  const totalPrice = (unitPrice * quantity).toFixed(2);

  const canUndo = historyRef.current.past.length > 0;
  const canRedo = historyRef.current.future.length > 0;

  // Saving is always explicit and requires an authenticated account.
  const requestSignInForDesigns = () => {
    const returnTo = `/product/${encodeURIComponent(productId || product?.id || '')}/customize${window.location.search}`;
    navigate(`/login?redirect=${encodeURIComponent(returnTo)}`);
  };

  const handleSave = async () => {
    if (!isAuthenticated) {
      requestSignInForDesigns();
      return;
    }
    try {
      const saved = await apiRequest('/designs', {
        method: 'POST',
        body: JSON.stringify({
          product: String(product?.sku || product?.id || product?._id || productId || ''),
          color: customization.color || '#FFFFFF',
          size: customization.size || 'M',
          elements: {
            productName: product?.name,
            customization,
            designElements: designElementsRef.current,
            environment,
            appearanceSettings,
          },
          ts: Date.now(),
        }),
      });
      const snapshot = {
        _id: saved._id,
        savedAt: saved.createdAt || new Date(saved.ts || Date.now()).toISOString(),
        productName: saved.elements?.productName || product?.name,
        customization: saved.elements?.customization || customization,
        designElements: saved.elements?.designElements || designElementsRef.current,
        environment: saved.elements?.environment || environment,
        appearanceSettings: saved.elements?.appearanceSettings || appearanceSettings,
      };
      setSavedSnapshots((previous) => [snapshot, ...previous].slice(0, 50));
      addToast('Design saved to your account.', 'success');
      setLastSavedAt(new Date(snapshot.savedAt));
      setIsDirty(false);
    } catch (error: any) {
      addToast(error?.message || 'Could not save design.', 'error');
    }
  };

  /**
   * Download the current 3D canvas as a high-quality PNG.
   *
   * Uses the existing canvas (preserveDrawingBuffer is on so the pixel
   * buffer hasn't been cleared). For higher resolution we could
   * temporarily bump devicePixelRatio and re-render, but for V1 we use
   * the canvas at its current size — already retina-aware via dpr={[1,2]}.
   */
  const handleDownload = () => {
    try {
      const canvases = Array.from(document.querySelectorAll('canvas')) as HTMLCanvasElement[];
      if (canvases.length === 0) {
        addToast('Canvas not ready', 'error');
        return;
      }
      // Largest canvas = the 3D render target
      const target = canvases.reduce((biggest, c) => (c.width * c.height) > (biggest.width * biggest.height) ? c : biggest);
      const url = target.toDataURL('image/png', 1.0);
      const a = document.createElement('a');
      a.href = url;
      const ts = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      a.download = `customate-${product?.sku || 'design'}-${ts}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      addToast('Design downloaded', 'success');
    } catch (err) {
      console.error('Download failed:', err);
      addToast('Could not download design', 'error');
    }
  };

  const handleLoad = (snapshot: any) => {
    if (!isAuthenticated) {
      requestSignInForDesigns();
      return;
    }
    try {
      suppressHistoryRef.current = true;
      historyRef.current = { past: [], future: [] };
      lastHistoryGroupAtRef.current = 0;
      if (snapshot.customization) {
        setCustomization((prev) => ({ ...prev, ...snapshot.customization }));
      }
      if (Array.isArray(snapshot.designElements)) {
        setDesignElements(snapshot.designElements);
      }
      if (snapshot.environment) setEnvironment(snapshot.environment);
      setAppearanceSettings(snapshot.appearanceSettings || DEFAULT_PRODUCT_APPEARANCE);
      suppressHistoryRef.current = false;
      addToast(`Loaded design from ${new Date(snapshot.savedAt).toLocaleString()}`, 'success');
      setIsDirty(false); // Just-loaded state is "clean" relative to that snapshot
    } catch (err) {
      suppressHistoryRef.current = false;
      console.error('Load failed:', err);
      addToast('Could not load design', 'error');
    }
  };

  const handleDeleteSaved = (savedAt: string) => {
    if (!isAuthenticated) {
      requestSignInForDesigns();
      return;
    }
    try {
      const snapshot = savedSnapshots.find((item) => item.savedAt === savedAt);
      if (!snapshot?._id) return;
      apiRequest(`/designs/${encodeURIComponent(snapshot._id)}`, { method: 'DELETE' })
        .then(() => {
          setSavedSnapshots((previous) => previous.filter((item) => item._id !== snapshot._id));
          addToast('Saved design removed.', 'info');
        })
        .catch((error: any) => addToast(error?.message || 'Could not delete design.', 'error'));
    } catch (error: any) {
      addToast(error?.message || 'Could not delete design.', 'error');
    }
  };

  const handleAddToCart = () => {
    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent(`/product/${productId}/customize${window.location.search}`)}`);
      return;
    }
    if (checkoutBlocked) {
      setActiveStudioStep('review');
      setMobileSheetOpen(true);
      addToast('Review the print-quality checks before adding this design to your cart.', 'error');
      return;
    }

    let previewImage: string | undefined;
    try {
      const canvas = document.querySelector('canvas') as HTMLCanvasElement | null;
      if (canvas) previewImage = canvas.toDataURL('image/png');
    } catch (error) {
      console.warn('Failed to snapshot design canvas:', error);
    }

    const isCustomized = designElements.length > 0 ||
      (customization.productColor && customization.productColor.toLowerCase() !== '#ffffff');
    const enrichedCustomization = {
      ...customization,
      isCustomized,
      previewImage,
      designConfig: {
        formatVersion: 1,
        baseColor: customization.productColor,
        designElements,
        appearance: appearanceSettings,
        settings: {
          ...Object.fromEntries(Object.entries(customization).filter(([key]) => key !== 'image')),
          fabricLabel: pickedFabric?.label || '',
          fabricMaterial: pickedFabric?.material || '',
          shirtTypeLabel: pickedShirtType?.label || '',
        },
        product: {
          sku: product?.sku || '',
          name: product?.name || '',
          category: product?.category || '',
          productKey: product?.productKey || '',
        },
        snapshotAt: new Date().toISOString(),
      },
    };

    addItem({ ...product, price: unitPrice }, {
      ...enrichedCustomization,
      ...pricingCustomization,
      // Keep the full saved snapshot (settings, product metadata, and layers)
      // while pricing from the current live layer array above.
      designConfig: enrichedCustomization.designConfig,
    }, quantity);
    addToast(isCustomized ? 'Custom design added to cart!' : 'Added to cart!', 'success');
    setJustAdded(true);
    window.setTimeout(() => setJustAdded(false), 2000);
  };

  return (
    // The CustomerLayout gives this route the available viewport height;
    // keeping the studio at h-full prevents document scrolling while panels
    // and the canvas manage their own internal scroll/interaction.
    <div className="customization-studio h-full min-h-0 overflow-hidden bg-[#F8FAFC] flex flex-col">
      <ToastContainer toasts={toasts} removeToast={removeToast} />
      
      {/* Top Navigation Bar — back, title, breadcrumb, save indicator, price + CTA */}
      <div className="h-14 md:h-16 bg-white border-b border-slate-200 flex items-center justify-between px-3 md:px-6 sticky top-0 z-30">
        <div className="flex items-center gap-2 md:gap-3 min-w-0">
          <button
            onClick={() => navigate(-1)}
            className="flex items-center justify-center w-9 h-9 rounded-full text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
            title="Go back"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          {/* Product avatar + title — breadcrumb hidden on mobile to save space */}
          <div className="flex items-center gap-2 md:gap-3 min-w-0">
            <div className="hidden sm:flex w-9 h-9 rounded-lg bg-blue-700 items-center justify-center text-white shadow-sm shrink-0">
              <Box className="w-4 h-4" />
            </div>
            <div className="leading-tight min-w-0">
              <h1 className="text-sm font-bold text-slate-900 truncate">{product.name}</h1>
              <div className="hidden md:flex items-center gap-1.5 text-[10px] text-slate-500">
                <span className="font-semibold">{product.category || 'Product'}</span>
                <span className="text-slate-300">›</span>
                <span className="font-semibold text-blue-600">Customization Studio</span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden sm:block text-right" aria-live="polite">
            <p className={`text-[10px] font-semibold ${isDirty ? 'text-amber-700' : 'text-slate-500'}`}>
              {isDirty ? 'Unsaved changes' : lastSavedAt ? 'Saved to your account' : isAuthenticated ? 'Ready to save' : 'Guest session'}
            </p>
          </div>
          {!user && <button type="button" onClick={requestSignInForDesigns} className="rounded-lg px-2 py-2 text-sm font-bold text-blue-800 underline underline-offset-2 hover:bg-blue-50">Sign in</button>}
          {/* Price card */}
          <div className="hidden md:flex flex-col items-end pr-4 border-r border-slate-200">
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Estimated Total</p>
            <p className="text-base font-black text-slate-900 leading-none">{formatPeso(Number(totalPrice))}</p>
          </div>
          <Button
            disabled={Boolean(user) && checkoutBlocked}
            title={qualityCheckLoading ? 'Checking artwork resolution' : checkoutBlocked ? 'Review the print-quality errors before adding to cart' : undefined}
            className="rounded-full px-6 font-bold shadow-lg"
            onClick={handleAddToCart}
          >
            {qualityCheckLoading ? 'Checking artwork…' : justAdded ? '✓ Added to cart' : 'Add to cart'}
          </Button>
        </div>
      </div>

      {/* Guest banner — only shown when NOT signed in. Friendly nudge that
          customization is free to try but ordering requires an account. */}
      {!user && (
        <div className="studio-guest-banner border-b px-4 py-2" role="status">
          <p className="mx-auto max-w-5xl text-xs font-medium">
            Guest session · Design freely. Sign in is only needed to save, order, or use AI.
          </p>
        </div>
      )}

      <nav className="studio-stepper-wrap border-b bg-white px-4 py-2" aria-label="Customization steps">
        <ol className="studio-stepper mx-auto flex max-w-3xl items-center justify-center gap-2 sm:gap-4">
          {([
            { id: 'create' as const, label: 'Create', helper: 'Add your design' },
            { id: 'review' as const, label: 'Review', helper: 'Check print quality' },
            { id: 'cart' as const, label: 'Add to cart', helper: 'Choose quantity and order' },
          ]).map((step, index) => {
            const active = activeStudioStep === step.id;
            const complete = index === 0 ? activeStudioStep !== 'create' : index === 1 ? activeStudioStep === 'cart' : justAdded;
            return (
              <li key={step.id} className="studio-stepper__item">
                <button
                  type="button"
                  aria-current={active ? 'step' : undefined}
                  aria-label={`${step.label}: ${step.helper}`}
                  onClick={() => {
                    setActiveStudioStep(step.id);
                    setLayersOpen(false);
                    setMobileSheetOpen(true);
                  }}
                  className={`studio-stepper__button ${active ? 'is-active' : ''} ${complete ? 'is-complete' : ''}`}
                >
                  <span className="studio-stepper__number">{complete && !active ? '✓' : index + 1}</span>
                  <span className="studio-stepper__copy">
                    <span className="studio-stepper__label">{step.label}</span>
                    <span className="studio-stepper__helper">{step.helper}</span>
                  </span>
                </button>
                {index < 2 && <span className="studio-stepper__connector" aria-hidden="true" />}
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Toolbar — icon tabs with active highlight + indicator bar.
            Hidden on mobile (<md); replaced by bottom tab bar at end of file. */}
        {activeStudioStep === 'create' && <div className="hidden md:flex w-20 bg-gradient-to-b from-white via-slate-50/70 to-white border-r border-slate-200 flex-col items-center py-5 gap-1 z-20">
          {([
            { key: 'text' as const, Icon: Type, label: 'Design' },
            { key: 'image' as const, Icon: ImageIcon, label: 'Artwork' },
            { key: 'ai' as const, Icon: Wand2, label: 'AI tools' },
            { key: 'options' as const, Icon: Settings2, label: 'Product' },
          ]).map(({ key, Icon, label }) => {
            const active = activeSidebarTab === key;
            return (
              <button
                key={key}
                onClick={() => setActiveSidebarTab(key)}
                className={`studio-sidebar-tab relative w-full flex flex-col items-center gap-1.5 py-3 group transition-colors ${
                  active ? 'text-slate-900' : 'text-slate-400 hover:text-slate-700'
                }`}
                title={label}
                aria-label={label}
                aria-pressed={active}
              >
                {/* Active indicator pill on the left edge */}
                <span
                  className={`absolute left-0 top-1/2 -translate-y-1/2 w-1 rounded-r-full transition-all ${
                    active
                      ? 'h-9 bg-blue-700 shadow-sm'
                      : 'h-0 bg-transparent group-hover:h-4 group-hover:bg-slate-300'
                  }`}
                />
                <div
                  className={`p-2.5 rounded-2xl transition-all ${
                    active
                      ? 'bg-blue-700 text-white shadow-sm scale-110'
                      : 'bg-transparent group-hover:bg-white group-hover:shadow-sm'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <span className={`studio-sidebar-tab-label text-[10px] font-bold uppercase tracking-wide transition-colors ${
                  active ? 'text-slate-900' : 'text-slate-700 group-hover:text-slate-900'
                }`}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>}

        {/* Sidebar Controls.
            Desktop: always visible at w-80 on the left.
            Mobile: becomes a slide-up sheet — hidden when `mobileSheetOpen` is false,
            slides up from bottom when true. */}
        {/* Mobile backdrop — tap to dismiss */}
        {mobileSheetOpen && (
          <div
            className="md:hidden fixed inset-0 bg-black/40 z-40 animate-[fadeIn_180ms_ease-out]"
            onClick={() => setMobileSheetOpen(false)}
          />
        )}
        <div
          className={`
            bg-white border-r border-slate-200 overflow-y-auto p-4 md:p-5 z-50
            md:relative md:w-80 md:translate-y-0 md:max-h-none md:min-h-0
            fixed bottom-0 left-0 right-0 max-h-[75vh] rounded-t-3xl shadow-2xl
            transition-transform duration-300 ease-out
            ${mobileSheetOpen ? 'translate-y-0' : 'translate-y-full md:translate-y-0'}
          `}
        >
          {/* Mobile drag handle + close */}
          <div className="md:hidden flex items-center justify-between mb-4 -mt-2">
            <div className="w-12 h-1 rounded-full bg-slate-300 mx-auto" />
            <button
              onClick={() => setMobileSheetOpen(false)}
              className="absolute right-4 top-3 w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"
              aria-label="Close panel"
            >
              ×
            </button>
          </div>
          {activeStudioStep === 'create' && (
            <StudioCard className="studio-step-helper mb-4 p-3 shadow-none" aria-label="Create step guidance">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                {activeSidebarTab === 'text' ? 'Design your product' : activeSidebarTab === 'image' ? 'Add artwork' : activeSidebarTab === 'ai' ? 'AI design tools' : 'Product options'}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {activeSidebarTab === 'text' ? 'Start with a template or add text, then adjust it on the product preview.' : activeSidebarTab === 'image' ? 'Upload or choose artwork and check that it is ready to print.' : activeSidebarTab === 'ai' ? 'Create an AI design when you are ready. Sign-in is requested only when you start using AI.' : 'Choose product colors, materials, print options, and quantity.'}
              </p>
            </StudioCard>
          )}
          {activeStudioStep === 'review' && (
            <section className="studio-step-panel space-y-4" aria-labelledby="studio-review-title">
              <div>
                <h2 id="studio-review-title" className="text-lg font-bold text-slate-900">Review your design</h2>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">Check the artwork and print readiness before continuing. Select a layer on the preview to make adjustments.</p>
              </div>
              {designElements.length > 0 ? (
                <DesignQualityPanel issues={qualityIssues} hasDesign={designElements.some((element) => !element.hidden)} checking={qualityCheckLoading} />
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">No design layers yet. You can still order a plain product, or return to Create to add artwork.</div>
              )}
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-slate-600">Design elements</span>
                  <strong className="text-sm text-slate-900">{designElements.length}</strong>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
                  <span className="text-sm text-slate-600">Estimated total</span>
                  <strong className="text-base text-slate-900">{formatPeso(Number(totalPrice))}</strong>
                </div>
              </div>
              <button type="button" onClick={() => { setActiveStudioStep('cart'); setLayersOpen(false); }} className="studio-step-primary w-full">Continue to Add to cart</button>
              <button type="button" onClick={() => { setActiveStudioStep('create'); setActiveSidebarTab('image'); }} className="studio-step-secondary w-full">Back to Create</button>
            </section>
          )}
          {activeStudioStep === 'cart' && (
            <section className="studio-step-panel space-y-4" aria-labelledby="studio-cart-title">
              <div>
                <h2 id="studio-cart-title" className="text-lg font-bold text-slate-900">Add to cart</h2>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">Confirm the quantity and estimated total. Your custom preview will be included with the cart item.</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{product?.name || 'Custom product'}</h3>
                    <p className="mt-1 text-xs text-slate-500">{product?.category || 'Product'} · Customized preview</p>
                  </div>
                  <strong className="text-sm text-slate-900">{formatPeso(Number(totalPrice))}</strong>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
                  <label htmlFor="studio-order-quantity" className="text-sm font-medium text-slate-700">Quantity</label>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setQuantity(Math.max(1, quantity - 1))} className="studio-quantity-button" aria-label="Decrease quantity">−</button>
                    <input id="studio-order-quantity" type="number" min="1" value={quantity} onChange={(event) => setQuantity(Math.max(1, Number(event.target.value)))} className="studio-quantity-input" />
                    <button type="button" onClick={() => setQuantity(quantity + 1)} className="studio-quantity-button" aria-label="Increase quantity">+</button>
                  </div>
                </div>
              </div>
              {checkoutBlocked && <p className="rounded-lg bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">Some artwork needs attention before it can be ordered. Review the print checks to continue.</p>}
              <button type="button" onClick={handleAddToCart} disabled={Boolean(user) && checkoutBlocked} className="studio-step-primary w-full">
                {!user ? 'Sign in to place order' : justAdded ? 'Added to cart' : 'Add to cart'}
              </button>
              <button type="button" onClick={() => { setActiveStudioStep('review'); setLayersOpen(false); }} className="studio-step-secondary w-full">Back to Review</button>
            </section>
          )}
          {activeStudioStep === 'create' && activeSidebarTab === 'text' && (
            <div className="space-y-4 animate-in fade-in slide-in-from-left-2 duration-300">
              <div className="studio-starter-actions rounded-2xl border border-slate-200 bg-white p-3">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-600">Start designing</p>
                <div className="grid grid-cols-3 gap-2">
                  <button type="button" onClick={() => { setActiveDesignElement('text_1'); document.getElementById('studio-design-text')?.focus(); }} className="studio-starter-action">+ Add text</button>
                  <button type="button" onClick={() => setActiveSidebarTab('image')} className="studio-starter-action">Upload artwork</button>
                  <button type="button" onClick={() => document.getElementById('studio-design-templates')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="studio-starter-action">Browse templates</button>
                </div>
              </div>
              {/* Design Templates — one-click presets that wire font + color
                  + stroke + shadow + product color in a single bundle.
                  Lives at the top of the Text tab as the "I don't know where
                  to start" entry point. */}
              <div id="studio-design-templates"><TemplatesPanel
                activeTemplateId={activeTemplateId}
                activePreview={{
                  text: customization.text,
                  color: customization.color,
                  font: customization.font,
                  textScale: customization.textScale,
                  textLetterSpacing: customization.textLetterSpacing,
                  productColor: customization.productColor,
                  textStroke: customization.textStroke,
                  textStrokeColor: customization.textStrokeColor,
                  textShadowColor: customization.textShadowColor,
                  image: customization.image,
                  textPosition: customization.textPosition,
                  imagePosition: customization.imagePosition,
                }}
                productName={product?.name || ''}
                onApply={(t, templateId) => {
                  setActiveTemplateId(templateId);
                  setCustomization((prev) => ({ ...prev, ...t }));
                  setActiveDesignElement('text_1');
                  if (t.color) rememberColor(t.color);
                  if (t.productColor) rememberColor(t.productColor);
                  addToast('Template applied!', 'success');
                }}
              />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-3 block">Your Message</label>
                <Textarea
                  id="studio-design-text"
                  placeholder="Type something amazing..."
                  value={customization.text}
                  onChange={(e) => {
                    setCustomization({ ...customization, text: e.target.value });
                    setActiveDesignElement('text_1');
                  }}
                  className="min-h-[100px] text-sm border-slate-200 focus:ring-blue-500 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-2 block">Font Style</label>
                  <Select
                    options={fontOptions}
                    value={customization.font}
                    onChange={(e) => {
                      setCustomization({ ...customization, font: e.target.value });
                      setActiveDesignElement('text_1');
                    }}
                    className="text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-2 block">Size</label>
                  <input
                    type="number"
                    value={customization.textSize}
                    onChange={(e) => {
                      setCustomization({ ...customization, textSize: Number(e.target.value), textScale: Math.max(0.2, Number(e.target.value) / 24) });
                      setActiveDesignElement('text_1');
                    }}
                    className="w-full h-10 border border-slate-200 rounded-lg px-3 text-sm focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
              </div>

              {/* Weight + italic toggle — new. Without these, every text layer
                  rendered 'bold' regardless of font, which flattened Playfair
                  and the script faces. */}
              <div>
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-2 block">Weight & style</label>
                <div className="flex items-stretch gap-2">
                  <div className="flex-1 flex items-stretch rounded-lg border border-slate-200 overflow-hidden" role="group" aria-label="Font weight">
                    {(['normal','bold','black'] as const).map((weight) => {
                      const active = (customization.textWeight ?? 'bold') === weight;
                      return (
                        <button
                          key={weight}
                          type="button"
                          onClick={() => { setCustomization({ ...customization, textWeight: weight }); setActiveDesignElement('text_1'); }}
                          aria-pressed={active}
                          className={`flex-1 px-2 py-2 text-[11px] font-bold transition-colors ${active ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
                        >
                          {weight === 'normal' ? 'Rg' : weight === 'bold' ? 'Bd' : 'Blk'}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => { setCustomization({ ...customization, textItalic: !customization.textItalic }); setActiveDesignElement('text_1'); }}
                    aria-pressed={!!customization.textItalic}
                    title="Italic"
                    className={`px-3 rounded-lg border italic text-sm font-bold transition-colors ${customization.textItalic ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}
                  >
                    I
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-2 block">Color</label>
                  <div className="flex items-center gap-2 h-10 border border-slate-200 rounded-lg px-2">
                    <input
                      type="color"
                      value={customization.color}
                      onChange={(e) => {
                        setCustomization({ ...customization, color: e.target.value });
                        setActiveDesignElement('text_1');
                      }}
                      onBlur={(e) => rememberColor(e.target.value)}
                      className="w-6 h-6 rounded-md border-none cursor-pointer"
                    />
                    <span className="text-[10px] font-mono text-slate-500 uppercase">{customization.color}</span>
                  </div>
                  {/* Recently-used color swatches — persistent across sessions */}
                  {recentColors.length > 0 && (
                    <div className="mt-2">
                      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-1">Recent</p>
                      <div className="flex flex-wrap gap-1">
                        {recentColors.map((c) => (
                          <button
                            key={c}
                            onClick={() => {
                              setCustomization({ ...customization, color: c });
                              setActiveDesignElement('text_1');
                              rememberColor(c);
                            }}
                            className={`w-5 h-5 rounded-md border-2 transition-transform hover:scale-110 ${
                              customization.color.toLowerCase() === c.toLowerCase()
                                ? 'border-blue-600 ring-1 ring-blue-200'
                                : 'border-white shadow-sm'
                            }`}
                            style={{ backgroundColor: c }}
                            title={c}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-2 block">Rotation</label>
                  <input
                    type="range"
                    min="0"
                    max="360"
                    value={customization.textRotation}
                    onChange={(e) => {
                      setCustomization({ ...customization, textRotation: Number(e.target.value) });
                      setActiveDesignElement('text_1');
                    }}
                    className="w-full h-10 accent-blue-600"
                  />
                </div>
              </div>

              <details className="rounded-xl border border-slate-200 bg-white">
                <summary className="cursor-pointer list-none px-3 py-3 text-xs font-bold text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
                  Fine-tune position and text effects
                </summary>
                <div className="space-y-4 border-t border-slate-100 p-3">
              <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100">
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-4 block">Positioning</label>
                <div className="space-y-4">
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-[10px] text-slate-500 font-semibold tracking-wide">HORIZONTAL</span>
                      <span className="text-[10px] text-blue-600 font-bold">{customization.textPosition.x}%</span>
                    </div>
                    <input
                      type="range"
                      min="10"
                      max="90"
                      value={customization.textPosition.x}
                      onChange={(e) => setCustomization({ 
                        ...customization, 
                        textPosition: { ...customization.textPosition, x: Number(e.target.value) } 
                      })}
                      onMouseDown={() => setActiveDesignElement('text_1')}
                      className="w-full h-1.5 bg-slate-200 rounded-full appearance-none cursor-pointer accent-blue-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-[10px] text-slate-500 font-semibold tracking-wide">VERTICAL</span>
                      <span className="text-[10px] text-blue-600 font-bold">{customization.textPosition.y}%</span>
                    </div>
                    <input
                      type="range"
                      min="10"
                      max="90"
                      value={customization.textPosition.y}
                      onChange={(e) => setCustomization({ 
                        ...customization, 
                        textPosition: { ...customization.textPosition, y: Number(e.target.value) } 
                      })}
                      onMouseDown={() => setActiveDesignElement('text_1')}
                      className="w-full h-1.5 bg-slate-200 rounded-full appearance-none cursor-pointer accent-blue-600"
                    />
                  </div>
                </div>

                {/* Z-Position (Depth) Control */}
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-[10px] text-slate-500 font-semibold tracking-wide">SURFACE OFFSET</span>
                    <span className="text-[10px] text-blue-600 font-bold">{customization.textPosition.z}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="50"
                    value={customization.textPosition.z}
                    onChange={(e) => setCustomization({ 
                      ...customization, 
                      textPosition: { ...customization.textPosition, z: Number(e.target.value) } 
                    })}
                    onMouseDown={() => setActiveDesignElement('text_1')}
                    className="w-full h-1.5 bg-slate-200 rounded-full appearance-none cursor-pointer accent-purple-600"
                  />
                </div>

                {/* Scale Control */}
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-[10px] text-slate-500 font-semibold tracking-wide">SCALE</span>
                    <span className="text-[10px] text-blue-600 font-bold">{customization.textScale}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="2"
                    step="0.1"
                    value={customization.textScale}
                    onChange={(e) => setCustomization({
                      ...customization,
                      textScale: Number(e.target.value)
                    })}
                    onMouseDown={() => setActiveDesignElement('text_1')}
                    className="w-full h-1.5 bg-slate-200 rounded-full appearance-none cursor-pointer accent-green-600"
                  />
                </div>
              </div>

              {/* ─── Text effects: stroke, shadow, letter-spacing ─────── */}
              {customization.text && (
                <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100 space-y-4">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-fuchsia-600" />
                    <h3 className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Text Effects</h3>
                  </div>

                  {/* Stroke (outline) */}
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] text-slate-500 font-semibold tracking-wide">OUTLINE WIDTH</span>
                      <span className="text-[10px] text-fuchsia-600 font-bold">{customization.textStroke ?? 0}px</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="6"
                      step="0.5"
                      value={customization.textStroke ?? 0}
                      onChange={(e) => setCustomization({ ...customization, textStroke: Number(e.target.value) })}
                      onMouseDown={() => setActiveDesignElement('text_1')}
                      className="w-full h-1.5 bg-slate-200 rounded-full appearance-none cursor-pointer accent-fuchsia-600"
                    />
                  </div>

                  {/* Stroke color */}
                  {(customization.textStroke ?? 0) > 0 && (
                    <div>
                      <span className="text-[10px] text-slate-500 font-semibold tracking-wide block mb-1">OUTLINE COLOR</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={customization.textStrokeColor || '#ffffff'}
                          onChange={(e) => setCustomization({ ...customization, textStrokeColor: e.target.value })}
                          onBlur={(e) => rememberColor(e.target.value)}
                          className="w-10 h-10 rounded-lg border border-slate-200 cursor-pointer"
                        />
                        <input
                          type="text"
                          value={customization.textStrokeColor || '#ffffff'}
                          onChange={(e) => setCustomization({ ...customization, textStrokeColor: e.target.value })}
                          className="flex-1 px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono font-bold uppercase"
                        />
                      </div>
                      {recentColors.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {recentColors.map((c) => (
                            <button
                              key={c}
                              onClick={() => setCustomization({ ...customization, textStrokeColor: c })}
                              className="w-4 h-4 rounded border border-white shadow-sm hover:scale-110 transition-transform"
                              style={{ backgroundColor: c }}
                              title={c}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Drop shadow */}
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] text-slate-500 font-semibold tracking-wide">SHADOW BLUR</span>
                      <span className="text-[10px] text-fuchsia-600 font-bold">{customization.textShadow ?? 0}px</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="10"
                      step="0.5"
                      value={customization.textShadow ?? 0}
                      onChange={(e) => setCustomization({ ...customization, textShadow: Number(e.target.value) })}
                      onMouseDown={() => setActiveDesignElement('text_1')}
                      className="w-full h-1.5 bg-slate-200 rounded-full appearance-none cursor-pointer accent-fuchsia-600"
                    />
                  </div>

                  {/* Letter spacing */}
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] text-slate-500 font-semibold tracking-wide">LETTER SPACING</span>
                      <span className="text-[10px] text-fuchsia-600 font-bold">{customization.textLetterSpacing ?? 0}px</span>
                    </div>
                    <input
                      type="range"
                      min="-5"
                      max="20"
                      step="0.5"
                      value={customization.textLetterSpacing ?? 0}
                      onChange={(e) => setCustomization({ ...customization, textLetterSpacing: Number(e.target.value) })}
                      onMouseDown={() => setActiveDesignElement('text_1')}
                      className="w-full h-1.5 bg-slate-200 rounded-full appearance-none cursor-pointer accent-fuchsia-600"
                    />
                  </div>

                  {/* Preset chips for quick application */}
                  <div className="grid grid-cols-3 gap-1.5 pt-1">
                    <button
                      onClick={() => setCustomization({ ...customization, textStroke: 2, textStrokeColor: '#ffffff', textShadow: 4, textShadowColor: '#000000' })}
                      className="px-2 py-1.5 rounded-md text-[10px] font-bold text-slate-700 bg-white border border-slate-200 hover:border-fuchsia-300 transition"
                    >
                      Stadium
                    </button>
                    <button
                      onClick={() => setCustomization({ ...customization, textStroke: 0, textStrokeColor: '#ffffff', textShadow: 8, textShadowColor: '#000000' })}
                      className="px-2 py-1.5 rounded-md text-[10px] font-bold text-slate-700 bg-white border border-slate-200 hover:border-fuchsia-300 transition"
                    >
                      Soft
                    </button>
                    <button
                      onClick={() => setCustomization({ ...customization, textStroke: 0, textStrokeColor: '#ffffff', textShadow: 0, textShadowColor: '#000000', textLetterSpacing: 0 })}
                      className="px-2 py-1.5 rounded-md text-[10px] font-bold text-slate-700 bg-white border border-slate-200 hover:border-fuchsia-300 transition"
                    >
                      Clean
                    </button>
                  </div>
                </div>
              )}
                </div>
              </details>
            </div>
          )}

          {activeStudioStep === 'create' && activeSidebarTab === 'image' && (
            <div className="space-y-4 animate-in fade-in slide-in-from-left-2 duration-300">
              {/* Print-quality panel — always visible on the image tab so the
                  customer knows immediately if their upload is too small.
                  When the design is clean we show a green "Print-ready" tile. */}
              <DesignQualityPanel issues={qualityIssues} hasDesign={designElements.some((element) => !element.hidden)} checking={qualityCheckLoading} />

              {/* Sticker-mode hint banner — sets the expectation that
                  uploaded/AI images get their backgrounds removed
                  automatically. Sells the magic before they even act. */}
              <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-violet-50 via-fuchsia-50 to-pink-50 border border-fuchsia-200 p-3.5">
                <div className="absolute -top-6 -right-6 w-24 h-24 rounded-full bg-fuchsia-200/40 blur-2xl pointer-events-none" />
                <div className="relative flex items-start gap-2.5">
                  <div className="shrink-0 w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 via-fuchsia-600 to-pink-600 flex items-center justify-center text-white shadow-md shadow-fuchsia-200">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-black text-slate-900 leading-tight">Smart Sticker Mode</p>
                    <p className="text-[10px] text-slate-600 leading-snug mt-0.5">
                      Upload anything — we'll auto-remove white backgrounds so it lands clean. Use Refine for full control.
                    </p>
                  </div>
                </div>
              </div>

              {/* Quick Shapes — built-in library that renders to PNG and
                  applies like an uploaded image. One-click variety. */}
              <ShapesPanel
                initialColor={customization.color}
                onApply={(dataUrl) => {
                  setCustomization({ ...customization, image: dataUrl });
                  setActiveDesignElement('image_1');
                  rememberColor(customization.color);
                  addToast('Shape added — drag to position', 'success');
                }}
              />

              <FileUpload
                currentImage={customization.image}
                onUpload={async (url: string, thumbnailUrl: string) => {
                  // Auto-detect solid-colour backgrounds and convert to
                  // transparent sticker before applying. No-op if the image
                  // already has transparency or looks like a photo.
                  setCustomization({ ...customization, image: url });
                  setActiveDesignElement('image_1');
                  addToast('Design uploaded — analyzing…', 'success');
                  try {
                    const result = await autoStickerize(url);
                    if (result.changed) {
                      setCustomization((prev) => ({ ...prev, image: result.dataUrl }));
                      addToast('✨ Background auto-removed — looks like a sticker!', 'success');
                    }
                  } catch (err) {
                    // Auto-stickerize is best-effort; original upload still works.
                    console.warn('autoStickerize failed', err);
                  }
                }}
                onClear={() => {
                  setCustomization({ ...customization, image: '' });
                  setActiveDesignElement(activeDesignElement === 'image_1' ? null : activeDesignElement);
                }}
              />

              {customization.image && (
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Artwork Controls</h3>
                    <button
                      onClick={() => setCustomization({ ...customization, image: '' })}
                      className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Refine image — opens the in-browser image editor: bg
                      removal, crop, feather, color polish. The single most
                      important upload-quality lever. */}
                  <button
                    onClick={() => setRefineModalOpen(true)}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-black text-white bg-gradient-to-br from-violet-600 via-fuchsia-600 to-pink-600 hover:from-violet-700 hover:via-fuchsia-700 hover:to-pink-700 shadow-lg shadow-fuchsia-200 hover:shadow-xl transition-all hover:-translate-y-0.5"
                  >
                    <Wand2 className="w-4 h-4" />
                    Refine Image
                    <span className="ml-1 text-[9px] font-black bg-white/25 px-1.5 py-0.5 rounded-full uppercase tracking-wider">Sticker</span>
                  </button>
                  <div className="grid grid-cols-2 gap-2 -mt-3">
                    <button
                      onClick={() => setRefineModalOpen(true)}
                      className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-[10px] font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:border-violet-300 transition"
                    >
                      <Eraser className="w-3 h-3 text-violet-600" />
                      Remove BG
                    </button>
                    <button
                      onClick={() => setRefineModalOpen(true)}
                      className="inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-[10px] font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:border-blue-300 transition"
                    >
                      <CropIcon className="w-3 h-3 text-blue-600" />
                      Crop
                    </button>
                  </div>

                  <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100 space-y-4">
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-[10px] text-slate-500 font-semibold tracking-wide">HORIZONTAL</span>
                        <span className="text-[10px] text-blue-600 font-bold">{customization.imagePosition.x}%</span>
                      </div>
                      <input
                        type="range"
                        min="10"
                        max="90"
                        value={customization.imagePosition.x}
                        onChange={(e) => setCustomization({ 
                          ...customization, 
                          imagePosition: { ...customization.imagePosition, x: Number(e.target.value) } 
                        })}
                        onMouseDown={() => setActiveDesignElement('image_1')}
                        className="w-full h-1.5 bg-slate-200 rounded-full appearance-none cursor-pointer accent-blue-600"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between mb-1">
                        <span className="text-[10px] text-slate-500 font-semibold tracking-wide">VERTICAL</span>
                        <span className="text-[10px] text-blue-600 font-bold">{customization.imagePosition.y}%</span>
                      </div>
                      <input
                        type="range"
                        min="10"
                        max="90"
                        value={customization.imagePosition.y}
                        onChange={(e) => setCustomization({ 
                          ...customization, 
                          imagePosition: { ...customization.imagePosition, y: Number(e.target.value) } 
                        })}
                        onMouseDown={() => setActiveDesignElement('image_1')}
                        className="w-full h-1.5 bg-slate-200 rounded-full appearance-none cursor-pointer accent-blue-600"
                      />
                    </div>
                  </div>

                  {/* Z-Position (Depth) Control */}
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-[10px] text-slate-500 font-semibold tracking-wide">SURFACE OFFSET</span>
                      <span className="text-[10px] text-blue-600 font-bold">{customization.imagePosition.z}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="50"
                      value={customization.imagePosition.z}
                      onChange={(e) => setCustomization({ 
                        ...customization, 
                        imagePosition: { ...customization.imagePosition, z: Number(e.target.value) } 
                      })}
                      onMouseDown={() => setActiveDesignElement('image_1')}
                      className="w-full h-1.5 bg-slate-200 rounded-full appearance-none cursor-pointer accent-purple-600"
                    />
                  </div>

                  {/* Scale Control */}
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-[10px] text-slate-500 font-semibold tracking-wide">SCALE</span>
                      <span className="text-[10px] text-blue-600 font-bold">{customization.imageScale}x</span>
                    </div>
                    <input
                      type="range"
                      min="0.5"
                      max="2"
                      step="0.1"
                      value={customization.imageScale}
                      onChange={(e) => setCustomization({ 
                        ...customization, 
                        imageScale: Number(e.target.value) 
                      })}
                      onMouseDown={() => setActiveDesignElement('image_1')}
                      className="w-full h-1.5 bg-slate-200 rounded-full appearance-none cursor-pointer accent-green-600"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-[10px] text-slate-500 font-semibold tracking-wide">ROTATION</span>
                      <span className="text-[10px] text-blue-600 font-bold">{customization.imageRotation}°</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="360"
                      value={customization.imageRotation}
                      onChange={(e) => setCustomization({
                        ...customization,
                        imageRotation: Number(e.target.value)
                      })}
                      onMouseDown={() => setActiveDesignElement('image_1')}
                      className="w-full h-1.5 bg-slate-200 rounded-full appearance-none cursor-pointer accent-blue-600"
                    />
                  </div>

                  {/* Opacity */}
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-[10px] text-slate-500 font-semibold tracking-wide">OPACITY</span>
                      <span className="text-[10px] text-blue-600 font-bold">{Math.round((customization.imageOpacity ?? 1) * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0.1"
                      max="1"
                      step="0.05"
                      value={customization.imageOpacity ?? 1}
                      onChange={(e) => setCustomization({ ...customization, imageOpacity: Number(e.target.value) })}
                      onMouseDown={() => setActiveDesignElement('image_1')}
                      className="w-full h-1.5 bg-slate-200 rounded-full appearance-none cursor-pointer accent-blue-600"
                    />
                  </div>

                  {/* Mirror / Flip controls */}
                  <div>
                    <div className="text-[10px] text-slate-500 font-semibold tracking-wide mb-1.5">MIRROR</div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => setCustomization({ ...customization, imageFlipX: !customization.imageFlipX })}
                        className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border transition ${
                          customization.imageFlipX
                            ? 'bg-blue-50 border-blue-300 text-blue-700'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-blue-300'
                        }`}
                      >
                        <span style={{ display: 'inline-block', transform: 'scaleX(-1)' }}>↔</span>
                        Flip H
                      </button>
                      <button
                        onClick={() => setCustomization({ ...customization, imageFlipY: !customization.imageFlipY })}
                        className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border transition ${
                          customization.imageFlipY
                            ? 'bg-blue-50 border-blue-300 text-blue-700'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-blue-300'
                        }`}
                      >
                        <span style={{ display: 'inline-block', transform: 'rotate(90deg)' }}>↔</span>
                        Flip V
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeStudioStep === 'create' && activeSidebarTab === 'ai' && (
            <div className="animate-in fade-in slide-in-from-left-2 duration-300">
              <AIDesignAssistant
                productCategory={product?.category}
                onApply={async (dataUrl, meta) => {
                  // Apply the generated image as the decal. Switch to the
                  // Image tab so the user can position/scale it immediately.
                  setCustomization((prev) => ({ ...prev, image: dataUrl }));
                  setActiveDesignElement('image_1');
                  setActiveSidebarTab('image');
                  addToast(`AI design applied (${meta.style})`, 'success');
                  // Gemini almost always returns a solid white background.
                  // Run auto-stickerize so the decal lands transparent and
                  // sticker-shaped instead of as a square white tile.
                  try {
                    const result = await autoStickerize(dataUrl);
                    if (result.changed) {
                      setCustomization((prev) => ({ ...prev, image: result.dataUrl }));
                      addToast('✨ Background auto-removed', 'success');
                    }
                  } catch (err) {
                    console.warn('autoStickerize failed', err);
                  }
                }}
              />
            </div>
          )}

          {activeStudioStep === 'create' && activeSidebarTab === 'options' && (
            <div className="space-y-4 animate-in fade-in slide-in-from-left-2 duration-300">
              <div>
                <label className="text-sm font-bold text-slate-700 uppercase tracking-wider mb-3 block">Product Color</label>
                <div className="grid grid-cols-4 gap-2">
                  {(Array.isArray(product?.availableColors) && product.availableColors.length > 0
                    ? product.availableColors.map((c: any) => ({ name: c.name, value: c.hex }))
                    : [
                        { name: 'White', value: '#ffffff' },
                        { name: 'Black', value: '#1a1a1a' },
                        { name: 'Navy', value: '#1e3a5f' },
                        { name: 'Red', value: '#dc2626' },
                        { name: 'Blue', value: '#2563eb' },
                        { name: 'Green', value: '#16a34a' },
                        { name: 'Yellow', value: '#facc15' },
                        { name: 'Pink', value: '#ec4899' },
                      ]
                  ).map((c) => (
                    <button
                      key={c.value}
                      onClick={() => setCustomization({ ...customization, productColor: c.value })}
                      className={`h-12 rounded-xl border-2 transition-all flex flex-col items-center justify-center gap-1 ${
                        customization.productColor === c.value
                          ? 'border-blue-600 ring-2 ring-blue-200 shadow-lg'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                      style={{ backgroundColor: c.value }}
                      title={c.name}
                    >
                      <span className={`text-[10px] font-bold ${c.value.toLowerCase() === '#ffffff' ? 'text-slate-700' : 'text-white/90'}`}>
                        {c.name}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="color"
                    value={customization.productColor || '#ffffff'}
                    onChange={(e) => setCustomization({ ...customization, productColor: e.target.value })}
                    onBlur={(e) => rememberColor(e.target.value)}
                    className="w-8 h-8 rounded-lg border border-slate-200 cursor-pointer"
                  />
                  <span className="text-xs font-mono text-slate-500 uppercase">{customization.productColor || '#ffffff'}</span>
                </div>
                {recentColors.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">Your recent colors</p>
                    <div className="flex flex-wrap gap-1.5">
                      {recentColors.map((c) => (
                        <button
                          key={c}
                          onClick={() => setCustomization({ ...customization, productColor: c })}
                          className={`w-6 h-6 rounded-md border-2 transition-transform hover:scale-110 ${
                            (customization.productColor || '').toLowerCase() === c.toLowerCase()
                              ? 'border-blue-600 ring-1 ring-blue-200'
                              : 'border-white shadow-sm'
                          }`}
                          style={{ backgroundColor: c }}
                          title={c}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Material finish — matte / satin / glossy / textured.
                  Moved out of the removed floating Customize panel so this
                  sidebar is the single place to shape the product. */}
              <div>
                <label className="text-sm font-bold text-slate-700 uppercase tracking-wider mb-3 block">Material finish</label>
                <div className="grid grid-cols-4 gap-2">
                  {(Object.keys(MATERIAL_FINISHES) as MaterialFinish[]).map((k) => (
                    <button
                      key={k}
                      onClick={() => setAppearanceSettings({ ...appearanceSettings, finish: k })}
                      className={`flex flex-col items-center gap-1 px-1 py-2 rounded-xl border-2 transition-all ${
                        appearanceSettings.finish === k
                          ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-100'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                      title={MATERIAL_FINISHES[k].label}
                    >
                      <span
                        className={`w-5 h-5 rounded-full ${
                          k === 'matte' ? 'bg-slate-300' :
                          k === 'satin' ? 'bg-gradient-to-br from-slate-200 to-slate-400' :
                          k === 'glossy' ? 'bg-gradient-to-br from-white to-slate-400 shadow-inner' :
                          'bg-[repeating-conic-gradient(from_0deg,_#cbd5e1_0deg_10deg,_#94a3b8_10deg_20deg)]'
                        }`}
                      />
                      <span className="text-[10px] font-bold text-slate-700">{MATERIAL_FINISHES[k].label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Pattern overlay — the one thing the removed Customize panel
                  did that nothing else covered. Live-previews through
                  `appearanceSettings.pattern` on the 3D canvas. */}
              <div>
                <label className="text-sm font-bold text-slate-700 uppercase tracking-wider mb-3 block">Pattern</label>
                <div className="grid grid-cols-5 gap-1.5">
                  {(Object.keys(PATTERN_LABELS) as PatternKind[]).map((k) => (
                    <button
                      key={k}
                      onClick={() => setAppearanceSettings({ ...appearanceSettings, pattern: k })}
                      className="flex flex-col items-center gap-0.5"
                      title={PATTERN_LABELS[k]}
                    >
                      <PatternThumbnail
                        kind={k}
                        base={customization.productColor || '#ffffff'}
                        accent={appearanceSettings.patternAccent || '#000000'}
                        selected={appearanceSettings.pattern === k}
                      />
                      <span
                        className={`text-[9px] font-semibold ${
                          appearanceSettings.pattern === k ? 'text-blue-600' : 'text-slate-500'
                        }`}
                      >
                        {k === 'none' ? 'Solid' : k === 'stripes-h' ? 'Horiz' : k === 'stripes-v' ? 'Vert' : k.charAt(0).toUpperCase() + k.slice(1)}
                      </span>
                    </button>
                  ))}
                </div>
                {appearanceSettings.pattern !== 'none' && (
                  <div className="mt-3 pt-3 border-t border-slate-100">
                    <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">Accent color</p>
                    <div className="flex gap-1.5 flex-wrap items-center">
                      {['#000000', '#ffffff', '#1e3a5f', '#dc2626', '#2563eb', '#16a34a'].map((hex) => (
                        <button
                          key={hex}
                          onClick={() => setAppearanceSettings({ ...appearanceSettings, patternAccent: hex })}
                          className={`w-7 h-7 rounded-lg transition-transform ${
                            appearanceSettings.patternAccent.toLowerCase() === hex.toLowerCase()
                              ? 'ring-2 ring-blue-600 ring-offset-1 scale-110'
                              : 'ring-1 ring-slate-200 hover:scale-110'
                          }`}
                          style={{ backgroundColor: hex }}
                          title={hex}
                        />
                      ))}
                      <input
                        type="color"
                        value={appearanceSettings.patternAccent || '#000000'}
                        onChange={(e) => setAppearanceSettings({ ...appearanceSettings, patternAccent: e.target.value })}
                        className="w-7 h-7 rounded cursor-pointer border border-slate-200"
                        title="Custom accent"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-3">
                  <label className="text-sm font-bold text-slate-700 uppercase tracking-wider">Product Size</label>
                  <button
                    onClick={() => setSizeGuideOpen(true)}
                    className="text-xs font-bold text-blue-600 hover:text-blue-700 hover:underline"
                  >
                    Size guide
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(Array.isArray(product?.sizes) && product.sizes.length > 0
                    ? product.sizes.map((s: any) => s.code)
                    : ['S', 'M', 'L', 'XL', 'XXL']
                  ).map((s: string) => (
                    <button
                      key={s}
                      onClick={() => setCustomization({ ...customization, size: s })}
                      className={`h-10 rounded-xl text-sm font-bold transition-all border-2 ${
                        customization.size === s
                          ? 'bg-blue-600 border-blue-600 text-white shadow-lg shadow-blue-200'
                          : 'bg-white border-slate-100 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {/* Fabric selector — only renders when the product offers fabric
                  variants (any wearable item seeded by seedFabrics.js). The
                  chosen fabric's `material` flows into ProductCustomizer3D
                  which re-tunes the mesh roughness / weave / sheen so the
                  customer literally sees the fabric they're paying for. */}
              {Array.isArray(product?.fabrics) && product.fabrics.length > 0 && (
                <div>
                  <div className="flex items-baseline justify-between mb-3">
                    <label className="text-sm font-bold text-slate-700 uppercase tracking-wider">Fabric</label>
                    <span className="text-[10px] text-slate-400 font-medium">Texture updates live</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {product.fabrics.map((f: any) => {
                      const active = customization.fabric === f.code;
                      return (
                        <button
                          key={f.code}
                          onClick={() => {
                            // Picking a fabric updates productCategory + valid printing
                            // method together so the picker downstream is always coherent.
                            const fabricCode = (f.code || '').toLowerCase();
                            const isPoly = fabricCode === 'polyester' || fabricCode === 'poly';
                            const isCotton = fabricCode === 'cotton';
                            const cat = isPoly ? 'polyester_wearable'
                              : isCotton ? 'cotton_shirt'
                              : customization.productCategory;
                            // Cotton has no sublimation option → snap to DTF when switching.
                            const method = (cat === 'cotton_shirt' && customization.printingMethod === 'sublimation') ? 'dtf' : customization.printingMethod;
                            setCustomization({ ...customization, fabric: f.code, productCategory: cat as any, printingMethod: method });
                          }}
                          className={`min-w-0 rounded-xl text-left transition-all border-2 p-2 ${
                            active
                              ? 'bg-blue-50 border-blue-700 text-slate-900 ring-2 ring-blue-100'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-blue-400'
                          }`}
                        >
                          {/* Tiny swatch — a CSS-only preview of the fabric so
                              the picker is recognizable even before the 3D
                              redraws. The full material lives in the model. */}
                          <span
                            className="mb-2 block h-12 w-full rounded-lg border border-slate-300 shadow-inner"
                            style={{ background: fabricSwatchCss(f.material || f.code) }}
                            aria-hidden
                          />
                          <span className="flex-1 min-w-0">
                            <span className="flex items-center justify-between gap-2">
                              <span className="text-sm font-bold">{f.label || f.code}</span>
                              {f.priceModifier ? (
                                <span className={`text-xs font-bold ${active ? 'text-blue-100' : 'text-slate-500'}`}>
                                  +₱{f.priceModifier}
                                </span>
                              ) : (
                                <span className={`text-[10px] font-bold uppercase tracking-wider ${active ? 'text-blue-100' : 'text-emerald-600'}`}>
                                  Included
                                </span>
                              )}
                            </span>
                            {f.description && (
                              <span className={`block text-xs mt-0.5 ${active ? 'text-blue-100/90' : 'text-slate-500'}`}>
                                {f.description}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-slate-100">
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-3 block">Order Quantity</label>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    className="w-10 h-10 rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min="1"
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
                    className="flex-1 h-10 border border-slate-200 rounded-xl text-center font-bold text-slate-700"
                  />
                  <button
                    onClick={() => setQuantity(quantity + 1)}
                    className="w-10 h-10 rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50"
                  >
                    +
                  </button>
                </div>
              </div>

              <section className="studio-price-breakdown rounded-xl border border-slate-200 bg-white p-3" aria-label="Live price breakdown">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">Live price</h3>
                  <span className="text-[11px] text-slate-500">{quantity} {quantity === 1 ? 'item' : 'items'}</span>
                </div>
                <dl className="space-y-1.5 text-xs">
                  <div className="flex justify-between gap-3"><dt className="text-slate-600">Base</dt><dd className="font-semibold text-slate-800">{formatPeso(baseSubtotal)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-slate-600">Fabric</dt><dd className="font-semibold text-slate-800">{formatPeso(fabricSubtotal)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-slate-600">Extras <span className="text-slate-500">(print / variant)</span></dt><dd className="font-semibold text-slate-800">{formatPeso(extrasSubtotal)}</dd></div>
                  <div className="flex justify-between gap-3" title="₱65 for the first visible design layer, then ₱35 per additional visible layer, per item"><dt className="text-slate-600">Design fee <span className="text-slate-500">({designLayerPricing.totalCount} layer{designLayerPricing.totalCount === 1 ? '' : 's'})</span></dt><dd className="font-semibold text-slate-800">{formatPeso(designSubtotal)}</dd></div>
                  <div className="mt-2 flex justify-between gap-3 border-t border-slate-200 pt-2 text-sm"><dt className="font-bold text-slate-900">Total</dt><dd className="font-black text-slate-950">{formatPeso(Number(totalPrice))}</dd></div>
                </dl>
              </section>

              {/* Panel revision #2 — shirt-type variants. Only rendered when
                  the inventory item exposes a shirtTypes array. Choosing one
                  records it on the customization payload so production knows
                  which silhouette to print. */}
              {Array.isArray(product?.shirtTypes) && product.shirtTypes.length > 0 && (
                <div>
                  <label className="text-sm font-bold text-slate-700 uppercase tracking-wider mb-3 block">Shirt Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    {product.shirtTypes.map((t: any) => (
                      <button
                        key={t.code}
                        onClick={() => setCustomization({ ...customization, shirtType: t.code })}
                        className={`p-3 rounded-xl text-sm font-bold transition-all border-2 text-left ${
                          customization.shirtType === t.code
                            ? 'bg-blue-600 border-blue-600 text-white shadow-lg shadow-blue-200'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-blue-400'
                        }`}
                      >
                        <div className="font-bold">{t.label || t.code}</div>
                        {t.priceModifier ? (
                          <div className={`text-xs mt-0.5 ${customization.shirtType === t.code ? 'text-blue-100' : 'text-slate-500'}`}>
                            +₱{t.priceModifier}
                          </div>
                        ) : null}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-3 block">Print Placement</label>
                <Select
                  options={placementOptions}
                  value={customization.placement}
                  onChange={(e) => setCustomization({ ...customization, placement: e.target.value })}
                  className="rounded-xl border-slate-200"
                />
              </div>

              {/* ── Printing method picker ─────────────────────────────────
                  Gated by fabric:  Cotton = DTF only
                                    Polyester = DTF or Sublimation
                                    Mug = Sublimation (auto)
                                    Tote = Standard (auto)
                  When two are available, show a compact DTF-vs-Sublimation
                  comparison panel so the customer picks knowingly. */}
              {(() => {
                const cat = customization.productCategory;
                // Available methods by product/fabric
                const methods = cat === 'mug' ? ['sublimation']
                  : cat === 'tote' ? ['standard']
                  : cat === 'polyester_wearable' ? ['dtf', 'sublimation']
                  : ['dtf'];
                if (methods.length === 1) {
                  // Locked — show as info, not a picker.
                  const m = methods[0];
                  const label = m === 'dtf' ? 'DTF Printing' : m === 'sublimation' ? 'Sublimation Printing' : 'Standard Print';
                  return (
                    <div className="rounded-xl bg-blue-50 border border-blue-200 px-3 py-2.5">
                      <p className="text-[10px] font-bold text-blue-700 uppercase tracking-wider">Printing method</p>
                      <p className="text-sm font-bold text-blue-900 mt-0.5">{label}</p>
                      <p className="text-[11px] text-blue-700/80 mt-0.5">
                        {cat === 'mug'  && 'Sublimation is the only supported process for mugs.'}
                        {cat === 'tote' && 'Standard print included with every tote bag.'}
                        {cat === 'cotton_shirt' && 'DTF (Direct-to-Film) is the only compatible method with cotton.'}
                      </p>
                    </div>
                  );
                }
                // Two-option picker (Polyester) + comparison panel
                return (
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-2 block">Printing method</label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['dtf','sublimation'] as const).map((m) => {
                        const active = customization.printingMethod === m;
                        return (
                          <button
                            key={m}
                            onClick={() => setCustomization({ ...customization, printingMethod: m })}
                            className={`p-3 rounded-xl text-left border-2 transition-all ${active
                              ? 'bg-blue-600 border-blue-600 text-white shadow-lg shadow-blue-200'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'}`}
                          >
                            <p className={`text-sm font-bold ${active ? 'text-white' : 'text-slate-900'}`}>{m === 'dtf' ? 'DTF Printing' : 'Sublimation'}</p>
                            <p className={`text-[10px] ${active ? 'text-white/85' : 'text-slate-500'}`}>{m === 'dtf' ? 'Direct-to-Film' : 'Heat-bonded into fabric'}</p>
                          </button>
                        );
                      })}
                    </div>
                    {/* Compact comparison — only shown when both methods are
                        truly available. Helps customers pick knowingly. */}
                    <div className="mt-3 rounded-xl bg-slate-50 border border-slate-200 overflow-hidden text-[11px]">
                      <div className="grid grid-cols-3 bg-slate-100 px-3 py-1.5 font-bold text-slate-700 uppercase tracking-wider text-[10px]">
                        <span></span><span>DTF</span><span>Sublimation</span>
                      </div>
                      {[
                        ['Compatible fabric', 'Cotton + Polyester', 'Polyester only'],
                        ['Print quality',     'Sharp, vibrant',     'Photo-realistic'],
                        ['Durability',        'Excellent',          'Excellent (fades less)'],
                        ['Color vibrancy',    'Bright (any color)', 'Brightest (light bases)'],
                        ['Print texture',     'Slight feel on top', 'Dyed into fabric — none'],
                        ['Best for',          'Logos, designs',     'All-over prints'],
                        ['Pricing',           'Same base',          'Same base'],
                      ].map(([row, dtf, sub], i) => (
                        <div key={i} className={`grid grid-cols-3 gap-2 px-3 py-1.5 ${i % 2 ? 'bg-white' : ''}`}>
                          <span className="font-semibold text-slate-700">{row}</span>
                          <span className="text-slate-600">{dtf}</span>
                          <span className="text-slate-600">{sub}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* ── Print size picker ────────────────────────────────────
                  Adds the print fee to base price per the rate card. */}
              <div>
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-2 block">Print size</label>
                <div className="grid grid-cols-4 gap-2">
                  {([
                    { code: 'logo' as const, label: 'Logo', fee: 65 },
                    { code: 'a4'   as const, label: 'A4',   fee: 85 },
                    { code: 'a3'   as const, label: 'A3',   fee: 130 },
                    { code: 'a2'   as const, label: 'A2',   fee: 150 },
                  ]).map((p) => {
                    const active = customization.printSize === p.code;
                    return (
                      <button
                        key={p.code}
                        onClick={() => setCustomization({ ...customization, printSize: p.code })}
                        className={`p-2 rounded-xl border-2 transition-all ${active
                          ? 'bg-blue-600 border-blue-600 text-white shadow-md shadow-blue-200'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'}`}
                      >
                        <p className={`text-xs font-bold ${active ? 'text-white' : 'text-slate-900'}`}>{p.label}</p>
                        <p className={`text-[10px] ${active ? 'text-white/80' : 'text-slate-500'}`}>+₱{p.fee}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

            </div>
          )}
        </div>

        {/* Main Canvas Area — full width on mobile, with bottom padding for the
            mobile tab bar; constrained next to sidebar on md+. */}
        <div
          ref={studioContainerRef}
          className="studio-preview-stage flex-1 relative flex items-center justify-center p-3 md:p-5 pb-16 md:pb-5 overflow-hidden"
        >
          {/* Flat neutral backdrop keeps white and colored products easy to see. */}
          {/* Pro Studio floating toolbar — environment, camera, showcase,
              history, save, layers, fullscreen. Lives on top of the 3D scene. */}
          <ProStudioToolbar
              environment={environment}
              setEnvironment={setEnvironment}
              cameraPreset={cameraPreset}
              // Clicking the same preset twice toggles back to free orbit —
              // intuitive way to release the camera without an explicit
              // "Free orbit" entry being the only way out.
              setCameraPreset={setCameraPreset}
              autoRotate={autoRotate}
              setAutoRotate={setAutoRotate}
              isFullscreen={isFullscreen}
              toggleFullscreen={toggleFullscreen}
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onSave={handleSave}
              isAuthenticated={isAuthenticated}
              onSignIn={requestSignInForDesigns}
              onLoad={handleLoad}
              savedSnapshots={isAuthenticated ? savedSnapshots : []}
              savedDesignsLoading={savedDesignsLoading}
              onDeleteSaved={handleDeleteSaved}
              layersOpen={layersOpen && designElements.length > 0}
              setLayersOpen={(open) => setLayersOpen(open && designElements.length > 0)}
              layerCount={designElements.length}
              onDownload={handleDownload}
              lastSavedAt={lastSavedAt}
              zoom={zoom}
              setZoom={setZoom}
              isPreview3D={isPreview3D}
              setIsPreview3D={setIsPreview3D}
              onReset={() => setResetConfirmOpen(true)}
              precisionMode={precisionMode}
              setPrecisionMode={setPrecisionMode}
              setProductView={setView}
              onTryOnBody={async () => {
                if (!isAuthenticated) { requestSignInForDesigns(); return; }
                // Grab the LARGEST canvas on the page — a small text-helper
                // canvas would otherwise produce a useless snapshot. Then wait
                // two animation frames so the latest decal / color / lighting
                // state is actually committed to the backbuffer before toDataURL.
                try {
                  const canvases = Array.from(document.querySelectorAll('canvas')) as HTMLCanvasElement[];
                  const target = canvases.length
                    ? canvases.reduce((biggest, c) => (c.width * c.height > biggest.width * biggest.height ? c : biggest))
                    : null;
                  if (target) {
                    await new Promise((r) => requestAnimationFrame(r));
                    await new Promise((r) => requestAnimationFrame(r));
                    setMockupSnapshot(target.toDataURL('image/png'));
                  }
                } catch (err) {
                  console.warn('Snapshot failed', err);
                }
                setMockupOpen(true);
              }}
              showAiTips={!!user}
              onAiTips={() => setCritiqueOpen(true)}
              onSnapshot={handleSnapshot}
              onShare={handleShareSnapshot}
            />

          {/* Layers panel — floats to the right when open */}
          {layersOpen && designElements.length > 0 && (
            <LayersPanel
              elements={designElements}
              activeId={activeDesignElement}
              onSelect={setActiveDesignElement}
              onChange={(els) => {
                handleDesignChange(els);
              }}
              onClose={() => setLayersOpen(false)}
              onRequestPlace={() => setPrecisionMode(true)}
              printWidthInches={printSpec.printWidthInches}
              view={view}
              onViewChange={setView}
            />
          )}

          <div className="studio-canvas-hint" role="note">
            <strong>{precisionMode ? 'Place mode is on' : '3D product preview'}</strong>
            <span>{precisionMode ? 'Click the product to anchor the selected layer. Open Layers for precise moves, size, and rotation.' : 'Select a layer and open Layers for precise controls. Drag its handles on the preview or turn on Place mode.'}</span>
          </div>

          <div className="absolute bottom-6 right-6 z-20">
            <StudioTooltip content="Keyboard shortcuts (?)">
              <button type="button" onClick={() => setShortcutsOpen(true)} className="w-10 h-10 rounded-full bg-white hover:bg-slate-50 border border-slate-300 shadow-md text-slate-800 text-base font-black" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts">?</button>
            </StudioTooltip>
          </div>

          {resetConfirmOpen && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-4" onClick={() => setResetConfirmOpen(false)}>
              <section role="dialog" aria-modal="true" aria-labelledby="reset-design-title" onClick={(event) => event.stopPropagation()} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
                <h2 id="reset-design-title" className="text-lg font-bold text-slate-950">Reset the preview?</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">Restore the default front view, preview zoom, and text/image placement? Your placed layers will remain on the product.</p>
                <div className="mt-6 flex justify-end gap-2">
                  <button type="button" onClick={() => setResetConfirmOpen(false)} className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50">Cancel</button>
                  <button type="button" onClick={() => {
                    // Full reset: text & artwork pose, zoom, camera, environment,
                    // appearance (so per-mesh paint and pattern clear too), and
                    // auto-rotate. The user asked to "reset the view" — anything
                    // left in place after is a bug.
                    setCustomization({
                      ...customization,
                      textPosition: { x: 50, y: 50, z: 0 },
                      imagePosition: { x: 50, y: 50, z: 0 },
                      textRotation: 0,
                      textSize: 24,
                      textScale: 1,
                      imageScale: 1,
                      textSurface: undefined,
                      imageSurface: undefined,
                      imageRotation: 0,
                      imageOpacity: 1,
                      imageFlipX: false,
                      imageFlipY: false,
                      textStroke: 0,
                      textShadow: 0,
                      textLetterSpacing: 0,
                      textWeight: 'bold',
                      textItalic: false,
                    });
                    setZoom(128);
                    setCameraPreset('front');
                    setView('front');
                    setAutoRotate(false);
                    setEnvironment('studio');
                    setAppearanceSettings(DEFAULT_PRODUCT_APPEARANCE);
                    setResetConfirmOpen(false);
                  }} className="rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-800">Reset view</button>
                </div>
              </section>
            </div>
          )}

          {/* Keyboard shortcuts popover */}
          {shortcutsOpen && (
            <div
              className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm"
              onClick={() => setShortcutsOpen(false)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="bg-white rounded-2xl shadow-2xl max-w-md w-full mx-4 overflow-hidden"
              >
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-gradient-to-br from-slate-50 to-blue-50/30">
                  <h3 className="font-black text-slate-900 tracking-tight">Keyboard Shortcuts</h3>
                  <button
                    onClick={() => setShortcutsOpen(false)}
                    className="text-slate-400 hover:text-slate-700 text-xl leading-none"
                  >
                    ×
                  </button>
                </div>
                <div className="p-5 space-y-3 text-sm">
                  {[
                    { keys: ['Ctrl', 'Z'], action: 'Undo last change' },
                    { keys: ['Ctrl', 'Y'], action: 'Redo' },
                    { keys: ['↑ ↓ ← →'], action: 'Nudge selected layer on the product' },
                    { keys: ['Shift', '↑ ↓ ← →'], action: 'Move the selected layer farther' },
                    { keys: ['+ / -'], action: 'Scale active element' },
                    { keys: ['R'], action: 'Rotate +15°' },
                    { keys: ['Shift', 'R'], action: 'Rotate -15°' },
                    { keys: ['F'], action: 'Toggle fullscreen' },
                    { keys: ['Delete'], action: 'Remove active layer' },
                  ].map((s, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-50 last:border-0">
                      <div className="flex items-center gap-1 flex-wrap">
                        {s.keys.map((k, j) => (
                          <kbd
                            key={j}
                            className="px-2 py-0.5 text-[10px] font-bold font-mono text-slate-700 bg-slate-100 border border-slate-200 rounded-md shadow-sm"
                          >
                            {k}
                          </kbd>
                        ))}
                      </div>
                      <span className="text-xs text-slate-600 font-semibold text-right">{s.action}</span>
                    </div>
                  ))}
                </div>
                <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 text-[10px] text-slate-500 leading-snug">
                  Position shortcuts work after a layer is placed. Shortcuts are ignored while editing a field.
                </div>
              </div>
            </div>
          )}

          {/* Product Canvas - 3D Preview Panel.
              Zoom is routed into the Three.js camera inside ProductCustomizer3D
              (see `zoom` prop) instead of CSS transform:scale on this wrapper.
              The old CSS approach drifted the canvas off-center because
              `transform-origin: center` resolved to stale pixel coordinates
              when the Layers panel changed the wrapper width. Centering is
              now layout-only and the product always stays in frame. */}
          <div
          className={`w-full h-full max-w-none max-h-none transition-all duration-300 ease-out flex items-center justify-center relative ${layersOpen && designElements.length > 0 ? 'md:w-[calc(100%-360px)] md:mr-[360px]' : ''}`}
          >
            {isPreview3D ? (
              <div className="studio-preview-frame w-full h-full min-h-[520px] relative">
                {(cameraPreset === null || cameraPreset === 'front' || cameraPreset === 'back') && (
                  <div className="studio-print-guide" aria-hidden="true" style={{ aspectRatio: `${printSpec.printWidthInches} / ${printSpec.printHeightInches}` }}>
                    <span>{printSpec.printAreaLabel} — max {printSpec.printWidthInches} × {printSpec.printHeightInches} in</span>
                  </div>
                )}
                <ErrorBoundary showErrorDetails>
                  <WebGLCheck>
                    <ProductCustomizer3D
                      // Concatenate every identifier we have so the type
                      // resolver can match against the most specific signal
                      // (name often contains "Hand Fan", "Tumbler", etc. even
                      // when the category is just "Accessories" / "Drinkware").
                      productType={[product?.type, product?.name, product?.category, product?.sku]
                        .filter(Boolean)
                        .join(' ') || 'default'}
                      productName={product?.name}
                      productColor={customization.productColor}
                      // Forward the picked fabric's material preset (e.g.
                      // 'cotton', 'drifit', 'linen') so the mesh re-tunes
                      // its roughness + weave bump to match. Falls through
                      // to whatever the productType resolves to when no
                      // fabric is picked yet.
                      fabricMaterial={pickedFabric?.material || ''}
                      view={view}
                      placement={customization.placement}
                      onDesignChange={handleDesignChange}
                      initialElements={designElements}
                      activeElement={activeDesignElement}
                      onActiveElementChange={setActiveDesignElement}
                      environment={environment}
                      cameraPreset={cameraPreset}
                      autoRotate={autoRotate}
                      placeOnClick={precisionMode}
                      appearanceSettings={appearanceSettings}
                      onAppearanceChange={(next) => {
                        if (studioReadyRef.current && !suppressHistoryRef.current) recordHistorySnapshot();
                        setAppearanceSettings(next);
                        if (studioReadyRef.current) setIsDirty(true);
                      }}
                      zoom={zoom}
                    />
                  </WebGLCheck>
                </ErrorBoundary>
              </div>
            ) : (
              <FlatProductPreview
                productName={product?.name || 'Custom Product'}
                productType={product?.type}
                category={product?.category}
                view={view}
                productColor={customization.productColor}
                text={customization.text}
                textColor={customization.color}
                font={customization.font}
                textSize={customization.textSize}
                textRotation={customization.textRotation}
                textPosition={customization.textPosition}
                textStroke={customization.textStroke}
                textStrokeColor={customization.textStrokeColor}
                textShadow={customization.textShadow}
                textShadowColor={customization.textShadowColor}
                textLetterSpacing={customization.textLetterSpacing}
                textSurface={customization.textSurface}
                image={customization.image}
                imagePosition={customization.imagePosition}
                imageScale={customization.imageScale}
                imageRotation={customization.imageRotation}
                imageOpacity={customization.imageOpacity}
                imageFlipX={customization.imageFlipX}
                imageFlipY={customization.imageFlipY}
                imageSurface={customization.imageSurface}
                designElements={designElements}
                activeDesignElement={activeDesignElement}
                onActiveDesignElementChange={setActiveDesignElement}
                onDesignElementsChange={handleDesignChange}
                pattern={appearanceSettings.pattern}
                patternAccent={appearanceSettings.patternAccent}
              />
            )}
          </div>

        {/* DesignControlPanelComplete removed — duplicated the left sidebar
            (Text/Image inputs). If a multi-element manager or icon library
            is needed later, re-add it as a popover triggered from the canvas
            toolbar to avoid duplication. */}
        </div>
      </div>

      {/* Mobile bottom tab bar — replaces the left rail on small screens.
          Tapping a tab opens the sidebar sheet for that section. */}
      {activeStudioStep === 'create' && <div className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-slate-200 shadow-[0_-2px_8px_rgba(0,0,0,0.04)]">
        <div className="flex items-center justify-around h-16 px-2">
          {([
            { key: 'text' as const, Icon: Type, label: 'Design' },
            { key: 'image' as const, Icon: ImageIcon, label: 'Artwork' },
            { key: 'ai' as const, Icon: Wand2, label: 'AI tools' },
            { key: 'options' as const, Icon: Settings2, label: 'Product' },
          ]).map(({ key, Icon, label }) => {
            const active = activeSidebarTab === key && mobileSheetOpen;
            return (
              <button
                key={key}
                onClick={() => {
                  setActiveSidebarTab(key);
                  setMobileSheetOpen(true);
                }}
                className={`studio-mobile-tab flex flex-col items-center justify-center gap-0.5 px-4 py-2 rounded-xl transition-colors ${
                  active ? 'text-blue-600' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="studio-mobile-tab-label text-[10px] font-semibold">{label}</span>
              </button>
            );
          })}
        </div>
      </div>}

      {/* AI Design Critique modal — captures the 3D canvas and asks Gemini Vision
          for 3 design tips. The snapshot is taken from the canvas ref so we
          send only the rendered preview, not any surrounding chrome. */}
      <AIDesignCritique
        isOpen={critiqueOpen}
        onClose={() => setCritiqueOpen(false)}
        onApplyTip={(category) => {
          const text = designElements.find((element) => element.type === 'text');
          if (!text) {
            addToast('Add a text layer first to apply this quick fix.', 'info');
            return;
          }
          const changes: Partial<DesignElement> = {};
          if (category === 'contrast' || category === 'color') {
            changes.color = (text.color || '').toLowerCase() === '#ffffff' ? '#111827' : '#ffffff';
            setCustomization((prev) => ({ ...prev, color: changes.color! }));
          } else if (category === 'size') {
            setCustomization((prev) => ({ ...prev, textSize: Math.min(96, Math.round(prev.textSize * 1.2)), textScale: Math.min(4, prev.textScale * 1.2) }));
            changes.scale = Math.min(4, text.scale * 1.2);
          } else if (category === 'style') {
            setCustomization((prev) => ({ ...prev, font: 'Arial' }));
            changes.font = 'Arial';
          } else if (category === 'placement' || category === 'composition') {
            changes.position = { ...text.position, x: 50, y: 50 };
          } else {
            addToast('This tip is guidance only. Use the editor controls to make the change.', 'info');
            return;
          }
          handleDesignChange(designElements.map((element) => element.id === text.id ? { ...element, ...changes } : element));
          addToast('Quick fix applied. You can undo it from the editor toolbar.', 'success');
        }}
        productName={product?.name}
        designContext={[
          customization.text && `text "${customization.text}"`,
          customization.image && 'an uploaded image',
          customization.productColor && `product color ${customization.productColor}`,
        ].filter(Boolean).join(', ')}
        captureSnapshot={async () => {
          // Find the largest visible <canvas> on the page — that's the R3F
          // render target. We can't rely on a specific ref because canvasRef
          // doesn't wrap the customizer. preserveDrawingBuffer is enabled on
          // the R3F canvas so toDataURL returns the actual pixels (not blank).
          const canvases = Array.from(document.querySelectorAll('canvas')) as HTMLCanvasElement[];
          if (canvases.length === 0) return null;
          // Pick the largest by area — text-tools sometimes draw to a tiny
          // helper canvas that would produce a useless snapshot.
          const target = canvases.reduce((biggest, c) => {
            const a = c.width * c.height;
            const b = biggest.width * biggest.height;
            return a > b ? c : biggest;
          });
          try {
            // Brief delay so any pending Three render commits to the buffer
            await new Promise((r) => requestAnimationFrame(r));
            return target.toDataURL('image/png');
          } catch (err) {
            console.warn('Snapshot failed:', err);
            return null;
          }
        }}
      />

      {/* AI Lifestyle Mockup modal — takes the canvas snapshot captured when
          the user clicked the button and asks Gemini to re-render it as a
          photo-realistic scene with the product in context. */}
      <AIMockupModal
        open={mockupOpen}
        onClose={() => setMockupOpen(false)}
        designImage={mockupSnapshot}
        productType={product?.category?.toLowerCase() || product?.type || 'shirt'}
        productName={product?.name}
      />

      {/* fadeIn keyframe for the mobile backdrop animation +
          slow-pulse for the studio backdrop blobs. */}
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes pulse-slow {
          0%, 100% { opacity: 0.85; transform: scale(1); }
          50%      { opacity: 1;    transform: scale(1.08); }
        }
        .animate-pulse-slow {
          animation: pulse-slow 9s ease-in-out infinite;
        }
      `}</style>

      <ImageRefineModal
        isOpen={refineModalOpen}
        onClose={() => setRefineModalOpen(false)}
        imageDataUrl={customization.image}
        onApply={(newUrl) => {
          setCustomization((prev) => ({ ...prev, image: newUrl }));
          addToast('Image refined and applied!', 'success');
        }}
      />

      <SizeGuideModal
        open={sizeGuideOpen}
        onClose={() => setSizeGuideOpen(false)}
        sizes={Array.isArray(product?.sizes) ? product.sizes : []}
        productName={product?.name}
        selectedCode={customization.size}
      />
    </div>
  );
}
