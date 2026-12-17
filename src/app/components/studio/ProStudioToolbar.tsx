import React, { useState } from 'react';
import {
  Sun,
  Maximize2,
  Minimize2,
  Undo2,
  Redo2,
  Save,
  Layers,
  ChevronDown,
  FolderOpen,
  Trash2,
  X,
  Download,
  CheckCircle2,
  ZoomIn,
  RotateCw,
  Sparkles,
  RotateCcw,
  Upload,
  ZoomOut,
  Move,
  ChevronUp,
} from 'lucide-react';
import {
  ENVIRONMENT_META,
  CAMERA_META,
  EnvironmentPreset,
  CameraPreset,
  ProductAppearanceSettings,
} from '../ProductCustomizer3D';

interface SavedSnapshot {
  _id?: string;
  savedAt: string;
  productName?: string;
  customization: any;
  designElements: any[];
  environment?: EnvironmentPreset;
  appearanceSettings?: ProductAppearanceSettings;
}

interface Props {
  environment: EnvironmentPreset;
  setEnvironment: (e: EnvironmentPreset) => void;
  cameraPreset: CameraPreset | null;
  setCameraPreset: (c: CameraPreset | null) => void;
  autoRotate: boolean;
  setAutoRotate: (v: boolean) => void;
  isFullscreen: boolean;
  toggleFullscreen: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  isAuthenticated: boolean;
  onSignIn: () => void;
  /** Load a previously saved snapshot back into the studio. */
  onLoad?: (snapshot: SavedSnapshot) => void;
  /** Saved designs available for this product. */
  savedSnapshots?: SavedSnapshot[];
  savedDesignsLoading?: boolean;
  /** Delete a saved snapshot (by savedAt). */
  onDeleteSaved?: (savedAt: string) => void;
  layersOpen: boolean;
  setLayersOpen: (v: boolean) => void;
  layerCount: number;
  zoom: number;
  setZoom: (value: number) => void;
  onTryOnBody: () => void;
  onReset: () => void;
  precisionMode: boolean;
  setPrecisionMode: (value: boolean) => void;
  setProductView: (view: 'front' | 'back') => void;
  onAiTips?: () => void;
  showAiTips?: boolean;
  onSnapshot?: () => void;
  onShare?: () => void;
  isPreview3D: boolean;
  setIsPreview3D: (value: boolean) => void;
  /** Triggered when admin clicks Download — captures the 3D canvas as PNG */
  onDownload?: () => void;
  /** Shows a small "saved X ago" indicator next to Save */
  lastSavedAt?: Date | null;
}

/**
 * Pro Studio toolbar — sits as a floating pill cluster on top of the 3D canvas.
 *
 * Groups:
 *   1. Lighting (environment preset dropdown)
 *   2. Camera (preset chips for Front / 3/4 / Side / Back / Top / Detail)
 *   3. Auto-rotate showcase toggle
 *   4. Undo / Redo
 *   5. Save / Layers
 *   6. Fullscreen
 *
 * All controls feed back into the parent CustomizationStudio state so the
 * 3D scene re-renders with the new look. No business logic here — pure UI.
 */
