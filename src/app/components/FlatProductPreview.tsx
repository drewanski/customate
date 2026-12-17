import React, { useRef, useState } from 'react';
import type { DesignElement } from '../types/design';

type Surface = 'front' | 'back' | 'left' | 'right' | 'wrap' | 'top';

interface FlatProductPreviewProps {
  productName: string;
  productType?: string;
  category?: string;
  view: 'front' | 'back';
  productColor: string;
  text?: string;
  textColor?: string;
  font?: string;
  textSize?: number;
  textRotation?: number;
  textPosition?: { x: number; y: number };
  textStroke?: number;
  textStrokeColor?: string;
  textShadow?: number;
  textShadowColor?: string;
  textLetterSpacing?: number;
  textSurface?: Surface;
  image?: string;
  imagePosition?: { x: number; y: number };
  imageScale?: number;
  imageRotation?: number;
  imageOpacity?: number;
  imageFlipX?: boolean;
  imageFlipY?: boolean;
  imageSurface?: Surface;
  designElements?: DesignElement[];
  activeDesignElement?: string | null;
  onActiveDesignElementChange?: (id: string) => void;
  onDesignElementsChange?: (elements: DesignElement[]) => void;
  pattern?: 'none' | 'stripes-h' | 'stripes-v' | 'checker' | 'gradient';
  patternAccent?: string;
}

type ShapeKind = 'shirt' | 'mug' | 'tote' | 'mousepad' | 'fan' | 'tumbler' | 'generic';

function productShape(name: string, type = '', category = ''): ShapeKind {
  const key = `${name} ${type} ${category}`.toLowerCase();
  if (/shirt|jersey|apparel|hoodie|sweatshirt|polo/.test(key)) return 'shirt';
  if (/mug|cup/.test(key)) return 'mug';
  if (/tote|bag|purse/.test(key)) return 'tote';
  if (/mouse ?pad|keyboard ?pad|desk ?mat/.test(key)) return 'mousepad';
  if (/fan/.test(key)) return 'fan';
  if (/tumbler|bottle|thermos/.test(key)) return 'tumbler';
  return 'generic';
}

const SHIRT = 'M225 82 L172 102 L82 158 L132 253 L187 221 L187 520 Q300 548 413 520 L413 221 L468 253 L518 158 L428 102 L375 82 Q360 132 300 132 Q240 132 225 82 Z';
const SHIRT_BACK = 'M225 82 L172 102 L82 158 L132 253 L187 221 L187 520 Q300 548 413 520 L413 221 L468 253 L518 158 L428 102 L375 82 Q360 103 300 103 Q240 103 225 82 Z';
const TOTE = 'M180 190 L420 190 L455 520 Q300 545 145 520 Z';

