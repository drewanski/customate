import React, { useMemo, useState } from 'react';
import { Download, FileJson, Image as ImageIcon, Type } from 'lucide-react';
import { downloadDesignConfig, downloadDesignElement, downloadDesignElementSpecs, downloadDesignPreview, downloadProductionPrintSheet } from '../../utils/designAssets';
import { getPrintSpec } from '../../utils/printQuality';

export function DesignAssetDownloads({ item, orderRef, itemIndex }: { item: any; orderRef: string; itemIndex: number }) {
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
      setMessage(`Element ${index + 1} downloaded.`);
    } catch (error: any) {
      setMessage(error?.message || 'Could not download this element.');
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
    <details className="mx-3 mb-3 rounded-lg border border-blue-200 bg-blue-50/60">
      <summary className="cursor-pointer list-none px-3 py-2.5 text-xs font-bold text-blue-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
        <span className="inline-flex items-center gap-2">
          <Download className="h-4 w-4" />
          Production design files
          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] text-blue-800">{elements.length} element{elements.length === 1 ? '' : 's'}</span>
        </span>
      </summary>
      <div className="space-y-2 border-t border-blue-100 p-3">
        <p className="text-[11px] leading-relaxed text-slate-700">Download each artwork layer separately, or save the editable design data with placement and product settings.</p>
        <div className="grid grid-cols-2 gap-2">
          {availablePrintSides.map((side) => (
            <button key={side} type="button" onClick={() => savePrintSheet(side)} disabled={!!busy} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-blue-200 bg-white px-2 text-[11px] font-bold text-blue-900 hover:bg-blue-100 disabled:opacity-60">
              <Download className="h-3.5 w-3.5" />
              {busy === `sheet-${side}` ? 'Preparing…' : `${side === 'front' ? 'Front' : 'Back'} print SVG`}
            </button>
          ))}
        </div>
        {availablePrintSides.length === 0 && <p className="text-[10px] text-amber-800">No visible artwork layers are available for a print sheet.</p>}
        <p className="text-[10px] leading-relaxed text-slate-600">Transparent SVG artboards use the configured maximum print size ({printSpec.printWidthInches} × {printSpec.printHeightInches} in). Confirm the shop’s material and press settings before production.</p>
        {customization.previewImage && (
          <button
            type="button"
            onClick={savePreview}
            disabled={!!busy}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-md border border-blue-200 bg-white px-3 text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:cursor-wait disabled:opacity-60"
          >
            <ImageIcon className="h-4 w-4" />
            {busy === 'preview' ? 'Saving preview…' : 'Download 3D preview'}
          </button>
        )}
        {elements.map((element: any, index: number) => {
          const Icon = element.type === 'image' ? ImageIcon : Type;
          const label = element.type === 'text'
            ? `Text: ${String(element.content || '').slice(0, 36) || 'Untitled'}`
            : `${element.type === 'icon' ? 'Graphic' : 'Image'} layer ${index + 1}`;
          const key = String(element.id || index);
          return (
            <div key={`${key}-${index}`} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-2">
              <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-slate-800">
                <Icon className="h-4 w-4 shrink-0 text-slate-500" />
                <span className="min-w-0 truncate font-medium">{label}{element.surface ? ` · ${element.surface}` : ''}{element.placement ? ` · ${element.placement}` : ''}</span>
                {element.hidden && <span className="shrink-0 text-[10px] text-slate-500">Hidden</span>}
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button
                  type="button"
                  onClick={() => saveElement(element, index)}
                  disabled={!!busy}
                  className="inline-flex min-h-9 items-center gap-1 rounded-md border border-blue-200 bg-white px-2.5 text-[11px] font-bold text-blue-800 hover:bg-blue-100 disabled:cursor-wait disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  {busy === key ? 'Saving…' : 'Artwork'}
                </button>
                <button
                  type="button"
                  onClick={() => saveSpecs(element, index)}
                  disabled={!!busy}
                  aria-label={`Download specifications for element ${index + 1}`}
                  className="inline-flex min-h-9 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                >
                  <FileJson className="h-3.5 w-3.5" />
                  Specs
                </button>
              </div>
            </div>
          );
        })}
        <button
          type="button"
      onClick={() => downloadDesignConfig({
        ...customization,
        designConfig: { ...designConfig, designElements: elements },
      }, filePrefix)}
          className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800"
        >
          <FileJson className="h-4 w-4" />
          Download editable design data (.json)
        </button>
        <p className="min-h-4 text-[11px] text-slate-600" aria-live="polite">{message}</p>
      </div>
    </details>
  );
}