export function ProStudioToolbar(props: Props) {
  const [envOpen, setEnvOpen] = useState(false);
  const [loadOpen, setLoadOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const closeAll = () => { setEnvOpen(false); setLoadOpen(false); };

  const envMeta = ENVIRONMENT_META[props.environment];

  return (
    // Positioned on the LEFT side of the canvas. The existing Customize
    // appearance panel lives top-right and was being blocked by our
    // dropdowns — moving us to the left clears that conflict and we
    // sit alongside the Precision Mode button instead.
    /* Positioning (top/left/right/margin) is owned by
       .customization-studio .studio-floating-toolbar in studio-experience.css
       so Tailwind utilities don't fight the page CSS. */
    <div className={`studio-floating-toolbar ${minimized ? 'is-minimized' : ''} rounded-2xl border border-slate-300 bg-white/95 shadow-xl backdrop-blur-md`}>
      {minimized ? (
        <button type="button" onClick={() => setMinimized(false)} className="studio-toolbar-launcher" aria-label="Show studio tools" title="Show studio tools">
          <Sparkles className="h-4 w-4" />
        </button>
      ) : (
        <div className="studio-toolbar-heading">
          <div className="studio-toolbar-title">
            <span className="studio-toolbar-mark"><Sparkles className="h-4 w-4" /></span>
            <span><strong>Studio tools</strong><small>Shape your product preview</small></span>
          </div>
          <button type="button" onClick={() => { closeAll(); setMinimized(true); }} className="studio-toolbar-collapse" aria-label="Minimize studio tools" title="Minimize tools">
            <ChevronUp className="h-4 w-4" /><span>Minimize</span>
          </button>
        </div>
      )}
      {!minimized && <div className="studio-toolbar-content">
      <div className="flex items-center rounded-xl bg-slate-100 p-1" role="group" aria-label="Preview mode">
        <button type="button" onClick={() => props.setIsPreview3D(true)} aria-pressed={props.isPreview3D} className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${props.isPreview3D ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>3D</button>
        <button type="button" onClick={() => props.setIsPreview3D(false)} aria-pressed={!props.isPreview3D} className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${!props.isPreview3D ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>2D</button>
      </div>
      {props.isPreview3D && <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1" role="group" aria-label="Product view">
        {(['front', 'back', 'side'] as CameraPreset[]).map((preset) => <button key={preset} type="button" onClick={() => { props.setCameraPreset(preset); if (preset === 'front' || preset === 'back') props.setProductView(preset); }} aria-pressed={props.cameraPreset === preset} className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${props.cameraPreset === preset ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'}`}>{CAMERA_META[preset].label}</button>)}
      </div>}
      <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1" role="group" aria-label="Preview zoom">
        <button type="button" onClick={() => props.setZoom(Math.max(70, props.zoom - 10))} className="rounded-lg p-2 text-slate-700 hover:bg-slate-100" title="Zoom out" aria-label="Zoom out"><ZoomOut className="h-4 w-4" /></button>
        <ZoomIn className="h-4 w-4 text-slate-600" aria-hidden="true" />
        <input aria-label="Preview zoom" type="range" min="50" max="150" value={props.zoom} onChange={(event) => props.setZoom(Number(event.target.value))} className="w-20 accent-slate-900" />
        <span className="w-8 text-right text-[11px] font-semibold text-slate-700">{props.zoom}%</span>
        <button type="button" onClick={() => props.setZoom(Math.min(150, props.zoom + 10))} className="rounded-lg p-2 text-slate-700 hover:bg-slate-100" title="Zoom in" aria-label="Zoom in">+</button>
      </div>
      <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1" role="group" aria-label="Design history">
        <button type="button" onClick={props.onUndo} disabled={!props.canUndo} className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 disabled:opacity-40" title="Undo layer edit (Ctrl+Z)" aria-label="Undo layer edit"><Undo2 className="h-4 w-4" /></button>
        <button type="button" onClick={props.onRedo} disabled={!props.canRedo} className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 disabled:opacity-40" title="Redo layer edit (Ctrl+Y)" aria-label="Redo layer edit"><Redo2 className="h-4 w-4" /></button>
      </div>
      <button type="button" onClick={() => props.setAutoRotate(!props.autoRotate)} aria-pressed={props.autoRotate} className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${props.autoRotate ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-800 hover:bg-slate-50'}`} title={props.autoRotate ? 'Stop rotating preview' : 'Rotate product preview'}><RotateCw className="h-4 w-4" /><span>Rotate</span></button>
      <button type="button" onClick={() => props.setPrecisionMode(!props.precisionMode)} aria-pressed={props.precisionMode} className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${props.precisionMode ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'}`} title="Place a layer on the product"><Move className="h-4 w-4" /><span>Place mode</span></button>
      <button type="button" onClick={props.onTryOnBody} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-fuchsia-500 to-purple-600 px-3 py-2 text-xs font-black text-white shadow-lg shadow-fuchsia-200 hover:from-fuchsia-600 hover:to-purple-700" title="Generate a photo-realistic preview of your design on a real model or in a real setting"><Sparkles className="h-4 w-4" /><span>Lifestyle preview</span></button>
      <button type="button" onClick={props.onReset} className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50" title="Reset view with confirmation"><RotateCcw className="h-4 w-4" /><span>Reset view</span></button>
      {props.showAiTips && props.onAiTips && <button type="button" onClick={props.onAiTips} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50">AI tips</button>}
      {props.onSnapshot && <button type="button" onClick={props.onSnapshot} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50">Snapshot</button>}
      {props.onShare && <button type="button" onClick={props.onShare} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"><Upload className="h-4 w-4" /><span className="hidden lg:inline">Share</span></button>}
      {/* Lighting */}
      <div className="relative studio-toolbar-environment">
        <button
          onClick={() => { const next = !envOpen; closeAll(); setEnvOpen(next); }}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-white/90 backdrop-blur-md border border-slate-200 shadow-lg hover:bg-white transition"
          title="Lighting preset"
        >
          <Sun className="w-3.5 h-3.5 text-amber-500" />
          <span className="hidden md:inline">{envMeta.label}</span>
          <span className="md:hidden">{envMeta.emoji}</span>
          <ChevronDown className="w-3 h-3 opacity-60" />
        </button>
        {envOpen && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => setEnvOpen(false)} />
            <div className="absolute left-0 mt-1 w-44 rounded-2xl bg-white border border-slate-200 shadow-2xl z-40 overflow-hidden">
              {Object.entries(ENVIRONMENT_META).map(([id, meta]) => (
                <button
                  key={id}
                  onClick={() => { props.setEnvironment(id as EnvironmentPreset); setEnvOpen(false); }}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-xs text-left transition ${
                    id === props.environment ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-sm">{meta.emoji}</span>
                  <span>{meta.label}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Layers + Save */}
      <button
        onClick={() => props.setLayersOpen(!props.layersOpen)}
        className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold backdrop-blur-md border shadow-lg transition ${
          props.layersOpen
            ? 'bg-slate-900 text-white border-slate-900'
            : 'bg-white/90 border-slate-200 hover:bg-white'
        }`}
        title="Layers panel"
      >
        <Layers className="w-3.5 h-3.5" />
        <span className="hidden md:inline">Layers</span>
        {props.layerCount > 0 && (
          <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
            props.layersOpen ? 'bg-white/20' : 'bg-slate-100'
          }`}>
            {props.layerCount}
          </span>
        )}
      </button>
      <button
        onClick={props.isAuthenticated ? props.onSave : props.onSignIn}
        className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-white border border-emerald-500 shadow-lg hover:bg-emerald-600 transition"
        title={props.isAuthenticated ? 'Save design (Ctrl+S)' : 'Sign in to save designs'}
      >
        <Save className="w-3.5 h-3.5" />
        <span className="hidden md:inline">{props.isAuthenticated ? 'Save' : 'Sign in to save'}</span>
      </button>

      {/* Load saved designs */}
      <div className="relative">
        <button
          onClick={() => {
            if (!props.isAuthenticated) { props.onSignIn(); return; }
            const next = !loadOpen; closeAll(); setLoadOpen(next);
          }}
          disabled={props.isAuthenticated && (!props.savedSnapshots || (props.savedSnapshots.length === 0 && !props.savedDesignsLoading))}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-white/90 backdrop-blur-md border border-slate-200 shadow-lg hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed transition"
          title={!props.isAuthenticated ? 'Sign in to load saved designs' : 'Load saved design'}
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{!props.isAuthenticated ? 'Sign in to load' : props.savedDesignsLoading ? 'Loading…' : 'Load'}</span>
          {props.savedSnapshots && props.savedSnapshots.length > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-slate-100">
              {props.savedSnapshots.length}
            </span>
          )}
        </button>
        {props.isAuthenticated && loadOpen && props.savedSnapshots && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => setLoadOpen(false)} />
            <div className="absolute left-0 mt-1 w-72 max-h-96 overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-2xl z-40">
              <div className="p-3 border-b border-slate-100 flex items-center justify-between">
                <p className="text-xs font-bold text-slate-900">Saved designs</p>
                <button onClick={() => setLoadOpen(false)} className="text-slate-400 hover:text-slate-600">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="p-1">
                {props.savedSnapshots.length === 0 ? (
                  <p className="px-3 py-6 text-xs text-slate-500 italic text-center">No saved designs yet.</p>
                ) : (
                  props.savedSnapshots.map((snap) => (
                    <div key={snap.savedAt} className="flex items-start gap-2 p-2 rounded-lg hover:bg-slate-50">
                      <button
                        onClick={() => { props.onLoad?.(snap); setLoadOpen(false); }}
                        className="flex-1 text-left min-w-0"
                      >
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {snap.productName || 'Untitled design'}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {new Date(snap.savedAt).toLocaleString()}
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          {snap.designElements?.length || 0} layers
                          {snap.environment ? ` · ${snap.environment}` : ''}
                        </p>
                      </button>
                      <button
                        onClick={() => props.onDeleteSaved?.(snap.savedAt)}
                        className="p-1.5 rounded-md text-rose-600 hover:bg-rose-50 flex-shrink-0"
                        title="Delete"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Download as PNG */}
      {props.onDownload && (
        <button
          onClick={props.onDownload}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-white/90 backdrop-blur-md border border-slate-200 shadow-lg hover:bg-white transition"
          title="Download as PNG"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Download</span>
        </button>
      )}

      {/* Fullscreen */}
      <button
        onClick={props.toggleFullscreen}
        className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-white/90 backdrop-blur-md border border-slate-200 shadow-lg hover:bg-white transition"
        title={props.isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen (F)'}
      >
        {props.isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
      </button>

      {/* Last-saved indicator — only shown when there's been a save */}
      {props.lastSavedAt && (
        <div className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3" />
          <SavedAgo at={props.lastSavedAt} />
        </div>
      )}
      </div>}
    </div>
  );
}

/**
 * "saved Xm ago" chip — auto-refreshes every minute so the time stays current
 * without the parent having to track it.
 */
function SavedAgo({ at }: { at: Date }) {
  const [now, setNow] = useState(Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  const diff = Math.max(0, now - new Date(at).getTime());
  const m = Math.floor(diff / 60000);
  if (m < 1) return <span>just now</span>;
  if (m < 60) return <span>{m}m ago</span>;
  const h = Math.floor(m / 60);
  if (h < 24) return <span>{h}h ago</span>;
  return <span>{new Date(at).toLocaleDateString()}</span>;
}
