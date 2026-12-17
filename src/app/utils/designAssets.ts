type DesignElementAsset = {
  id?: string;
  type?: string;
  content?: string;
  color?: string;
  font?: string;
  scale?: number;
  rotation?: number;
  opacity?: number;
  stroke?: number;
  strokeColor?: string;
  letterSpacing?: number;
  hidden?: boolean;
};

function safeName(value: string) {
  return value.normalize('NFKD').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'design';
}

function saveBlob(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1500);
}

function extensionFor(source: string, mime = '') {
  if (mime.includes('svg') || source.startsWith('data:image/svg')) return 'svg';
  if (mime.includes('jpeg') || /\.jpe?g(?:$|[?#])/i.test(source)) return 'jpg';
  if (mime.includes('webp') || /\.webp(?:$|[?#])/i.test(source)) return 'webp';
  if (mime.includes('gif') || /\.gif(?:$|[?#])/i.test(source)) return 'gif';
  return 'png';
}

async function downloadSource(source: string, filename: string) {
  if (source.startsWith('data:')) {
    const response = await fetch(source);
    saveBlob(await response.blob(), `${filename}.${extensionFor(source, response.headers.get('content-type') || '')}`);
    return;
  }
  const response = await fetch(source);
  if (!response.ok) throw new Error('This artwork file could not be downloaded.');
  saveBlob(await response.blob(), `${filename}.${extensionFor(source, response.headers.get('content-type') || '')}`);
}

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char] || char));
}

async function embedImage(source: string) {
  if (source.startsWith('data:image/')) return source;
  if (source.trimStart().startsWith('<svg')) {
    return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(source)))}`;
  }
  const response = await fetch(source);
  if (!response.ok) throw new Error('An image layer could not be included in the print sheet. Download that source layer separately.');
  const blob = await response.blob();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return `data:${blob.type || 'image/png'};base64,${btoa(binary)}`;
}

/** Creates a self-contained, physically sized SVG artboard for production. */
export async function downloadProductionPrintSheet(
  elements: DesignElementAsset[],
  filename: string,
  side: 'front' | 'back' | 'wrap',
  printWidthInches: number,
  printHeightInches: number,
) {
  const width = 1200;
  const height = Math.round(width * printHeightInches / printWidthInches);
  const printable = elements.filter((element: any) => {
    if (element.hidden) return false;
    const assignedSide = element.surface || (Number(element.normal?.z) < -0.1 ? 'back' : 'front');
    return side === 'wrap' ? assignedSide === 'wrap' : assignedSide === side;
  });
  if (!printable.length) throw new Error(`There are no visible layers assigned to the ${side} print sheet.`);

  const layers = await Promise.all(printable.map(async (element: any) => {
    const id = escapeXml(String(element.id || element.type || 'layer'));
    const x = (Math.max(0, Math.min(100, Number(element.flatPosition?.x ?? 50))) / 100) * width;
    const y = (Math.max(0, Math.min(100, Number(element.flatPosition?.y ?? 50))) / 100) * height;
    const scale = Math.min(1, Math.max(.05, Number(element.scale) || 1));
    const rotation = Number(element.rotation) || 0;
    const opacity = Math.max(0, Math.min(1, Number(element.opacity ?? 1)));
    if (element.type === 'image' || element.type === 'icon') {
      const src = String(element.content || '');
      if (!src) return '';
      const href = await embedImage(src);
      const aspect = Math.max(.1, Number(element.aspectRatio) || 1);
      const imageWidth = width * .82 * scale;
      const imageHeight = imageWidth / aspect;
      const flipX = element.flipX ? -1 : 1;
      const flipY = element.flipY ? -1 : 1;
      return `<image id="${id}" href="${href}" x="${x - imageWidth / 2}" y="${y - imageHeight / 2}" width="${imageWidth}" height="${imageHeight}" opacity="${opacity}" preserveAspectRatio="xMidYMid meet" transform="rotate(${rotation} ${x} ${y}) translate(${x} ${y}) scale(${flipX} ${flipY}) translate(${-x} ${-y})"/>`;
    }
    const content = String(element.content || '').split(/\r?\n/);
    const longestLine = Math.max(1, ...content.map((line) => line.length));
    const fontSize = (width * .82 * scale) / (longestLine * .58);
    const tspans = content.map((line, index) => `<tspan x="${x}" dy="${index ? '1.2em' : `${-(content.length - 1) * .6}em`}">${escapeXml(line)}</tspan>`).join('');
    const stroke = Number(element.stroke) > 0 ? ` stroke="${escapeXml(element.strokeColor || '#ffffff')}" stroke-width="${Math.min(40, Number(element.stroke) * 4)}" paint-order="stroke fill"` : '';
    return `<text id="${id}" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" font-family="${escapeXml(element.font || 'Arial, sans-serif')}" font-size="${fontSize}" font-weight="600" fill="${escapeXml(element.color || '#000000')}" opacity="${opacity}" letter-spacing="${Number(element.letterSpacing) || 0}" transform="rotate(${rotation} ${x} ${y})"${stroke}>${tspans}</text>`;
  }));

  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${printWidthInches}in" height="${printHeightInches}in" viewBox="0 0 ${width} ${height}"><title>CustoMate ${side} print sheet</title><desc>Transparent production artboard. Physical size: ${printWidthInches} by ${printHeightInches} inches. Verify printer and material settings before production.</desc>${layers.join('')}</svg>`;
  saveBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${safeName(filename)}-${side}-print-sheet.svg`);
}

function textElementSvg(element: DesignElementAsset) {
  const lines = String(element.content || '').split(/\r?\n/);
  const fontSize = Math.round(150 * Math.min(2.5, Math.max(0.35, Number(element.scale) || 1)));
  const lineHeight = fontSize * 1.2;
  const startY = 600 - ((lines.length - 1) * lineHeight) / 2;
  const text = lines.map((line, index) =>
    `<tspan x="600" y="${startY + index * lineHeight}">${escapeXml(line)}</tspan>`,
  ).join('');
  const stroke = Number(element.stroke) > 0
    ? ` stroke="${escapeXml(element.strokeColor || '#ffffff')}" stroke-width="${Math.min(40, Number(element.stroke) * 4)}" paint-order="stroke fill"`
    : '';
  const rotation = Number(element.rotation) || 0;
  const shadow = Number(element.shadow) > 0;
  const shadowDef = shadow
    ? `<defs><filter id="layer-shadow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur in="SourceAlpha" stdDeviation="${Math.min(20, Number(element.shadow))}"/><feOffset dx="0" dy="3" result="offsetblur"/><feFlood flood-color="${escapeXml((element as any).shadowColor || '#000000')}"/><feComposite in2="offsetblur" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`
    : '';
  const metadata = escapeXml(JSON.stringify(element));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200"><title>${escapeXml(element.id || 'Design text')}</title><metadata>${metadata}</metadata>${shadowDef}<text text-anchor="middle" dominant-baseline="central" font-family="${escapeXml(element.font || 'Arial, sans-serif')}" font-size="${fontSize}" font-weight="600" fill="${escapeXml(element.color || '#000000')}" opacity="${Math.min(1, Math.max(0, Number(element.opacity ?? 1)))}" letter-spacing="${Number(element.letterSpacing) || 0}" transform="rotate(${rotation} 600 600)"${shadow ? ' filter="url(#layer-shadow)"' : ''}${stroke}>${text}</text></svg>`;
}

export async function downloadDesignElement(element: DesignElementAsset, filename: string) {
  const base = safeName(filename);
  const content = String(element.content || '');
  if (!content) throw new Error('This design element has no downloadable content.');

  if (element.type === 'image' || element.type === 'icon') {
    if (/^(data:image\/|https?:\/\/|\/)/i.test(content)) {
      await downloadSource(content, base);
      return;
    }
    if (content.trimStart().startsWith('<svg')) {
      saveBlob(new Blob([content], { type: 'image/svg+xml;charset=utf-8' }), `${base}.svg`);
      return;
    }
  }

  saveBlob(new Blob([textElementSvg(element)], { type: 'image/svg+xml;charset=utf-8' }), `${base}.svg`);
}

export function downloadDesignElementSpecs(element: DesignElementAsset, filename: string, printWidthInches = 10, printHeightInches = 10) {
  const spec = {
    format: 'customate-design-layer-v1',
    exportedAt: new Date().toISOString(),
    printArea: { widthInches: printWidthInches, heightInches: printHeightInches },
    estimatedArtworkWidthInches: Math.round((Number(element.scale) || 1) * printWidthInches * 100) / 100,
    element,
  };
  saveBlob(new Blob([JSON.stringify(spec, null, 2)], { type: 'application/json;charset=utf-8' }), `${safeName(filename)}-layer-specs.json`);
}

export async function downloadDesignPreview(source: string, filename: string) {
  if (!source) throw new Error('No design preview was saved for this item.');
  await downloadSource(source, `${safeName(filename)}-3d-preview`);
}

export function downloadDesignConfig(customization: any, filename: string) {
  const designData = {
    format: 'customate-design-v1',
    exportedAt: new Date().toISOString(),
    customization,
  };
  saveBlob(new Blob([JSON.stringify(designData, null, 2)], { type: 'application/json;charset=utf-8' }), `${safeName(filename)}-editable-design.json`);
}

// ─── Raster PNG export at production DPI ──────────────────────────────
//
// Some print rigs can't open SVG cleanly (no font substitution, no colour
// profile) — staff want a flattened pixel-perfect PNG they can drop right
// onto the press. This function rasterizes a single layer to a PNG at
// the configured print DPI, inside a transparent artboard sized to the
// product's print area in inches.

const DEFAULT_PRINT_DPI = 300;

/**
 * Build the raw SVG string for ONE layer sized to the print area. Used
 * by both downloadDesignElement (fallback text route) and the raster
 * exporter below so the two formats stay in sync.
 */
function singleLayerSvg(
  element: DesignElementAsset,
  width: number,
  height: number,
  embedded?: string,
): string {
  const x = (Math.max(0, Math.min(100, Number((element as any).flatPosition?.x ?? 50))) / 100) * width;
  const y = (Math.max(0, Math.min(100, Number((element as any).flatPosition?.y ?? 50))) / 100) * height;
  const scale = Math.min(1, Math.max(.05, Number(element.scale) || 1));
  const rotation = Number(element.rotation) || 0;
  const opacity = Math.max(0, Math.min(1, Number(element.opacity ?? 1)));
  if (element.type === 'image' || element.type === 'icon') {
    const href = embedded || String(element.content || '');
    const aspect = Math.max(.1, Number((element as any).aspectRatio) || 1);
    const imageWidth = width * .82 * scale;
    const imageHeight = imageWidth / aspect;
    const flipX = (element as any).flipX ? -1 : 1;
    const flipY = (element as any).flipY ? -1 : 1;
    const inner = `<image href="${href}" x="${x - imageWidth / 2}" y="${y - imageHeight / 2}" width="${imageWidth}" height="${imageHeight}" opacity="${opacity}" preserveAspectRatio="xMidYMid meet" transform="rotate(${rotation} ${x} ${y}) translate(${x} ${y}) scale(${flipX} ${flipY}) translate(${-x} ${-y})"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${inner}</svg>`;
  }
  const content = String(element.content || '').split(/\r?\n/);
  const longestLine = Math.max(1, ...content.map((line) => line.length));
  const fontSize = (width * .82 * scale) / (longestLine * .58);
  const tspans = content.map((line, index) => `<tspan x="${x}" dy="${index ? '1.2em' : `${-(content.length - 1) * .6}em`}">${escapeXml(line)}</tspan>`).join('');
  const stroke = Number(element.stroke) > 0
    ? ` stroke="${escapeXml(element.strokeColor || '#ffffff')}" stroke-width="${Math.min(40, Number(element.stroke) * 4)}" paint-order="stroke fill"`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" font-family="${escapeXml(element.font || 'Arial, sans-serif')}" font-size="${fontSize}" font-weight="600" fill="${escapeXml(element.color || '#000000')}" opacity="${opacity}" letter-spacing="${Number(element.letterSpacing) || 0}" transform="rotate(${rotation} ${x} ${y})"${stroke}>${tspans}</text></svg>`;
}

/**
 * Rasterize an SVG string to a PNG blob at the given pixel size.
 * Uses a hidden canvas — all client-side, no server round-trip.
 */
async function rasterizeSvg(svg: string, pixelWidth: number, pixelHeight: number): Promise<Blob> {
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not render this layer to PNG.'));
      el.src = svgUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available in this browser.');
    ctx.drawImage(img, 0, 0, pixelWidth, pixelHeight);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Failed to encode PNG.'))),
        'image/png',
      );
    });
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

