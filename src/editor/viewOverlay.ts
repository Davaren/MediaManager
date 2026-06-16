import type { ViewTransform } from './compositor';
import { screenToDoc } from './compositor';

export interface EditorGuide {
  id: string;
  /** Vertical guide at doc X, or horizontal guide at doc Y */
  axis: 'x' | 'y';
  position: number;
}

export interface VisibleDocBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function getVisibleDocBounds(
  vt: ViewTransform,
  containerW: number,
  containerH: number,
  docW: number,
  docH: number,
): VisibleDocBounds {
  const tl = screenToDoc(vt, 0, 0, { left: 0, top: 0, width: containerW, height: containerH } as DOMRect, docW, docH);
  const br = screenToDoc(
    vt,
    containerW,
    containerH,
    { left: 0, top: 0, width: containerW, height: containerH } as DOMRect,
    docW,
    docH,
  );
  return {
    minX: Math.min(tl.x, br.x),
    minY: Math.min(tl.y, br.y),
    maxX: Math.max(tl.x, br.x),
    maxY: Math.max(tl.y, br.y),
  };
}

export function pickGridSpacing(zoom: number, preferred: number): number {
  const minScreenPx = 8;
  const candidates = [preferred, preferred / 2, preferred * 2, preferred * 5, preferred / 5, 1, 2, 5, 10, 25, 50, 100, 200];
  for (const c of candidates) {
    if (c > 0 && c * zoom >= minScreenPx) return c;
  }
  return preferred;
}

export function drawDocumentGrid(
  ctx: CanvasRenderingContext2D,
  docW: number,
  docH: number,
  gridSize: number,
  zoom: number,
): void {
  const step = pickGridSpacing(zoom, gridSize);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1 / zoom;
  for (let x = 0; x <= docW; x += step) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, docH);
    ctx.stroke();
  }
  for (let y = 0; y <= docH; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(docW, y + 0.5);
    ctx.stroke();
  }
  // Emphasize origin axes
  ctx.strokeStyle = 'rgba(100, 180, 255, 0.35)';
  ctx.lineWidth = 1 / zoom;
  ctx.beginPath();
  ctx.moveTo(0.5, 0);
  ctx.lineTo(0.5, docH);
  ctx.moveTo(0, 0.5);
  ctx.lineTo(docW, 0.5);
  ctx.stroke();
  ctx.restore();
}

export function drawGuides(
  ctx: CanvasRenderingContext2D,
  guides: EditorGuide[],
  docW: number,
  docH: number,
  zoom: number,
  highlightId?: string | null,
): void {
  ctx.save();
  ctx.setLineDash([6 / zoom, 4 / zoom]);
  ctx.lineWidth = 1 / zoom;
  for (const g of guides) {
    const active = g.id === highlightId;
    ctx.strokeStyle = active ? 'rgba(255, 200, 60, 0.95)' : 'rgba(0, 200, 255, 0.75)';
    ctx.beginPath();
    if (g.axis === 'x') {
      const x = g.position + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, docH);
    } else {
      const y = g.position + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(docW, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function pickGuideAt(
  guides: EditorGuide[],
  docX: number,
  docY: number,
  zoom: number,
  thresholdDoc = 6,
): EditorGuide | null {
  const threshold = thresholdDoc / zoom;
  let best: EditorGuide | null = null;
  let bestDist = threshold;
  for (const g of guides) {
    const dist = g.axis === 'x' ? Math.abs(docX - g.position) : Math.abs(docY - g.position);
    if (dist <= bestDist) {
      bestDist = dist;
      best = g;
    }
  }
  return best;
}

export function snapDocCoord(value: number, gridSize: number, enabled: boolean): number {
  if (!enabled || gridSize <= 0) return value;
  return Math.round(value / gridSize) * gridSize;
}

export const RULER_SIZE = 22;

export function drawRuler(
  ctx: CanvasRenderingContext2D,
  axis: 'x' | 'y',
  length: number,
  vt: ViewTransform,
  containerW: number,
  containerH: number,
  docW: number,
  docH: number,
  cursorPos: number | null,
): void {
  const isX = axis === 'x';
  const size = RULER_SIZE;
  ctx.fillStyle = '#1a1a1e';
  ctx.fillRect(0, 0, isX ? length : size, isX ? size : length);
  ctx.strokeStyle = '#3a3a42';
  ctx.lineWidth = 1;
  if (isX) {
    ctx.beginPath();
    ctx.moveTo(0, size - 0.5);
    ctx.lineTo(length, size - 0.5);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(size - 0.5, 0);
    ctx.lineTo(size - 0.5, length);
    ctx.stroke();
  }

  const bounds = getVisibleDocBounds(vt, containerW, containerH, docW, docH);
  const zoom = vt.zoom;
  const step = pickGridSpacing(zoom, 20);
  const start = isX ? Math.floor(bounds.minX / step) * step : Math.floor(bounds.minY / step) * step;
  const end = isX ? bounds.maxX : bounds.maxY;

  ctx.fillStyle = '#9aa3b0';
  ctx.font = '10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  for (let pos = start; pos <= end; pos += step) {
    if (pos < 0 || (isX ? pos > docW : pos > docH)) continue;
    const screen = isX
      ? (pos - docW / 2) * zoom + containerW / 2 + vt.panX
      : (pos - docH / 2) * zoom + containerH / 2 + vt.panY;
    if (screen < (isX ? 0 : -size) || screen > length) continue;

    const major = Math.round(pos) % (step * 5) === 0;
    const tickLen = major ? 10 : 5;
    ctx.strokeStyle = major ? '#6b7585' : '#4a4f58';
    ctx.beginPath();
    if (isX) {
      ctx.moveTo(screen + 0.5, size);
      ctx.lineTo(screen + 0.5, size - tickLen);
      ctx.stroke();
      if (major && zoom >= 0.15) {
        ctx.fillText(String(Math.round(pos)), screen, 2);
      }
    } else {
      ctx.moveTo(size, screen + 0.5);
      ctx.lineTo(size - tickLen, screen + 0.5);
      ctx.stroke();
      if (major && zoom >= 0.15) {
        ctx.save();
        ctx.translate(2, screen);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = 'center';
        ctx.fillText(String(Math.round(pos)), 0, 0);
        ctx.restore();
      }
    }
  }

  if (cursorPos != null && cursorPos >= 0) {
    const screen = isX
      ? (cursorPos - docW / 2) * zoom + containerW / 2 + vt.panX
      : (cursorPos - docH / 2) * zoom + containerH / 2 + vt.panY;
    if (screen >= 0 && screen <= length) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (isX) {
        ctx.moveTo(screen + 0.5, 0);
        ctx.lineTo(screen + 0.5, size);
      } else {
        ctx.moveTo(0, screen + 0.5);
        ctx.lineTo(size, screen + 0.5);
      }
      ctx.stroke();
    }
  }
}