function shadeColor(color: string, amount: number): string {
  const normalized = color.trim().replace('#', '');
  const fullHex = normalized.length === 3 ? normalized.split('').map((v) => v + v).join('') : normalized;
  if (!/^[\da-f]{6}$/i.test(fullHex)) return color;
  const rgb = [0, 2, 4].map((offset) => parseInt(fullHex.slice(offset, offset + 2), 16));
  const shaded = rgb.map((channel) => Math.max(0, Math.min(255, Math.round(channel + (amount >= 0 ? 255 - channel : channel) * amount))));
  return `#${shaded.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

/** A deliberately flat, scalable product illustration with the current artwork printed on it. */
export function FlatProductPreview(props: FlatProductPreviewProps) {
  const {
    productName, productType, category, view, productColor,
    text, textColor = '#111827', font = 'Arial', textSize = 24,
    textRotation = 0, textPosition = { x: 50, y: 50 }, textStroke = 0,
    textStrokeColor = '#ffffff', textShadow = 0, textShadowColor = '#000000',
    textLetterSpacing = 0, textSurface, image, imagePosition = { x: 50, y: 50 },
    imageScale = 1, imageRotation = 0, imageOpacity = 1, imageFlipX = false,
    imageFlipY = false, imageSurface,
    designElements = [], activeDesignElement = null, onActiveDesignElementChange,
    onDesignElementsChange, pattern = 'none', patternAccent = '#000000',
  } = props;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ id: string; pointerId: number } | null>(null);
  const [dragPosition, setDragPosition] = useState<{ id: string; x: number; y: number } | null>(null);
  const kind = productShape(productName, productType, category);
  const shirtPath = view === 'back' ? SHIRT_BACK : SHIRT;
  const showText = !!text && (!textSurface || textSurface === view || textSurface === 'wrap');
  const showImage = !!image && (!imageSurface || imageSurface === view || imageSurface === 'wrap');
  const printX = 300 + (Math.max(0, Math.min(100, imagePosition.x)) - 50) * 2.2;
  const printY = 330 + (Math.max(0, Math.min(100, imagePosition.y)) - 50) * 2.2;
  const labelX = 300 + (Math.max(0, Math.min(100, textPosition.x)) - 50) * 2.2;
  const labelY = 330 + (Math.max(0, Math.min(100, textPosition.y)) - 50) * 2.2;
  const flatTextSize = Math.max(12, Math.min(72, textSize * 1.55));
  const imageWidth = Math.max(36, Math.min(220, 120 * imageScale));
  const printableZones: Record<ShapeKind, { x: number; y: number; width: number; height: number }> = {
    shirt: { x: 220, y: 230, width: 160, height: 190 },
    mug: { x: 225, y: 245, width: 155, height: 180 },
    tote: { x: 205, y: 295, width: 190, height: 185 },
    mousepad: { x: 125, y: 215, width: 350, height: 190 },
    fan: { x: 205, y: 365, width: 190, height: 95 },
    tumbler: { x: 240, y: 210, width: 120, height: 245 },
    generic: { x: 190, y: 210, width: 220, height: 240 },
  };
  const printZone = printableZones[kind];
  const toNormalizedPosition = (point: DOMPoint) => ({
    x: Math.max(0, Math.min(100, ((point.x - printZone.x) / printZone.width) * 100)),
    y: Math.max(0, Math.min(100, ((point.y - printZone.y) / printZone.height) * 100)),
  });
  const toSvgPoint = (event: React.PointerEvent<SVGGElement>) => {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return null;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    return point.matrixTransform(matrix.inverse());
  };
  const startLayerDrag = (event: React.PointerEvent<SVGGElement>, element: DesignElement) => {
    if (element.locked || !onDesignElementsChange) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { id: element.id, pointerId: event.pointerId };
    onActiveDesignElementChange?.(element.id);
    const current = element.flatPosition || { x: 50, y: 50 };
    setDragPosition({ id: element.id, x: current.x, y: current.y });
  };
  const moveLayerDrag = (event: React.PointerEvent<SVGGElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    const point = toSvgPoint(event);
    if (!point) return;
    const next = toNormalizedPosition(point);
    // Snap each axis independently so customers can center horizontally or
    // vertically without losing control of the other axis.
    if (Math.abs(next.x - 50) <= 2.5) next.x = 50;
    if (Math.abs(next.y - 50) <= 2.5) next.y = 50;
    setDragPosition({ id: dragRef.current.id, ...next });
  };
  const finishLayerDrag = (event: React.PointerEvent<SVGGElement>) => {
    const activeDrag = dragRef.current;
    if (!activeDrag || activeDrag.pointerId !== event.pointerId) return;
    const point = toSvgPoint(event);
    const position = point ? toNormalizedPosition(point) : dragPosition && { x: dragPosition.x, y: dragPosition.y };
    if (position) {
      if (Math.abs(position.x - 50) <= 2.5) position.x = 50;
      if (Math.abs(position.y - 50) <= 2.5) position.y = 50;
    }
    if (position) {
      onDesignElementsChange?.(designElements.map((element) => element.id === activeDrag.id
        ? { ...element, flatPosition: position, flatPositionRevision: Date.now() + Math.random(), surface: view }
        : element));
    }
    dragRef.current = null;
    setDragPosition(null);
  };

  return (
    <div className="flex h-full w-full items-center justify-center">
      <svg
        viewBox="0 0 600 600"
        role="img"
        aria-label={`Detailed flat ${view} illustration of customized ${productName}`}
        className="h-full w-full max-h-[min(72vh,640px)] max-w-[min(78vw,640px)] select-none"
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <linearGradient id="flat-product-material" x1="0" y1="0" x2="1" y2=".45">
            <stop offset="0" stopColor={shadeColor(productColor, -0.26)} />
            <stop offset=".16" stopColor={shadeColor(productColor, -0.10)} />
            <stop offset=".42" stopColor={shadeColor(productColor, 0.12)} />
            <stop offset=".65" stopColor={productColor} />
            <stop offset=".84" stopColor={shadeColor(productColor, -0.06)} />
            <stop offset="1" stopColor={shadeColor(productColor, -0.28)} />
          </linearGradient>
          <linearGradient id="flat-fabric-highlight" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset=".24" stopColor="#fff" stopOpacity=".17" />
            <stop offset=".48" stopColor="#fff" stopOpacity=".035" />
            <stop offset=".72" stopColor="#fff" stopOpacity=".14" />
            <stop offset="1" stopColor="#0f172a" stopOpacity=".18" />
          </linearGradient>
          <linearGradient id="flat-fold" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#0f172a" stopOpacity="0" />
            <stop offset=".5" stopColor="#0f172a" stopOpacity=".17" />
            <stop offset="1" stopColor="#fff" stopOpacity=".05" />
          </linearGradient>
          <linearGradient id="flat-collar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={shadeColor(productColor, -0.35)} />
            <stop offset=".48" stopColor={shadeColor(productColor, -0.08)} />
            <stop offset="1" stopColor={shadeColor(productColor, 0.14)} />
          </linearGradient>
          <pattern id="flat-pattern-horizontal" width="48" height="48" patternUnits="userSpaceOnUse">
            <rect width="48" height="24" fill={patternAccent} />
          </pattern>
          <pattern id="flat-pattern-vertical" width="48" height="48" patternUnits="userSpaceOnUse">
            <rect width="24" height="48" fill={patternAccent} />
          </pattern>
          <pattern id="flat-pattern-checker" width="48" height="48" patternUnits="userSpaceOnUse">
            <rect width="24" height="24" fill={patternAccent} /><rect x="24" y="24" width="24" height="24" fill={patternAccent} />
          </pattern>
          <linearGradient id="flat-pattern-gradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={patternAccent} stopOpacity=".7" /><stop offset="1" stopColor={patternAccent} stopOpacity="0" />
          </linearGradient>
          <filter id="flat-fabric-grain" x="-5%" y="-5%" width="110%" height="110%">
            <feTurbulence type="fractalNoise" baseFrequency=".72" numOctaves="2" seed="4" result="grain" />
            <feColorMatrix in="grain" type="saturate" values="0" result="mono-grain" />
            <feComponentTransfer in="mono-grain" result="soft-grain">
              <feFuncA type="table" tableValues="0 .11" />
            </feComponentTransfer>
            <feBlend in="SourceGraphic" in2="soft-grain" mode="soft-light" />
          </filter>
          <filter id="flat-product-shadow" x="-25%" y="-20%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
          <clipPath id="flat-product-print-area">
            {kind === 'shirt' && <path d={shirtPath} />}
            {kind === 'tote' && <path d={TOTE} />}
            {kind === 'mug' && <rect x="156" y="178" width="280" height="320" rx="20" />}
            {kind === 'tumbler' && <path d="M205 150 L395 150 L375 510 Q300 530 225 510 Z" />}
            {kind === 'mousepad' && <rect x="90" y="180" width="420" height="260" rx="26" />}
            {kind === 'fan' && <path d="M130 410 A170 170 0 0 1 470 410 L300 530 Z" />}
            {kind === 'generic' && <rect x="140" y="160" width="320" height="330" rx="30" />}
          </clipPath>
          <filter id="flat-art-shadow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation={Math.max(0, Math.min(8, textShadow / 2))} />
          </filter>
        </defs>

        {/* Flat, shaded vector artwork; no catalog photo or 3D mesh is used. */}
        {kind === 'shirt' && <>
          <path d={shirtPath} transform="translate(0 9)" fill="#0f172a" opacity=".2" filter="url(#flat-product-shadow)" />
          <path d={shirtPath} fill="url(#flat-product-material)" stroke={shadeColor(productColor, -0.42)} strokeWidth="2.5" strokeLinejoin="round" filter="url(#flat-fabric-grain)" />
          <path d={shirtPath} fill="url(#flat-fabric-highlight)" opacity=".82" />
          <path d="M172 111 Q197 136 187 221 L132 253 L91 174 Q128 138 172 111 Z M428 111 Q403 136 413 221 L468 253 L509 174 Q472 138 428 111 Z" fill="url(#flat-fold)" opacity=".7" />
          <path d="M225 82 Q240 132 300 132 Q360 132 375 82 Q360 145 300 145 Q240 145 225 82 Z" fill="url(#flat-collar)" stroke={shadeColor(productColor, -0.35)} strokeWidth="2" />
          <path d="M225 82 Q240 132 300 132 Q360 132 375 82" fill="none" stroke={shadeColor(productColor, -0.42)} strokeWidth="2" />
          <path d="M187 221 Q206 228 211 242 M413 221 Q394 228 389 242 M205 239 L205 508 M395 239 L395 508 M200 513 Q300 536 400 513" fill="none" stroke={shadeColor(productColor, -0.32)} strokeOpacity=".66" strokeWidth="1.5" />
          <path d="M211 256 C220 300 216 365 224 422 M389 256 C380 300 384 365 376 422 M263 160 C251 215 257 263 252 294 M337 160 C349 215 343 263 348 294" fill="none" stroke="url(#flat-fold)" strokeWidth="11" strokeLinecap="round" opacity=".6" />
          <path d="M207 252 C215 300 211 364 219 420 M393 252 C385 300 389 364 381 420" fill="none" stroke="#fff" strokeOpacity=".14" strokeWidth="3" strokeLinecap="round" />
          <path d="M195 233 L195 507 M405 233 L405 507" fill="none" stroke="#fff" strokeOpacity=".42" strokeWidth="1" strokeDasharray="3 5" />
        </>}
        {kind === 'mug' && <>
          <path d="M420 230 C520 205 548 292 503 356 C482 386 451 379 421 362" fill="none" stroke={shadeColor(productColor, -0.4)} strokeWidth="48" />
          <path d="M420 235 C494 221 514 292 481 337 C466 357 449 354 425 344" fill="none" stroke="url(#flat-product-material)" strokeWidth="32" />
          <path d="M156 178 H436 V465 Q436 498 403 498 H189 Q156 498 156 465 Z" fill="url(#flat-product-material)" stroke={shadeColor(productColor, -0.42)} strokeWidth="3" />
          <path d="M173 202 Q187 220 180 462" fill="none" stroke="#fff" strokeOpacity=".24" strokeWidth="9" />
          <path d="M416 200 Q403 300 415 464" fill="none" stroke="#0f172a" strokeOpacity=".12" strokeWidth="8" />
          <path d="M174 198 H418" stroke="#fff" strokeOpacity=".48" strokeWidth="2" />
        </>}
        {kind === 'tote' && <>
          <path d="M220 205 V145 Q220 65 300 65 Q380 65 380 145 V205" fill="none" stroke={shadeColor(productColor, -0.32)} strokeWidth="30" />
          <path d="M220 205 V145 Q220 72 300 72 Q380 72 380 145 V205" fill="none" stroke="url(#flat-product-material)" strokeWidth="22" />
          <path d={TOTE} fill="url(#flat-product-material)" stroke={shadeColor(productColor, -0.4)} strokeWidth="3" strokeLinejoin="round" filter="url(#flat-fabric-grain)" />
          <path d="M165 220 L190 500 M435 220 L410 500" stroke={shadeColor(productColor, -0.34)} strokeOpacity=".55" strokeWidth="2" strokeDasharray="4 5" />
          <path d="M196 230 Q210 365 195 490 M404 230 Q390 365 405 490" stroke="#fff" strokeOpacity=".18" strokeWidth="9" fill="none" />
        </>}
        {kind === 'mousepad' && <rect x="90" y="180" width="420" height="260" rx="26" fill={productColor} stroke="#64748b" strokeWidth="3" />}
        {kind === 'fan' && <>
          <path d="M130 410 A170 170 0 0 1 470 410 L300 530 Z" fill={productColor} stroke="#64748b" strokeWidth="3" />
          {[0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={`M300 530 L${130 + i * 56} ${410 - Math.round(Math.sin((i * Math.PI) / 6) * 170)}`} stroke="#64748b" strokeOpacity=".35" strokeWidth="2" />)}
          <circle cx="300" cy="530" r="14" fill="#64748b" />
        </>}
        {kind === 'tumbler' && <>
          <path d="M205 150 L395 150 L375 510 Q300 530 225 510 Z" fill={productColor} stroke="#64748b" strokeWidth="3" strokeLinejoin="round" />
          <path d="M195 140 H405 V165 H195 Z" fill={productColor} stroke="#64748b" strokeWidth="3" />
        </>}
        {kind === 'generic' && <rect x="140" y="160" width="320" height="330" rx="30" fill={productColor} stroke="#64748b" strokeWidth="3" />}

        {pattern !== 'none' && <g clipPath="url(#flat-product-print-area)" pointerEvents="none" opacity=".24">
          <rect x="0" y="0" width="600" height="600" fill={`url(#flat-pattern-${pattern === 'stripes-h' ? 'horizontal' : pattern === 'stripes-v' ? 'vertical' : pattern === 'checker' ? 'checker' : 'gradient'})`} />
        </g>}

        {/* Product-specific print-safe guide for the flat proof view. */}
        <g pointerEvents="none">
          <rect x={printZone.x} y={printZone.y} width={printZone.width} height={printZone.height} rx="5" fill="#2563eb" fillOpacity=".035" stroke="#2563eb" strokeWidth="2" strokeDasharray="7 5" />
          <rect x={printZone.x} y={printZone.y - 20} width="94" height="16" rx="4" fill="#1d4ed8" />
          <text x={printZone.x + 47} y={printZone.y - 8} textAnchor="middle" fontSize="9" fontWeight="700" fill="#ffffff" letterSpacing=".5">PRINT SAFE AREA</text>
        </g>

        <g clipPath="url(#flat-product-print-area)">
          {designElements.length > 0 ? designElements.filter((element) => !element.hidden && (!element.surface || element.surface === view || element.surface === 'wrap')).map((element) => {
            const fallbackPosition = element.flatPosition || (element.id === 'text_1' ? textPosition : element.id === 'image_1' ? imagePosition : {
              x: Math.max(0, Math.min(100, 50 + (Number(element.position?.x) || 0) * 30)),
              y: Math.max(0, Math.min(100, 50 - (Number(element.position?.y) || 0) * 30)),
            });
            const position = dragPosition?.id === element.id ? dragPosition : element.flatPosition || fallbackPosition;
            const cx = printZone.x + (Math.max(0, Math.min(100, position.x)) / 100) * printZone.width;
            const cy = printZone.y + (Math.max(0, Math.min(100, position.y)) / 100) * printZone.height;
            const scale = Math.max(.1, Number(element.scale) || 1);
            const layerFont = element.id === 'text_1' ? font : element.font || 'Arial';
            const layerTextSize = Math.max(12, Math.min(72, (element.id === 'text_1' ? textSize : 24) * scale * 1.55));
            const aspect = Math.max(.1, Number(element.aspectRatio) || 1);
            const layerWidth = Math.max(30, Math.min(260, 120 * scale));
            const layerHeight = layerWidth / aspect;
            const boxWidth = element.type === 'text' ? Math.max(28, String(element.content || '').split(/\r?\n/).reduce((longest, line) => Math.max(longest, line.length), 0) * layerTextSize * .58) : layerWidth;
            const boxHeight = element.type === 'text' ? layerTextSize * 1.4 : layerHeight;
            const lines = String(element.content || '').split(/\r?\n/);
            const isActive = activeDesignElement === element.id;
            const draggingProps = {
              onPointerDown: (event: React.PointerEvent<SVGGElement>) => startLayerDrag(event, element),
              onPointerMove: moveLayerDrag,
              onPointerUp: finishLayerDrag,
              onPointerCancel: finishLayerDrag,
              style: { cursor: element.locked ? 'default' : 'grab', touchAction: 'none' as const },
            };
            return <g key={element.id} {...draggingProps} onClick={(event) => { event.stopPropagation(); onActiveDesignElementChange?.(element.id); }}>
              {element.type === 'text' ? <g transform={`rotate(${Number(element.rotation) || 0} ${cx} ${cy})`} opacity={element.opacity ?? 1}>
                {element.shadow ? <text x={cx + 2} y={cy + 3} textAnchor="middle" dominantBaseline="middle" fontFamily={layerFont} fontSize={layerTextSize} fontWeight="bold" fill={(element as any).shadowColor || '#000'} opacity=".45" filter="url(#flat-art-shadow)">{element.content}</text> : null}
                <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle" fontFamily={layerFont} fontSize={layerTextSize} fontWeight="bold" letterSpacing={element.letterSpacing || 0} fill={element.color || '#111827'} stroke={element.stroke ? element.strokeColor || '#fff' : 'none'} strokeWidth={(element.stroke || 0) * 1.5} paintOrder="stroke">{lines.map((line, index) => <tspan key={index} x={cx} dy={index === 0 ? `${-(lines.length - 1) * .6}em` : '1.2em'}>{line}</tspan>)}</text>
              </g> : <image href={element.content} x={cx - layerWidth / 2} y={cy - layerHeight / 2} width={layerWidth} height={layerHeight} preserveAspectRatio="xMidYMid meet" opacity={element.opacity ?? 1} transform={`rotate(${Number(element.rotation) || 0} ${cx} ${cy}) translate(${element.flipX ? layerWidth : 0} ${element.flipY ? layerHeight : 0}) scale(${element.flipX ? -1 : 1} ${element.flipY ? -1 : 1})`} />}
              {isActive && <rect x={cx - boxWidth / 2 - 7} y={cy - boxHeight / 2 - 7} width={boxWidth + 14} height={boxHeight + 14} rx="4" fill="none" stroke="#2563eb" strokeWidth="2" strokeDasharray="5 3" pointerEvents="none" transform={`rotate(${Number(element.rotation) || 0} ${cx} ${cy})`} />}
            </g>;
          }) : <>
            {showImage && <image href={image} x={printX - imageWidth / 2} y={printY - imageWidth / 2} width={imageWidth} height={imageWidth} preserveAspectRatio="xMidYMid meet" opacity={imageOpacity} transform={`rotate(${imageRotation} ${printX} ${printY}) translate(${imageFlipX ? imageWidth : 0} ${imageFlipY ? imageWidth : 0}) scale(${imageFlipX ? -1 : 1} ${imageFlipY ? -1 : 1})`} />}
            {showText && <g transform={`rotate(${textRotation} ${labelX} ${labelY})`}>
              {textShadow > 0 && <text x={labelX + 2} y={labelY + 3} textAnchor="middle" dominantBaseline="middle" fontFamily={font} fontSize={flatTextSize} fontWeight="bold" letterSpacing={textLetterSpacing} fill={textShadowColor} opacity=".45" filter="url(#flat-art-shadow)">{text}</text>}
              <text x={labelX} y={labelY} textAnchor="middle" dominantBaseline="middle" fontFamily={font} fontSize={flatTextSize} fontWeight="bold" letterSpacing={textLetterSpacing} fill={textColor} stroke={textStroke ? textStrokeColor : 'none'} strokeWidth={textStroke * 1.5} paintOrder="stroke">{text}</text>
            </g>}
          </>}
        </g>
        {dragPosition?.id && <g pointerEvents="none" aria-hidden="true">
          {dragPosition.x === 50 && <line x1={printZone.x + printZone.width / 2} y1={printZone.y - 18} x2={printZone.x + printZone.width / 2} y2={printZone.y + printZone.height + 18} stroke="#2563eb" strokeWidth="1.5" strokeDasharray="5 4" opacity=".9" />}
          {dragPosition.y === 50 && <line x1={printZone.x - 18} y1={printZone.y + printZone.height / 2} x2={printZone.x + printZone.width + 18} y2={printZone.y + printZone.height / 2} stroke="#2563eb" strokeWidth="1.5" strokeDasharray="5 4" opacity=".9" />}
        </g>}
      </svg>
    </div>
  );
}