/**
 * Download a single design element as a flattened transparent PNG sized
 * to the product's print area at production DPI. Image layers embed
 * their source bitmap; text layers are rasterized from the SVG above.
 */
export async function downloadDesignElementRaster(
  element: DesignElementAsset,
  filename: string,
  printWidthInches = 10,
  printHeightInches = 10,
  dpi: number = DEFAULT_PRINT_DPI,
) {
  const base = safeName(filename);
  const content = String(element.content || '');
  if (!content) throw new Error('This design element has no downloadable content.');
  const pixelWidth = Math.round(printWidthInches * dpi);
  const pixelHeight = Math.round(printHeightInches * dpi);
  let svg: string;
  if (element.type === 'image' || element.type === 'icon') {
    const href = await embedImage(content);
    svg = singleLayerSvg(element, 1200, Math.round(1200 * printHeightInches / printWidthInches), href);
  } else {
    svg = singleLayerSvg(element, 1200, Math.round(1200 * printHeightInches / printWidthInches));
  }
  const png = await rasterizeSvg(svg, pixelWidth, pixelHeight);
  saveBlob(png, `${base}.png`);
}

/**
 * Build the SVG print sheet (the same one downloadProductionPrintSheet
 * saves) but as a Uint8Array, so a bulk-ZIP export can reuse it without
 * re-hitting the network. Returned string is already URL-safe UTF-8.
 */
