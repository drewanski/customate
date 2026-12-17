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
