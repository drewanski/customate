import React from 'react';
import {
  Type as TypeIcon,
  Image as ImageIcon,
  Eye,
  EyeOff,
  Trash2,
  Copy,
  ChevronUp,
  ChevronDown,
  X,
  Layers,
  Plus,
  Lock,
  Unlock,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  Crosshair,
  Move,
  GripVertical,
} from 'lucide-react';
import { DesignElement } from '../../types/design';
import { nudgeDesignElementOnSurface } from '../../utils/designTransform';

interface Props {
  elements: DesignElement[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onChange: (elements: DesignElement[]) => void;
  onClose: () => void;
  onRequestPlace?: () => void;
  printWidthInches?: number;
  view?: 'front' | 'back';
  onViewChange?: (view: 'front' | 'back') => void;
}

/**
 * Layers panel — Photoshop-style stack of all design elements on the product.
 *
 * For each element:
 *   - Click anywhere to select it (highlights the decal in the 3D scene)
 *   - Eye toggles visibility (we set `hidden: true` on the element; the
 *     renderer is unchanged but reads this flag)
 *   - Copy duplicates the element with a small offset so it's clickable
 *   - Up/Down reorders (later items render on top, like CSS z-index)
 *   - Trash removes the element entirely
 *
 * Lives in the studio UI, not inside the 3D canvas, so it's interactive
 * with normal DOM events.
 */
export function LayersPanel({ elements, activeId, onSelect, onChange, onClose, onRequestPlace, printWidthInches = 10, view = 'front', onViewChange }: Props) {
  const [moveStep, setMoveStep] = React.useState(0.025);
  const [panelPosition, setPanelPosition] = React.useState<{ x: number; y: number } | null>(() => {
    try {
      const saved = localStorage.getItem('customate.studio.layers-panel-position');
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      return Number.isFinite(parsed?.x) && Number.isFinite(parsed?.y) ? parsed : null;
    } catch { return null; }
  });
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const dragOffsetRef = React.useRef<{ x: number; y: number } | null>(null);
  React.useEffect(() => {
    if (!panelPosition || !panelRef.current) return;
    const stage = panelRef.current.closest('.studio-preview-stage');
    if (!stage) return;
    const clampPosition = () => {
      if (!panelRef.current) return;
      const bounds = stage.getBoundingClientRect();
      const panel = panelRef.current.getBoundingClientRect();
      const next = {
        x: Math.max(8, Math.min(bounds.width - panel.width - 8, panelPosition.x)),
        y: Math.max(8, Math.min(bounds.height - panel.height - 8, panelPosition.y)),
      };
      if (next.x !== panelPosition.x || next.y !== panelPosition.y) setPanelPosition(next);
    };
    clampPosition();
    const observer = new ResizeObserver(clampPosition);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [panelPosition]);
  const activeLayer = elements.find((element) => element.id === activeId);
  const newLayerId = (type: 'text' | 'image') => `${type}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const updateActive = (patch: Partial<DesignElement>) => {
    if (!activeLayer) return;
    onChange(elements.map((element) => element.id === activeLayer.id ? { ...element, ...patch } : element));
  };

  const nudgeActive = (horizontal: number, vertical: number) => {
    if (!activeLayer || activeLayer.locked) return;
    const current = activeLayer.flatPosition || { x: 50, y: 50 };
    const stepPercent = moveStep * 125;
    const patch: Partial<DesignElement> = {
      flatPosition: {
        x: Math.max(0, Math.min(100, current.x + horizontal * stepPercent)),
        y: Math.max(0, Math.min(100, current.y - vertical * stepPercent)),
      },
      flatPositionRevision: Date.now() + Math.random(),
    };
    if (activeLayer.normal) {
      const moved = nudgeDesignElementOnSurface(activeLayer, horizontal, vertical, moveStep);
      patch.position = moved.position;
      patch.positionOrigin = moved.positionOrigin;
    }
    updateActive(patch);
  };

  const resetActive = () => {
    if (!activeLayer || activeLayer.locked) return;
    updateActive({
      flatPosition: { x: 50, y: 50 },
      flatPositionRevision: Date.now() + Math.random(),
      scale: 1,
      rotation: 0,
    });
  };

  const updateFlatPosition = (axis: 'x' | 'y', value: number) => {
    const current = activeLayer?.flatPosition || { x: 50, y: 50 };
    const next = Math.max(0, Math.min(100, value));
    updateActive({ flatPosition: { ...current, [axis]: next }, flatPositionRevision: Date.now() + Math.random() });
  };

  const setSurface = (surface: 'front' | 'back' | 'wrap') => {
    if (!activeLayer || activeLayer.locked) return;
    if (surface !== 'wrap') onViewChange?.(surface);
    updateActive({ surface, flatPositionRevision: Date.now() + Math.random() });
  };

  const move = (idx: number, dir: -1 | 1) => {
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= elements.length) return;
    const next = [...elements];
    [next[idx], next[newIdx]] = [next[newIdx], next[idx]];
    onChange(next);
  };

  const duplicate = (el: DesignElement) => {
    // 3D positions are in world-space (typically ±0.5 units). A small offset
    // makes the copy visible & clickable but keeps it adjacent to the original.
    // Z-offset slightly pushes it forward so it renders on top of the original.
    const copy: DesignElement = {
      ...el,
      id: newLayerId(el.type === 'text' ? 'text' : 'image'),
      surface: el.surface || view,
      flatPositionRevision: Date.now() + Math.random(),
      position: el.position
        ? {
            x: (el.position.x || 0) + 0.05,
            y: (el.position.y || 0) - 0.05,
            z: (el.position.z || 0) + 0.001,
          }
        : el.position,
    } as DesignElement;
    onChange([...elements, copy]);
    onSelect(copy.id);
  };

  const remove = (id: string) => {
    onChange(elements.filter((e) => e.id !== id));
  };

  const toggleVisible = (id: string) => {
    onChange(
      elements.map((e) =>
        e.id === id ? ({ ...e, hidden: !(e as any).hidden } as DesignElement) : e
      )
    );
  };

  const toggleLock = (id: string) => {
    onChange(
      elements.map((e) =>
        e.id === id ? ({ ...e, locked: !(e as any).locked } as DesignElement) : e
      )
    );
  };

  const addText = () => {
    const layer: DesignElement = {
      id: newLayerId('text'),
      type: 'text',
      content: 'New text',
      position: { x: 0, y: 0, z: 0 },
      flatPosition: { x: 50, y: 50 },
      surface: view,
      scale: 1,
      rotation: 0,
      color: '#000000',
      font: 'Arial',
      opacity: 1,
    };
    onChange([...elements, layer]);
    onSelect(layer.id);
  };

  // Upload picker for adding additional image layers. Each upload becomes
  // its own DesignElement, so users can stack a logo + accent graphic + a
  // photo without overwriting the sidebar's primary image_1 slot.
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const replaceFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const addImage = () => fileInputRef.current?.click();
  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) return;
      const layer: DesignElement = {
        id: newLayerId('image'),
        type: 'image',
        content: dataUrl,
        position: { x: 0, y: 0, z: 0 },
        flatPosition: { x: 50, y: 50 },
        surface: view,
        scale: 1,
        rotation: 0,
        color: '#000000',
        opacity: 1,
      };
      onChange([...elements, layer]);
      onSelect(layer.id);
    };
    reader.readAsDataURL(file);
    // Reset so the same file can be picked twice in a row
    e.target.value = '';
  };
  const handleReplaceFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeLayer || activeLayer.type !== 'image') return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) return;
      const image = new Image();
      image.onload = () => updateActive({ content: dataUrl, aspectRatio: image.width / Math.max(1, image.height) });
      image.onerror = () => updateActive({ content: dataUrl });
      image.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div
      ref={panelRef}
      className={`studio-layer-dock absolute z-30 flex h-[min(68vh,620px)] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl ${panelPosition ? 'is-positioned' : ''}`}
      style={panelPosition ? { left: panelPosition.x, top: panelPosition.y } : undefined}
      onPointerMove={(event) => {
        if (!dragOffsetRef.current || !panelRef.current) return;
        const stage = panelRef.current.closest('.studio-preview-stage');
        if (!stage) return;
        const bounds = stage.getBoundingClientRect();
        const panel = panelRef.current.getBoundingClientRect();
        const x = Math.max(8, Math.min(bounds.width - panel.width - 8, event.clientX - bounds.left - dragOffsetRef.current.x));
        const y = Math.max(8, Math.min(bounds.height - panel.height - 8, event.clientY - bounds.top - dragOffsetRef.current.y));
        setPanelPosition({ x, y });
      }}
      onPointerUp={() => {
        dragOffsetRef.current = null;
        if (panelPosition) { try { localStorage.setItem('customate.studio.layers-panel-position', JSON.stringify(panelPosition)); } catch { /* storage is optional */ } }
      }}
      onPointerCancel={() => { dragOffsetRef.current = null; }}
    >
      <div className="studio-layer-header flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
        <div className="studio-layer-drag-handle flex min-w-0 items-center gap-2" onPointerDown={(event) => {
          if (!panelRef.current) return;
          const panelRect = panelRef.current.getBoundingClientRect();
          const stage = panelRef.current.closest('.studio-preview-stage');
          if (!stage) return;
          const stageRect = stage.getBoundingClientRect();
          dragOffsetRef.current = { x: event.clientX - panelRect.left, y: event.clientY - panelRect.top };
          setPanelPosition({ x: panelRect.left - stageRect.left, y: panelRect.top - stageRect.top });
          event.currentTarget.setPointerCapture(event.pointerId);
          event.preventDefault();
        }} title="Drag to move layers panel">
          <GripVertical className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          <Layers className="w-4 h-4 shrink-0 text-slate-700" />
          <div className="min-w-0"><p className="text-sm font-bold text-slate-950">Your design layers</p><p className="text-[10px] text-slate-600">Drag this panel to move it ? select a layer to edit</p></div>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600">{elements.length}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button onClick={addText} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-bold text-blue-800 bg-blue-50 hover:bg-blue-100 transition" title="Add text layer"><Plus className="w-3 h-3" />Text</button>
          <button onClick={addImage} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-bold text-violet-800 bg-violet-50 hover:bg-violet-100 transition" title="Add image layer"><Plus className="w-3 h-3" />Image</button>
          <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFile} className="hidden" />
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800" title="Close layers panel" aria-label="Close layers panel"><X className="w-4 h-4" /></button>
        </div>
      </div>
      <div className="studio-layer-list max-h-48 shrink-0 space-y-1.5 overflow-y-auto border-b border-slate-200 bg-slate-50 p-3">
        {elements.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-xs text-slate-500 italic">
              No layers yet. Add text or upload an image to get started.
            </p>
          </div>
        ) : (
          // Render newest-on-top to match z-order in the 3D scene
          [...elements].reverse().map((el) => {
            const originalIdx = elements.findIndex((e) => e.id === el.id);
            const isActive = el.id === activeId;
            const isHidden = (el as any).hidden === true;
            const Icon = el.type === 'text' ? TypeIcon : ImageIcon;
            const labelText =
              el.type === 'text'
                ? (el.content || '').slice(0, 24) || 'Empty text'
                : 'Image decal';
            return (
              <div
                key={el.id}
                draggable={!isHidden && !el.locked}
                onDragStart={(event) => {
                  if (isHidden || el.locked) {
                    event.preventDefault();
                    return;
                  }
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('application/x-customate-layer', el.id);
                  event.dataTransfer.setData('text/plain', el.id);
                  onSelect(el.id);
                }}
                className={`flex items-center gap-2 rounded-xl border bg-white p-2 transition group ${
                  isActive
                    ? 'border-blue-500 ring-2 ring-blue-100'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                } ${isHidden ? 'opacity-50' : ''}`}
              >
                <button type="button" onClick={() => onSelect(el.id)} aria-pressed={isActive} aria-label={`Select ${el.type} layer ${labelText}`} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  {/* Thumbnail */}
                  <div className={`w-9 h-9 rounded-lg flex-shrink-0 flex items-center justify-center ${
                    el.type === 'text'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-500 overflow-hidden'
                  }`}>
                    {el.type === 'image' && el.content ? (
                      <img src={el.content} alt="" className="w-full h-full object-contain" />
                    ) : (
                      <Icon className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs font-bold truncate ${isHidden ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                      {labelText}
                    </p>
                    <p className="text-[10px] text-slate-500 capitalize">{el.type} · {el.surface || view}</p>
                  </div>
                  <Move className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                </button>

                <div className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => toggleVisible(el.id)}
                    className="studio-layer-icon-button"
                    title={isHidden ? 'Show' : 'Hide'}
                    aria-label={`${isHidden ? 'Show' : 'Hide'} ${labelText}`}
                  >
                    {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    onClick={() => duplicate(el)}
                    className="studio-layer-icon-button"
                    title="Duplicate"
                    aria-label={`Duplicate ${labelText}`}
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => move(originalIdx, 1)}
                    disabled={originalIdx === elements.length - 1}
                    className="studio-layer-icon-button disabled:opacity-30"
                    title="Move up (z-order)"
                    aria-label={`Move ${labelText} forward in layer order`}
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => move(originalIdx, -1)}
                    disabled={originalIdx === 0}
                    className="studio-layer-icon-button disabled:opacity-30"
                    title="Move down"
                    aria-label={`Move ${labelText} back in layer order`}
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => remove(el.id)}
                    className="studio-layer-icon-button text-rose-600 hover:bg-rose-50"
                    title="Delete"
                    aria-label={`Delete ${labelText}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {activeLayer && (
        <section className="studio-layer-controls flex min-h-0 flex-1 flex-col overflow-y-auto border-t border-slate-200 bg-white p-4" aria-label="Selected layer controls">
          <p className="mb-2 flex shrink-0 items-center gap-1.5 text-[10px] font-medium text-slate-500"><Crosshair className="h-3.5 w-3.5 text-blue-600" /> Drag near center guides to snap · Print max {printWidthInches} in</p>
          <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900">Position &amp; transform</p>
              <p className="truncate text-[11px] text-slate-600">{activeLayer.type === 'text' ? activeLayer.content || 'Text layer' : 'Image layer'}{activeLayer.locked ? ' · Locked' : ''}</p>
            </div>
            <div className="flex shrink-0 gap-1.5">
              <button type="button" onClick={() => toggleLock(activeLayer.id)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100" title={activeLayer.locked ? 'Unlock layer controls' : 'Lock layer controls'}>
                {activeLayer.locked ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}{activeLayer.locked ? 'Unlock' : 'Lock'}
              </button>
              <button type="button" onClick={resetActive} disabled={activeLayer.locked} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50" title="Center the layer and reset its size and rotation">
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            </div>
          </div>

          <div className="mb-3 shrink-0" role="group" aria-label="Artwork print surface">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">Print surface</p>
            <div className="grid grid-cols-3 rounded-xl bg-slate-100 p-1">
              {([
                { id: 'front', label: 'Front' },
                { id: 'back', label: 'Back' },
                { id: 'wrap', label: 'Wrap' },
              ] as const).map(({ id, label }) => {
                const selectedSurface = activeLayer.surface === 'wrap' ? 'wrap' : activeLayer.surface === 'back' || (!activeLayer.surface && view === 'back') ? 'back' : 'front';
                return <button key={id} type="button" onClick={() => setSurface(id)} disabled={!!activeLayer.locked} aria-pressed={selectedSurface === id} className={`min-h-8 rounded-lg px-2 text-[11px] font-bold transition ${selectedSurface === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'} disabled:opacity-50`} title={id === 'wrap' ? 'Show this artwork across the wrap surface' : `Assign artwork to the ${id} surface and rotate the product`}>{label}</button>;
              })}
            </div>
          </div>

          <div className="mb-3 grid grid-cols-2 gap-2">
            {(['x', 'y'] as const).map((axis) => (
              <label key={axis} className="block text-[11px] font-semibold uppercase text-slate-700">
                {axis} position (%)
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={(activeLayer.flatPosition?.[axis] ?? 50).toFixed(1)}
                  onChange={(event) => {
                    if (event.target.value !== '') updateFlatPosition(axis, Number(event.target.value));
                  }}
                  disabled={!!activeLayer.locked}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium normal-case text-slate-900 disabled:opacity-50"
                  aria-label={`Layer ${axis.toUpperCase()} position in print area percent`}
                />
              </label>
            ))}
          </div>
          <div className="mb-3 flex shrink-0 gap-1.5">
            <button type="button" onClick={() => updateFlatPosition('x', 50)} disabled={!!activeLayer.locked} className="flex-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Center X</button>
            <button type="button" onClick={() => updateFlatPosition('y', 50)} disabled={!!activeLayer.locked} className="flex-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Center Y</button>
            <button type="button" onClick={() => updateActive({ flatPosition: { x: 50, y: 50 }, flatPositionRevision: Date.now() + Math.random() })} disabled={!!activeLayer.locked} className="flex-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Center both</button>
          </div>

          {activeLayer.type === 'text' ? (
            <div className="mb-3 space-y-2">
              <label className="block text-[11px] font-semibold text-slate-700">
                Text content
                <textarea
                  value={activeLayer.content}
                  onChange={(event) => updateActive({ content: event.target.value })}
                  disabled={!!activeLayer.locked}
                  rows={2}
                  className="mt-1 w-full resize-y rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:opacity-50"
                  aria-label="Selected text layer content"
                />
              </label>
              <div className="grid grid-cols-[1fr_auto] items-end gap-2">
                <label className="block text-[11px] font-semibold text-slate-700">
                  Font
                  <select
                    value={activeLayer.font || 'Inter, Arial, sans-serif'}
                    onChange={(event) => updateActive({ font: event.target.value })}
                    disabled={!!activeLayer.locked}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 disabled:opacity-50"
                  >
                    {[
                      { value: 'Inter, Arial, sans-serif', label: 'Inter' },
                      { value: 'Arial, sans-serif', label: 'Arial' },
                      { value: 'Helvetica, Arial, sans-serif', label: 'Helvetica' },
                      { value: 'Montserrat, Arial, sans-serif', label: 'Montserrat' },
                      { value: '"Oswald", "Arial Narrow", sans-serif', label: 'Oswald' },
                      { value: '"Bebas Neue", Impact, sans-serif', label: 'Bebas Neue' },
                      { value: 'Impact, "Arial Black", sans-serif', label: 'Impact' },
                      { value: '"Anton", Impact, sans-serif', label: 'Anton' },
                      { value: '"Playfair Display", Georgia, serif', label: 'Playfair Display' },
                      { value: 'Georgia, "Times New Roman", serif', label: 'Georgia' },
                      { value: '"Times New Roman", Times, serif', label: 'Times New Roman' },
                      { value: '"Pacifico", "Brush Script MT", cursive', label: 'Pacifico' },
                      { value: '"Permanent Marker", "Comic Sans MS", cursive', label: 'Permanent Marker' },
                      { value: '"Courier New", Courier, monospace', label: 'Courier New' },
                      { value: '"JetBrains Mono", "Courier New", monospace', label: 'JetBrains Mono' },
                    ].map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="block text-[11px] font-semibold text-slate-700">
                  Color
                  <input type="color" value={activeLayer.color || '#000000'} onChange={(event) => updateActive({ color: event.target.value })} disabled={!!activeLayer.locked} className="mt-1 block h-9 w-12 cursor-pointer rounded-md border border-slate-300 bg-white p-1 disabled:opacity-50" aria-label="Text layer color" />
                </label>
              </div>
            </div>
          ) : (
            <div className="mb-3">
              <button type="button" onClick={() => replaceFileInputRef.current?.click()} disabled={!!activeLayer.locked} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50">
                Replace selected image
              </button>
              <input ref={replaceFileInputRef} type="file" accept="image/*" onChange={handleReplaceFile} className="hidden" />
            </div>
          )}

          {activeLayer ? (
            <>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-700">Move on surface</span>
                <div className="flex rounded-lg border border-slate-200 bg-white p-0.5" aria-label="Movement precision">
                  {[{ label: 'Fine', step: 0.008 }, { label: 'Normal', step: 0.025 }].map(({ label, step }) => (
                    <button key={label} type="button" onClick={() => setMoveStep(step)} aria-pressed={moveStep === step} className={`rounded-md px-2 py-1 text-[10px] font-semibold ${moveStep === step ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{label}</button>
                  ))}
                </div>
              </div>
              <div className="mb-3 flex items-center gap-2">
                <span className="grid flex-1 grid-cols-3 gap-1" aria-label="Nudge layer position">
                  <span />
                  <button type="button" onClick={() => nudgeActive(0, 1)} disabled={!!activeLayer.locked} aria-label="Move layer up" className="studio-nudge-button"><ArrowUp className="h-4 w-4" /></button>
                  <span />
                  <button type="button" onClick={() => nudgeActive(-1, 0)} disabled={!!activeLayer.locked} aria-label="Move layer left" className="studio-nudge-button"><ArrowLeft className="h-4 w-4" /></button>
                  <span className="flex items-center justify-center text-[10px] font-semibold text-slate-500"><Move className="h-3.5 w-3.5" /></span>
                  <button type="button" onClick={() => nudgeActive(1, 0)} disabled={!!activeLayer.locked} aria-label="Move layer right" className="studio-nudge-button"><ArrowRight className="h-4 w-4" /></button>
                  <span />
                  <button type="button" onClick={() => nudgeActive(0, -1)} disabled={!!activeLayer.locked} aria-label="Move layer down" className="studio-nudge-button"><ArrowDown className="h-4 w-4" /></button>
                  <span />
                </span>
                <button type="button" onClick={() => onRequestPlace?.()} disabled={!!activeLayer.locked || !onRequestPlace} className="flex min-h-11 flex-1 flex-col items-center justify-center gap-1 rounded-lg bg-slate-900 px-2 text-[11px] font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50" title="Turn on placement mode, then click a point on the product">
                  <Crosshair className="h-4 w-4" /> Place on product
                </button>
              </div>
            </>
          ) : null}

          <label className="mb-3 block">
            <span className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-700"><span>Artwork width</span><span>{Math.min(printWidthInches, Math.max(.1, activeLayer.scale * printWidthInches)).toFixed(1)} in</span></span>
            <input type="range" min="0.5" max={printWidthInches} step="0.1" value={Math.min(printWidthInches, Math.max(.5, activeLayer.scale * printWidthInches))} onChange={(event) => updateActive({ scale: Number(event.target.value) / printWidthInches })} disabled={!!activeLayer.locked} aria-label="Artwork print width in inches" className="w-full accent-slate-900 disabled:opacity-50" />
          </label>
          <label className="block">
            <span className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-700"><span>Rotation</span><span>{Math.round(activeLayer.rotation)}°</span></span>
            <input type="number" min="0" max="359" step="1" value={Math.round(activeLayer.rotation)} onChange={(event) => { if (event.target.value !== '') updateActive({ rotation: Math.max(0, Math.min(359, Number(event.target.value))) }); }} disabled={!!activeLayer.locked} aria-label="Layer rotation in degrees" className="mb-2 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 disabled:opacity-50" />
            <input type="range" min="0" max="359" step="1" value={((Math.round(activeLayer.rotation) % 360) + 360) % 360} onChange={(event) => updateActive({ rotation: Number(event.target.value) })} disabled={!!activeLayer.locked} aria-label="Layer rotation" className="w-full accent-slate-900 disabled:opacity-50" />
          </label>
          <label className="mt-3 block">
            <span className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-700"><span>Opacity</span><span>{Math.round((activeLayer.opacity ?? 1) * 100)}%</span></span>
            <input type="range" min="0.1" max="1" step="0.05" value={activeLayer.opacity ?? 1} onChange={(event) => updateActive({ opacity: Number(event.target.value) })} disabled={!!activeLayer.locked} aria-label="Layer opacity" className="w-full accent-slate-900 disabled:opacity-50" />
          </label>
          <p className="mt-2 text-[10px] leading-relaxed text-slate-600">You can also drag the selected layer’s handles on the preview. Arrow keys nudge it; Shift + arrows move farther.</p>
        </section>
      )}

      <div className="shrink-0 border-t border-slate-100 p-2 text-center text-[10px] text-slate-500">Drag a layer onto the product, then fine-tune its size and angle.</div>
    </div>
  );
}