async function buildPrintSheetSvg(
  elements: DesignElementAsset[],
  side: 'front' | 'back' | 'wrap',
  printWidthInches: number,
  printHeightInches: number,
): Promise<string> {
  const width = 1200;
  const height = Math.round(width * printHeightInches / printWidthInches);
  const printable = elements.filter((element: any) => {
    if (element.hidden) return false;
    const assignedSide = element.surface || (Number(element.normal?.z) < -0.1 ? 'back' : 'front');
    return side === 'wrap' ? assignedSide === 'wrap' : assignedSide === side;
  });
  if (!printable.length) return '';
  const layers = await Promise.all(printable.map(async (element: any) => {
    const id = escapeXml(String(element.id || element.type || 'layer'));
    const x = (Math.max(0, Math.min(100, Number(element.flatPosition?.x ?? 50))) / 100) * width;
    const y = (Math.max(0, Math.min(100, Number(element.flatPosition?.y ?? 50))) / 100) * height;
    const scale = Math.min(1, Math.max(.05, Number(element.scale) || 1));
    const rotation = Number(element.rotation) || 0;
    const opacity = Math.max(0, Math.min(1, Number(element.opacity ?? 1)));
    if (element.type === 'image' || element.type === 'icon') {
      const src = String(element.content || '');
      if (!src) return '';
      const href = await embedImage(src);
      const aspect = Math.max(.1, Number(element.aspectRatio) || 1);
      const imageWidth = width * .82 * scale;
      const imageHeight = imageWidth / aspect;
      const flipX = element.flipX ? -1 : 1;
      const flipY = element.flipY ? -1 : 1;
      return `<image id="${id}" href="${href}" x="${x - imageWidth / 2}" y="${y - imageHeight / 2}" width="${imageWidth}" height="${imageHeight}" opacity="${opacity}" preserveAspectRatio="xMidYMid meet" transform="rotate(${rotation} ${x} ${y}) translate(${x} ${y}) scale(${flipX} ${flipY}) translate(${-x} ${-y})"/>`;
    }
    const content = String(element.content || '').split(/\r?\n/);
    const longestLine = Math.max(1, ...content.map((line) => line.length));
    const fontSize = (width * .82 * scale) / (longestLine * .58);
    const tspans = content.map((line, index) => `<tspan x="${x}" dy="${index ? '1.2em' : `${-(content.length - 1) * .6}em`}">${escapeXml(line)}</tspan>`).join('');
    const stroke = Number(element.stroke) > 0 ? ` stroke="${escapeXml(element.strokeColor || '#ffffff')}" stroke-width="${Math.min(40, Number(element.stroke) * 4)}" paint-order="stroke fill"` : '';
    return `<text id="${id}" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" font-family="${escapeXml(element.font || 'Arial, sans-serif')}" font-size="${fontSize}" font-weight="600" fill="${escapeXml(element.color || '#000000')}" opacity="${opacity}" letter-spacing="${Number(element.letterSpacing) || 0}" transform="rotate(${rotation} ${x} ${y})"${stroke}>${tspans}</text>`;
  }));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${printWidthInches}in" height="${printHeightInches}in" viewBox="0 0 ${width} ${height}"><title>CustoMate ${side} print sheet</title><desc>Transparent production artboard. Physical size: ${printWidthInches} by ${printHeightInches} inches.</desc>${layers.join('')}</svg>`;
}

