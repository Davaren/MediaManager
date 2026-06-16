import type { EditorDocument } from '../document';
import type { SelectionMask, SelectionRect } from '../selection';
import type { Rgba } from '../color';

export type ToolId =
  | 'move'
  | 'rect-select'
  | 'ellipse-select'
  | 'lasso'
  | 'magic-wand'
  | 'move-pixels'
  | 'pencil'
  | 'brush'
  | 'eraser'
  | 'bucket'
  | 'fill-paint'
  | 'gradient'
  | 'clone'
  | 'recolor'
  | 'picker'
  | 'text'
  | 'rect-shape'
  | 'ellipse-shape'
  | 'line-shape'
  | 'freeform'
  | 'crop'
  | 'pan'
  | 'zoom';

export interface ToolContext {
  doc: EditorDocument;
  selection: SelectionMask;
  primary: Rgba;
  secondary: Rgba;
  options: Record<string, number | boolean | string>;
  cloneSource: { x: number; y: number } | null;
  setCloneSource: (p: { x: number; y: number } | null) => void;
  onPickColor: (c: Rgba) => void;
  onRequestRender: () => void;
  commitHistory: (name: string) => void;
  onBeginTextEdit?: (rect: SelectionRect, fontSize: number) => void;
}

export interface Tool {
  id: ToolId;
  cursor: string;
  onPointerDown?(ctx: ToolContext, x: number, y: number, e: PointerEvent): void;
  onPointerMove?(ctx: ToolContext, x: number, y: number, e: PointerEvent): void;
  onPointerUp?(ctx: ToolContext, x: number, y: number, e: PointerEvent): void;
  onKeyDown?(ctx: ToolContext, e: KeyboardEvent): void;
  /** Draw transient overlay (selection rect, shape preview, etc.) */
  drawOverlay?(ctx: CanvasRenderingContext2D, vt: { zoom: number; panX: number; panY: number }): void;
}

export function clampDocPoint(doc: EditorDocument, x: number, y: number): { x: number; y: number } {
  return {
    x: Math.max(0, Math.min(doc.width - 1, Math.floor(x))),
    y: Math.max(0, Math.min(doc.height - 1, Math.floor(y))),
  };
}

export function drawBrushStamp(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  hardness: number,
  color: Rgba,
  opacity: number,
): void {
  const r = size / 2;
  const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
  const inner = hardness / 100;
  const css = `rgba(${color.r},${color.g},${color.b},${(color.a / 255) * opacity})`;
  grad.addColorStop(0, css);
  grad.addColorStop(inner, css);
  grad.addColorStop(1, `rgba(${color.r},${color.g},${color.b},0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

export function strokeLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  size: number,
  hardness: number,
  color: Rgba,
  opacity: number,
): void {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const step = Math.max(1, size / 4);
  for (let d = 0; d <= dist; d += step) {
    const t = dist === 0 ? 0 : d / dist;
    drawBrushStamp(ctx, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, size, hardness, color, opacity);
  }
}
