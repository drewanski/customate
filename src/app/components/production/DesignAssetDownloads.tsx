import React, { useMemo, useState } from 'react';
import { Download, FileJson, Image as ImageIcon, Type, Archive, FileImage } from 'lucide-react';
import {
  downloadDesignConfig,
  downloadDesignElement,
  downloadDesignElementRaster,
  downloadDesignElementSpecs,
  downloadDesignPreview,
  downloadProductionPrintSheet,
  downloadProductionPrintSheetPng,
  downloadDesignAssetBundle,
} from '../../utils/designAssets';
import { getPrintSpec } from '../../utils/printQuality';

export function DesignAssetDownloads({
  item,
  orderRef,
  itemIndex,
  defaultOpen = false,
}: {
  item: any;
  orderRef: string;
  itemIndex: number;
  defaultOpen?: boolean;
}) {
  const customization = item.customization || {};
  const designConfig = customization.designConfig || {};
  const productInfo = designConfig.product || {};
  const productKey = `${productInfo.productKey || ''} ${productInfo.category || ''} ${productInfo.name || ''} ${item.sku || ''} ${item.name || ''}`.toLowerCase();
  const printType = productKey.includes('shirt') ? 'shirt'
    : productKey.includes('jersey') ? 'jersey'
    : productKey.includes('mug') ? 'mug'
    : productKey.includes('tumbler') || productKey.includes('bottle') ? 'tumbler'
    : productKey.includes('mouse') || productKey.includes('pad') ? 'mousepad'
    : productKey.includes('fan') ? 'fan'
    : productKey.includes('tote') || productKey.includes('bag') || productKey.includes('purse') ? 'tote'
    : 'default';
  const printSpec = getPrintSpec(printType);
  const elements = useMemo(() => {
    const saved = Array.isArray(designConfig.designElements) ? designConfig.designElements : [];
    if (saved.length) return saved.map((element: any) =>
      element?.content === '__CUSTOMATE_PRIMARY_IMAGE__'
        ? { ...element, content: customization.image || '' }
        : element,
    );
    // Compatibility for older orders placed before editable layer snapshots
    // were added to the cart payload.
    const fallback = [];
    if (customization.text) fallback.push({ id: 'text', type: 'text', content: customization.text, color: customization.color, font: customization.font });
    if (customization.image) fallback.push({ id: 'image', type: 'image', content: customization.image });
    return fallback;
  }, [designConfig.designElements, customization.text, customization.color, customization.font, customization.image]);
  const availablePrintSides = Array.from(new Set(elements.filter((element: any) => !element.hidden).map((element: any) => {
    if (element.surface === 'wrap') return 'wrap';
    if (element.surface === 'back' || (!element.surface && Number(element.normal?.z) < -0.1)) return 'back';
    return 'front';
  }))) as Array<'front' | 'back' | 'wrap'>;
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const filePrefix = `order-${orderRef}-${item.sku || itemIndex + 1}`;

  if (elements.length === 0 && !customization.designConfig && !customization.previewImage) return null;

  const saveElement = async (element: any, index: number) => {
    const key = String(element.id || index);
    setBusy(key);
    setMessage('');
    try {
      await downloadDesignElement(element, `${filePrefix}-element-${index + 1}-${element.type || 'artwork'}`);
      setMessage(`Layer ${index + 1} original source downloaded.`);
    } catch (error: any) {
      setMessage(error?.message || 'Could not download this layer.');
    } finally {
      setBusy(null);
    }
  };

  const saveElementRaster = async (element: any, index: number) => {
    const key = `raster-${String(element.id || index)}`;
    setBusy(key);
    setMessage('');
    try {
      await downloadDesignElementRaster(
        element,
        `${filePrefix}-element-${index + 1}-${element.type || 'artwork'}-${printSpec.minDpi || 300}dpi`,
        printSpec.printWidthInches,
        printSpec.printHeightInches,
        printSpec.minDpi || 300,
      );
      setMessage(`Layer ${index + 1} rasterized at ${printSpec.minDpi || 300} DPI.`);
    } catch (error: any) {
      setMessage(error?.message || 'Could not rasterize this layer.');
    } finally {
      setBusy(null);
    }
  };

  const saveBundle = async () => {
    setBusy('bundle');
    setMessage('Packing the full asset bundle…');
    try {
      await downloadDesignAssetBundle(elements, customization, filePrefix, {
        printWidthInches: printSpec.printWidthInches,
        printHeightInches: printSpec.printHeightInches,
        previewImage: customization.previewImage,
        orderRef,
        itemName: item.name,
        itemSku: item.sku,
        dpi: printSpec.minDpi || 300,
      });
      setMessage('Complete asset bundle (.zip) downloaded — every layer in every format.');
    } catch (error: any) {
      setMessage(error?.message || 'Could not build the asset bundle.');
    } finally {
      setBusy(null);
    }
  };

  const savePrintSheetPng = async (side: 'front' | 'back' | 'wrap') => {
    setBusy(`sheet-png-${side}`);
    setMessage('');
    try {
      await downloadProductionPrintSheetPng(
        elements,
        filePrefix,
        side,
        printSpec.printWidthInches,
        printSpec.printHeightInches,
        printSpec.minDpi || 300,
      );
      setMessage(`${side[0].toUpperCase()}${side.slice(1)} print sheet PNG saved at ${printSpec.minDpi || 300} DPI.`);
    } catch (error: any) {
      setMessage(error?.message || 'Could not create the print sheet PNG.');
    } finally {
      setBusy(null);
    }
  };

  const savePreview = async () => {
    setBusy('preview');
    setMessage('');
    try {
      await downloadDesignPreview(customization.previewImage, filePrefix);
      setMessage('3D preview downloaded.');
    } catch (error: any) {
      setMessage(error?.message || 'Could not download the preview.');
    } finally {
      setBusy(null);
    }
  };

  const saveSpecs = (element: any, index: number) => {
    downloadDesignElementSpecs(element, `${filePrefix}-element-${index + 1}`, printSpec.printWidthInches, printSpec.printHeightInches);
    setMessage(`Element ${index + 1} placement and style downloaded.`);
  };

  const savePrintSheet = async (side: 'front' | 'back' | 'wrap') => {
    setBusy(`sheet-${side}`);
    setMessage('');
    try {
      await downloadProductionPrintSheet(elements, filePrefix, side, printSpec.printWidthInches, printSpec.printHeightInches);
      setMessage(`${side[0].toUpperCase()}${side.slice(1)} print sheet downloaded at ${printSpec.printWidthInches} × ${printSpec.printHeightInches} in.`);
    } catch (error: any) {
      setMessage(error?.message || 'Could not create the production print sheet.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <details open={defaultOpen} className="mx-3 mb-3 rounded-lg border border-blue-200 bg-blue-50/60">
      <summary className="cursor-pointer list-none px-3 py-2.5 text-xs font-bold text-blue-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
        <span className="inline-flex items-center gap-2">
          <Download className="h-4 w-4" />
          Production design files
          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] text-blue-800">
            {elements.length} layer{elements.length === 1 ? '' : 's'}
          </span>
        </span>
      </summary>
      <div className="space-y-3 border-t border-blue-100 p-3">
        {/* ── Primary action: one-click bundle ─────────────────────── */}
        <button
          type="button"
          onClick={saveBundle}
          disabled={!!busy || elements.length === 0}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-3 text-sm font-black text-white shadow-md shadow-blue-200 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-60"
        >
          <Archive className="h-4 w-4" />
          {busy === 'bundle' ? 'Packing archive…' : 'Download everything (ZIP)'}
        </button>
        <p className="text-[10px] leading-relaxed text-slate-600">
          One archive with every layer in <strong>original source</strong>, <strong>vector SVG</strong>, and
          <strong> {printSpec.minDpi || 300}-DPI PNG</strong>, plus print sheets, the 3D preview, specs JSON and a README.
          Use the per-layer buttons below if you only need one file.
        </p>

        {/* ── Print sheets (SVG + PNG per side) ────────────────────── */}
        {availablePrintSides.length > 0 && (
          <div className="rounded-lg border border-blue-200 bg-white p-2.5">
            <p className="text-[10px] font-black uppercase tracking-wider text-blue-900 mb-1.5">
              Print sheets ({printSpec.printWidthInches} × {printSpec.printHeightInches} in)
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {availablePrintSides.flatMap((side) => [
                <button
                  key={`svg-${side}`}
                  type="button"
                  onClick={() => savePrintSheet(side)}
                  disabled={!!busy}
                  className="inline-flex min-h-9 items-center justify-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 text-[11px] font-bold text-blue-900 hover:bg-blue-100 disabled:opacity-60"
                >
                  <Download className="h-3 w-3" />
                  {busy === `sheet-${side}` ? '…' : `${side[0].toUpperCase()}${side.slice(1)} SVG`}
                </button>,
                <button
                  key={`png-${side}`}
                  type="button"
                  onClick={() => savePrintSheetPng(side)}
                  disabled={!!busy}
                  className="inline-flex min-h-9 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                >
                  <FileImage className="h-3 w-3" />
                  {busy === `sheet-png-${side}` ? '…' : `${side[0].toUpperCase()}${side.slice(1)} PNG`}
                </button>,
              ])}
            </div>
          </div>
        )}
        {availablePrintSides.length === 0 && (
          <p className="text-[10px] text-amber-800">
            No visible artwork layers are available for a print sheet.
          </p>
        )}

        {/* ── 3D preview ───────────────────────────────────────────── */}
        {customization.previewImage && (
          <button
            type="button"
            onClick={savePreview}
            disabled={!!busy}
            className="inline-flex min-h-9 w-full items-center justify-center gap-2 rounded-md border border-blue-200 bg-white px-3 text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-60"
          >
            <ImageIcon className="h-4 w-4" />
            {busy === 'preview' ? 'Saving preview…' : 'Download 3D preview'}
          </button>
        )}

        {/* ── Per-layer rows: Source · Raster · Specs ──────────────── */}
        {elements.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[10px] font-black uppercase tracking-wider text-slate-600">
              Individual layers
            </p>
            {elements.map((element: any, index: number) => {
              const Icon = element.type === 'image' ? ImageIcon : Type;
              const label = element.type === 'text'
                ? `Text: ${String(element.content || '').slice(0, 36) || 'Untitled'}`
                : `${element.type === 'icon' ? 'Graphic' : 'Image'} layer ${index + 1}`;
              const key = String(element.id || index);
              const side = element.surface === 'wrap'
                ? 'wrap'
                : element.surface === 'back' || Number(element.normal?.z) < -0.1
                  ? 'back'
                  : 'front';
              return (
                <div
                  key={`${key}-${index}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-2"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-slate-800">
                    <Icon className="h-4 w-4 shrink-0 text-slate-500" />
                    <span className="min-w-0 truncate font-medium">
                      {label}
                      <span className="ml-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        · {side}
                      </span>
                      {element.placement ? (
                        <span className="ml-1 text-[10px] text-slate-500">· {element.placement}</span>
                      ) : null}
                    </span>
                    {element.hidden && (
                      <span className="shrink-0 text-[10px] font-bold text-slate-500">Hidden</span>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => saveElement(element, index)}
                      disabled={!!busy || element.hidden}
                      title={element.type === 'image' || element.type === 'icon'
                        ? 'Download the original uploaded source file (PNG/JPG/SVG — as submitted)'
                        : 'Download this text layer as a vector SVG'}
                      className="inline-flex min-h-9 items-center gap-1 rounded-md border border-blue-200 bg-white px-2 text-[11px] font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-60"
                    >
                      <Download className="h-3 w-3" />
                      {busy === key ? '…' : 'Source'}
                    </button>
                    <button
                      type="button"
                      onClick={() => saveElementRaster(element, index)}
                      disabled={!!busy || element.hidden}
                      title={`Flatten this layer to a ${printSpec.minDpi || 300}-DPI transparent PNG sized to the print area.`}
                      className="inline-flex min-h-9 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                    >
                      <FileImage className="h-3 w-3" />
                      {busy === `raster-${key}` ? '…' : 'PNG'}
                    </button>
                    <button
                      type="button"
                      onClick={() => saveSpecs(element, index)}
                      disabled={!!busy}
                      aria-label={`Download specifications for layer ${index + 1}`}
                      title="Placement, scale, rotation, colour as JSON."
                      className="inline-flex min-h-9 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                    >
                      <FileJson className="h-3 w-3" />
                      Specs
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── Editable design JSON (reimport) ──────────────────────── */}
        <button
          type="button"
          onClick={() =>
            downloadDesignConfig(
              { ...customization, designConfig: { ...designConfig, designElements: elements } },
              filePrefix,
            )
          }
          className="inline-flex min-h-9 w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50"
        >
          <FileJson className="h-4 w-4" />
          Download editable design (.json)
        </button>

        <p className="min-h-4 text-[11px] text-slate-600" aria-live="polite">
          {message}
        </p>
      </div>
    </details>
  );
}