/**
 * Save the full print sheet as PNG at production DPI (not just SVG).
 */
export async function downloadProductionPrintSheetPng(
  elements: DesignElementAsset[],
  filename: string,
  side: 'front' | 'back' | 'wrap',
  printWidthInches: number,
  printHeightInches: number,
  dpi: number = DEFAULT_PRINT_DPI,
) {
  const svg = await buildPrintSheetSvg(elements, side, printWidthInches, printHeightInches);
  if (!svg) throw new Error(`There are no visible layers assigned to the ${side} print sheet.`);
  const pixelWidth = Math.round(printWidthInches * dpi);
  const pixelHeight = Math.round(printHeightInches * dpi);
  const png = await rasterizeSvg(svg, pixelWidth, pixelHeight);
  saveBlob(png, `${safeName(filename)}-${side}-print-sheet-${dpi}dpi.png`);
}

// ─── Bulk ZIP export ─────────────────────────────────────────────────
// One archive containing EVERY downloadable asset for an item so the
// staff isn't clicking through a dozen "save as" dialogs. Layout:
//
//   order-REF-SKU/
//     README.txt                — order info + print spec + layer index
//     editable-design.json      — the complete customization payload
//     3d-preview.png            — thumbnail the admin sees
//     print-sheets/
//       front.svg               — vector, scalable, transparent
//       front.png               — rasterized at print DPI
//       back.svg / back.png     — if a back side is used
//       wrap.svg / wrap.png     — if a wrap side is used
//     layers/
//       01-image-front.png      — original source for image layers
//       01-image-front.svg      — fallback vector copy
//       01-image-front-raster.png — flattened at print DPI
//       01-image-front-specs.json — placement + size + rotation
//       02-text-front.svg       — vector for text layers
//       02-text-front-raster.png — flattened at print DPI
//       02-text-front-specs.json
//       …
//
// The naming prefix (orderRef, item SKU, index, type, surface) means a
// shop can sort the archive by filename and the layers come out in
// print order already.

async function fetchSourceAsBytes(source: string): Promise<{ bytes: Uint8Array; ext: string }> {
  if (source.startsWith('data:')) {
    const response = await fetch(source);
    const blob = await response.blob();
    const ext = extensionFor(source, blob.type || '');
    return { bytes: new Uint8Array(await blob.arrayBuffer()), ext };
  }
  const response = await fetch(source);
  if (!response.ok) throw new Error('A layer source could not be fetched for bundling.');
  const blob = await response.blob();
  const ext = extensionFor(source, blob.type || '');
  return { bytes: new Uint8Array(await blob.arrayBuffer()), ext };
}

function surfaceOf(element: any): 'front' | 'back' | 'wrap' {
  if (element.surface === 'wrap') return 'wrap';
  if (element.surface === 'back' || (!element.surface && Number(element.normal?.z) < -0.1)) return 'back';
  return 'front';
}

/**
 * Bundle every asset for an item into a single ZIP download. Uses the
 * `fflate` library (already a transitive dependency; small, no deps)
 * for synchronous ZIP construction.
 */
export async function downloadDesignAssetBundle(
  elements: DesignElementAsset[],
  customization: any,
  filename: string,
  opts: {
    printWidthInches: number;
    printHeightInches: number;
    previewImage?: string;
    orderRef?: string;
    itemName?: string;
    itemSku?: string;
    dpi?: number;
  },
) {
  const { zipSync } = await import('fflate');
  const base = safeName(filename);
  const dpi = opts.dpi || DEFAULT_PRINT_DPI;
  const files: Record<string, Uint8Array> = {};
  const encoder = new TextEncoder();
  const notes: string[] = [];

  // ── Print sheets (SVG + PNG per side) ──────────────────────────────
  const sides: Array<'front' | 'back' | 'wrap'> = ['front', 'back', 'wrap'];
  for (const side of sides) {
    const svg = await buildPrintSheetSvg(elements, side, opts.printWidthInches, opts.printHeightInches).catch(() => '');
    if (!svg) continue;
    files[`${base}/print-sheets/${side}.svg`] = encoder.encode(svg);
    try {
      const pixelWidth = Math.round(opts.printWidthInches * dpi);
      const pixelHeight = Math.round(opts.printHeightInches * dpi);
      const png = await rasterizeSvg(svg, pixelWidth, pixelHeight);
      const buf = new Uint8Array(await png.arrayBuffer());
      files[`${base}/print-sheets/${side}.png`] = buf;
    } catch (err: any) {
      notes.push(`Could not rasterize ${side}.png: ${err?.message || 'unknown error'}`);
    }
  }

  // ── Each layer in every useful format ──────────────────────────────
  for (let i = 0; i < elements.length; i++) {
    const element: any = elements[i];
    if (element.hidden) continue;
    const idx = String(i + 1).padStart(2, '0');
    const side = surfaceOf(element);
    const type = element.type || 'layer';
    const layerBase = `${base}/layers/${idx}-${type}-${side}`;

    // Specs JSON — placement, size, colour, font.
    const specs = {
      format: 'customate-design-layer-v1',
      exportedAt: new Date().toISOString(),
      index: i + 1,
      surface: side,
      printArea: { widthInches: opts.printWidthInches, heightInches: opts.printHeightInches },
      element,
    };
    files[`${layerBase}-specs.json`] = encoder.encode(JSON.stringify(specs, null, 2));

    // Original source for image/icon layers.
    if ((type === 'image' || type === 'icon') && element.content) {
      try {
        if (String(element.content).trimStart().startsWith('<svg')) {
          files[`${layerBase}.svg`] = encoder.encode(String(element.content));
        } else {
          const { bytes, ext } = await fetchSourceAsBytes(String(element.content));
          files[`${layerBase}.${ext}`] = bytes;
        }
      } catch (err: any) {
        notes.push(`Layer ${i + 1} source could not be bundled: ${err?.message || 'unknown'}`);
      }
    }

    // Flattened SVG fallback (always available).
    try {
      const vectorHeight = Math.round(1200 * opts.printHeightInches / opts.printWidthInches);
      const embedded = (type === 'image' || type === 'icon') && element.content
        ? await embedImage(String(element.content)).catch(() => undefined)
        : undefined;
      const svg = singleLayerSvg(element, 1200, vectorHeight, embedded);
      files[`${layerBase}-vector.svg`] = encoder.encode(svg);

      // Rasterized PNG at print DPI.
      const pixelWidth = Math.round(opts.printWidthInches * dpi);
      const pixelHeight = Math.round(opts.printHeightInches * dpi);
      const png = await rasterizeSvg(svg, pixelWidth, pixelHeight);
      files[`${layerBase}-raster-${dpi}dpi.png`] = new Uint8Array(await png.arrayBuffer());
    } catch (err: any) {
      notes.push(`Layer ${i + 1} could not be rasterized: ${err?.message || 'unknown'}`);
    }
  }

  // ── Preview thumbnail ──────────────────────────────────────────────
  if (opts.previewImage) {
    try {
      const { bytes, ext } = await fetchSourceAsBytes(opts.previewImage);
      files[`${base}/3d-preview.${ext}`] = bytes;
    } catch { /* non-fatal */ }
  }

  // ── Editable design JSON ───────────────────────────────────────────
  const designData = {
    format: 'customate-design-v1',
    exportedAt: new Date().toISOString(),
    customization: { ...customization, designConfig: { ...(customization?.designConfig || {}), designElements: elements } },
  };
  files[`${base}/editable-design.json`] = encoder.encode(JSON.stringify(designData, null, 2));

  // ── README manifest ────────────────────────────────────────────────
  const readme = [
    'CustoMate production asset bundle',
    '=================================',
    '',
    opts.orderRef ? `Order:            #${opts.orderRef}` : '',
    opts.itemName ? `Item:             ${opts.itemName}` : '',
    opts.itemSku ? `SKU:              ${opts.itemSku}` : '',
    `Exported:         ${new Date().toLocaleString()}`,
    `Print area:       ${opts.printWidthInches} x ${opts.printHeightInches} inches`,
    `Raster DPI:       ${dpi}`,
    '',
    'Contents:',
    '  print-sheets/   Full-bleed artboards for each product side.',
    '                  .svg = vector master (recommended).',
    '                  .png = flattened raster at the DPI above.',
    '  layers/         Each design layer, numbered in draw order.',
    '                  -specs.json   = exact placement + styling.',
    '                  -vector.svg   = flattened vector copy.',
    '                  -raster-*.png = rasterized at print DPI.',
    '                  <ext>         = original uploaded source, if any.',
    '  3d-preview.*    The mockup image the customer approved.',
    '  editable-design.json',
    '                  Complete customization payload for re-import.',
    '',
    notes.length ? 'Bundle notes:' : '',
    ...notes.map((n) => `  - ${n}`),
    '',
    'Confirm your printer colour profile and material settings before',
    'cutting a production file. Report any issues through the "Flag',
    'issue" button on your task card.',
  ].filter(Boolean).join('\n');
  files[`${base}/README.txt`] = encoder.encode(readme);

  // ── Zip and save ───────────────────────────────────────────────────
  const zipped = zipSync(files, { level: 6 });
  // Copy into a fresh buffer to keep Blob content stable (some fflate
  // builds return a view backed by a shared arraybuffer).
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  saveBlob(new Blob([copy], { type: 'application/zip' }), `${base}.zip`);
}
