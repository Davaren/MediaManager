import { floodFillMask, fillImageData } from '../floodFill';
import { SelectionMask, type SelectionRect } from '../selection';
import { clampDocPoint, drawBrushStamp, strokeLine, type Tool, type ToolContext, type ToolId } from './types';

type SelectionCombineMode = 'replace' | 'add' | 'subtract' | 'intersect';

interface ToolState {
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  points: { x: number; y: number }[];
  dragging: boolean;
  overlayRect: SelectionRect | null;
  lassoPoints: { x: number; y: number }[];
  floatingCanvas: HTMLCanvasElement | null;
  floatingX: number;
  floatingY: number;
}

const state: ToolState = {
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
  points: [],
  dragging: false,
  overlayRect: null,
  lassoPoints: [],
  floatingCanvas: null,
  floatingX: 0,
  floatingY: 0,
};

function selectionMode(ctx: ToolContext): SelectionCombineMode {
  return (ctx.options.selectionMode as SelectionCombineMode) ?? 'replace';
}

function clampSelectionRect(rect: SelectionRect, docW: number, docH: number): SelectionRect {
  const x0 = Math.max(0, Math.min(docW, rect.x));
  const y0 = Math.max(0, Math.min(docH, rect.y));
  const x1 = Math.max(0, Math.min(docW, rect.x + rect.w));
  const y1 = Math.max(0, Math.min(docH, rect.y + rect.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function applySelectionRect(ctx: ToolContext, rect: SelectionRect, ellipse: boolean): void {
  const clamped = clampSelectionRect(rect, ctx.doc.width, ctx.doc.height);
  if (clamped.w <= 0 || clamped.h <= 0) return;
  if (ellipse) ctx.selection.setEllipse(clamped, selectionMode(ctx));
  else ctx.selection.setRect(clamped, selectionMode(ctx));
  ctx.onRequestRender();
}

function normalizeRect(x0: number, y0: number, x1: number, y1: number): SelectionRect {
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    w: Math.abs(x1 - x0),
    h: Math.abs(y1 - y0),
  };
}

function withActiveLayer(
  ctx: ToolContext,
  fn: (layerCtx: CanvasRenderingContext2D) => void,
  options?: { erase?: boolean },
): void {
  const layer = ctx.doc.activeLayer;
  if (!layer) return;
  if (ctx.selection.isEmpty()) {
    if (options?.erase) {
      layer.ctx.globalCompositeOperation = 'destination-out';
      fn(layer.ctx);
      layer.ctx.globalCompositeOperation = 'source-over';
    } else {
      fn(layer.ctx);
    }
    return;
  }
  const { width, height } = ctx.doc;
  const tmp = document.createElement('canvas');
  tmp.width = width;
  tmp.height = height;
  const tctx = tmp.getContext('2d')!;
  fn(tctx);
  tctx.globalCompositeOperation = 'destination-in';
  tctx.drawImage(ctx.selection.canvas, 0, 0);
  if (options?.erase) {
    layer.ctx.globalCompositeOperation = 'destination-out';
    layer.ctx.drawImage(tmp, 0, 0);
    layer.ctx.globalCompositeOperation = 'source-over';
  } else {
    layer.ctx.drawImage(tmp, 0, 0);
  }
}

const rectSelectTool: Tool = {
  id: 'rect-select',
  cursor: 'crosshair',
  onPointerDown(_ctx, x, y) {
    state.dragging = true;
    state.startX = x;
    state.startY = y;
    state.overlayRect = { x, y, w: 0, h: 0 };
  },
  onPointerMove(ctx, x, y) {
    if (!state.dragging) return;
    state.overlayRect = normalizeRect(state.startX, state.startY, x, y);
    ctx.onRequestRender();
  },
  onPointerUp(ctx, x, y) {
    if (!state.dragging) return;
    state.dragging = false;
    const rect = normalizeRect(state.startX, state.startY, x, y);
    if (rect.w > 0 && rect.h > 0) applySelectionRect(ctx, rect, false);
    state.overlayRect = null;
  },
  drawOverlay(ctx2d, vt) {
    if (!state.overlayRect) return;
    ctx2d.save();
    ctx2d.strokeStyle = '#fff';
    ctx2d.lineWidth = 1 / vt.zoom;
    ctx2d.setLineDash([4 / vt.zoom, 4 / vt.zoom]);
    ctx2d.strokeRect(state.overlayRect.x, state.overlayRect.y, state.overlayRect.w, state.overlayRect.h);
    ctx2d.restore();
  },
};

const ellipseSelectTool: Tool = {
  ...rectSelectTool,
  id: 'ellipse-select',
  onPointerUp(ctx, x, y) {
    if (!state.dragging) return;
    state.dragging = false;
    const rect = normalizeRect(state.startX, state.startY, x, y);
    if (rect.w > 0 && rect.h > 0) applySelectionRect(ctx, rect, true);
    state.overlayRect = null;
  },
  drawOverlay(ctx2d, vt) {
    if (!state.overlayRect) return;
    const r = state.overlayRect;
    ctx2d.save();
    ctx2d.strokeStyle = '#fff';
    ctx2d.lineWidth = 1 / vt.zoom;
    ctx2d.setLineDash([4 / vt.zoom, 4 / vt.zoom]);
    ctx2d.beginPath();
    ctx2d.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
    ctx2d.stroke();
    ctx2d.restore();
  },
};

const lassoTool: Tool = {
  id: 'lasso',
  cursor: 'crosshair',
  onPointerDown(_ctx, x, y) {
    state.dragging = true;
    state.lassoPoints = [{ x, y }];
  },
  onPointerMove(ctx, x, y) {
    if (!state.dragging) return;
    state.lassoPoints.push({ x, y });
    ctx.onRequestRender();
  },
  onPointerUp(ctx) {
    if (!state.dragging || state.lassoPoints.length < 3) {
      state.dragging = false;
      state.lassoPoints = [];
      return;
    }
    state.dragging = false;
    const mask = new SelectionMask(ctx.doc.width, ctx.doc.height);
    mask.ctx.fillStyle = '#fff';
    mask.ctx.beginPath();
    mask.ctx.moveTo(state.lassoPoints[0].x, state.lassoPoints[0].y);
    for (let i = 1; i < state.lassoPoints.length; i++) {
      mask.ctx.lineTo(state.lassoPoints[i].x, state.lassoPoints[i].y);
    }
    mask.ctx.closePath();
    mask.ctx.fill();
    if (selectionMode(ctx) === 'replace') ctx.selection.clear();
    ctx.selection.combine(mask, selectionMode(ctx));
    state.lassoPoints = [];
    ctx.onRequestRender();
  },
  drawOverlay(ctx2d, vt) {
    if (state.lassoPoints.length < 2) return;
    ctx2d.save();
    ctx2d.strokeStyle = '#fff';
    ctx2d.lineWidth = 1 / vt.zoom;
    ctx2d.beginPath();
    ctx2d.moveTo(state.lassoPoints[0].x, state.lassoPoints[0].y);
    for (let i = 1; i < state.lassoPoints.length; i++) ctx2d.lineTo(state.lassoPoints[i].x, state.lassoPoints[i].y);
    ctx2d.stroke();
    ctx2d.restore();
  },
};

const magicWandTool: Tool = {
  id: 'magic-wand',
  cursor: 'crosshair',
  onPointerDown(ctx, x, y) {
    const layer = ctx.doc.activeLayer;
    if (!layer) return;
    const p = clampDocPoint(ctx.doc, x, y);
    const data = layer.ctx.getImageData(0, 0, ctx.doc.width, ctx.doc.height);
    const mask = floodFillMask(
      data,
      p.x,
      p.y,
      Number(ctx.options.tolerance ?? 32),
      ctx.options.contiguous !== false,
    );
    if (selectionMode(ctx) === 'replace') ctx.selection.clear();
    ctx.selection.setFromImageData(mask, selectionMode(ctx));
    ctx.onRequestRender();
  },
};

const moveSelectionTool: Tool = {
  id: 'move',
  cursor: 'move',
  onPointerDown(_ctx, x, y) {
    state.dragging = true;
    state.startX = x;
    state.startY = y;
  },
  onPointerMove(ctx, x, y) {
    if (!state.dragging || ctx.selection.isEmpty()) return;
    const dx = x - state.startX;
    const dy = y - state.startY;
    const tmp = new SelectionMask(ctx.doc.width, ctx.doc.height);
    tmp.ctx.drawImage(ctx.selection.canvas, dx, dy);
    ctx.selection.clear();
    ctx.selection.combine(tmp, 'replace');
    state.startX = x;
    state.startY = y;
    ctx.onRequestRender();
  },
  onPointerUp() {
    state.dragging = false;
  },
};

const movePixelsTool: Tool = {
  id: 'move-pixels',
  cursor: 'move',
  onPointerDown(ctx, x, y) {
    const layer = ctx.doc.activeLayer;
    if (!layer || ctx.selection.isEmpty()) return;
    state.dragging = true;
    state.startX = x;
    state.startY = y;
    state.floatingCanvas = document.createElement('canvas');
    state.floatingCanvas.width = ctx.doc.width;
    state.floatingCanvas.height = ctx.doc.height;
    const fctx = state.floatingCanvas.getContext('2d')!;
    fctx.drawImage(layer.canvas, 0, 0);
    fctx.globalCompositeOperation = 'destination-in';
    fctx.drawImage(ctx.selection.canvas, 0, 0);
    layer.ctx.globalCompositeOperation = 'destination-out';
    layer.ctx.drawImage(ctx.selection.canvas, 0, 0);
    layer.ctx.globalCompositeOperation = 'source-over';
    state.floatingX = 0;
    state.floatingY = 0;
  },
  onPointerMove(ctx, x, y) {
    if (!state.dragging) return;
    state.floatingX += x - state.startX;
    state.floatingY += y - state.startY;
    state.startX = x;
    state.startY = y;
    ctx.onRequestRender();
  },
  onPointerUp(ctx) {
    if (!state.dragging || !state.floatingCanvas) return;
    state.dragging = false;
    const layer = ctx.doc.activeLayer;
    if (layer) {
      layer.ctx.drawImage(state.floatingCanvas, state.floatingX, state.floatingY);
    }
    state.floatingCanvas = null;
    ctx.commitHistory('Move selection');
    ctx.onRequestRender();
  },
  drawOverlay(ctx2d) {
    if (state.floatingCanvas) {
      ctx2d.drawImage(state.floatingCanvas, state.floatingX, state.floatingY);
    }
  },
};

function paintTool(id: ToolId, eraser: boolean): Tool {
  return {
    id,
    cursor: 'crosshair',
    onPointerDown(ctx, x, y) {
      state.dragging = true;
      state.lastX = x;
      state.lastY = y;
      withActiveLayer(ctx, (lctx) => {
        const size = id === 'pencil' ? 1 : Number(ctx.options.brushSize ?? 8);
        const hardness = id === 'pencil' ? 100 : Number(ctx.options.brushHardness ?? 80);
        const opacity = Number(ctx.options.brushOpacity ?? 100) / 100;
        drawBrushStamp(lctx, x, y, size, hardness, ctx.primary, opacity);
      }, { erase: eraser });
      ctx.onRequestRender();
    },
    onPointerMove(ctx, x, y) {
      if (!state.dragging) return;
      withActiveLayer(ctx, (lctx) => {
        const size = id === 'pencil' ? 1 : Number(ctx.options.brushSize ?? 8);
        const hardness = id === 'pencil' ? 100 : Number(ctx.options.brushHardness ?? 80);
        const opacity = Number(ctx.options.brushOpacity ?? 100) / 100;
        strokeLine(lctx, state.lastX, state.lastY, x, y, size, hardness, ctx.primary, opacity);
      }, { erase: eraser });
      state.lastX = x;
      state.lastY = y;
      ctx.onRequestRender();
    },
    onPointerUp(ctx) {
      if (!state.dragging) return;
      state.dragging = false;
      ctx.commitHistory(eraser ? 'Erase' : id === 'pencil' ? 'Pencil' : 'Brush');
    },
  };
}

function floodFillAt(ctx: ToolContext, x: number, y: number): void {
  const layer = ctx.doc.activeLayer;
  if (!layer) return;
  const p = clampDocPoint(ctx.doc, x, y);
  const data = layer.ctx.getImageData(0, 0, ctx.doc.width, ctx.doc.height);
  const mask = floodFillMask(
    data,
    p.x,
    p.y,
    Number(ctx.options.tolerance ?? 32),
    ctx.options.contiguous !== false,
  );
  const filled = fillImageData(data, ctx.primary, ctx.selection.isEmpty() ? mask : undefined);
  if (!ctx.selection.isEmpty()) {
    const sel = ctx.selection.ctx.getImageData(0, 0, ctx.doc.width, ctx.doc.height);
    for (let i = 0; i < filled.data.length; i += 4) {
      if (sel.data[i + 3] === 0) {
        filled.data[i] = data.data[i];
        filled.data[i + 1] = data.data[i + 1];
        filled.data[i + 2] = data.data[i + 2];
        filled.data[i + 3] = data.data[i + 3];
      }
    }
  }
  layer.ctx.putImageData(filled, 0, 0);
}

const bucketTool: Tool = {
  id: 'bucket',
  cursor: 'crosshair',
  onPointerDown(ctx, x, y) {
    floodFillAt(ctx, x, y);
    ctx.commitHistory('Fill');
    ctx.onRequestRender();
  },
};

const fillPaintTool: Tool = {
  id: 'fill-paint',
  cursor: 'crosshair',
  onPointerDown(_ctx, x, y) {
    state.dragging = true;
    state.startX = x;
    state.startY = y;
    state.lastX = x;
    state.lastY = y;
  },
  onPointerMove(ctx, x, y) {
    if (!state.dragging) return;
    withActiveLayer(ctx, (lctx) => {
      const size = Number(ctx.options.brushSize ?? 16);
      const opacity = Number(ctx.options.brushOpacity ?? 100) / 100;
      strokeLine(lctx, state.lastX, state.lastY, x, y, size, 100, ctx.primary, opacity);
    });
    state.lastX = x;
    state.lastY = y;
    ctx.onRequestRender();
  },
  onPointerUp(ctx, x, y) {
    if (!state.dragging) return;
    state.dragging = false;
    const moved = Math.hypot(x - state.startX, y - state.startY) >= 4;
    if (!moved) {
      floodFillAt(ctx, x, y);
      ctx.commitHistory('Fill');
    } else {
      ctx.commitHistory('Paint');
    }
    ctx.onRequestRender();
  },
};

const gradientTool: Tool = {
  id: 'gradient',
  cursor: 'crosshair',
  onPointerDown(_ctx, x, y) {
    state.dragging = true;
    state.startX = x;
    state.startY = y;
  },
  onPointerMove(ctx, x, y) {
    if (state.dragging) {
      state.lastX = x;
      state.lastY = y;
      ctx.onRequestRender();
    }
  },
  onPointerUp(ctx, x, y) {
    if (!state.dragging) return;
    state.dragging = false;
    const layer = ctx.doc.activeLayer;
    if (!layer) return;
    withActiveLayer(ctx, (lctx) => {
      const grad = lctx.createLinearGradient(state.startX, state.startY, x, y);
      const transparent = ctx.options.gradientTransparent === true;
      grad.addColorStop(0, `rgba(${ctx.primary.r},${ctx.primary.g},${ctx.primary.b},${ctx.primary.a / 255})`);
      grad.addColorStop(
        1,
        transparent
          ? `rgba(${ctx.secondary.r},${ctx.secondary.g},${ctx.secondary.b},0)`
          : `rgba(${ctx.secondary.r},${ctx.secondary.g},${ctx.secondary.b},${ctx.secondary.a / 255})`,
      );
      lctx.fillStyle = grad;
      lctx.fillRect(0, 0, ctx.doc.width, ctx.doc.height);
    });
    ctx.commitHistory('Gradient');
    ctx.onRequestRender();
  },
  drawOverlay(ctx2d, vt) {
    if (!state.dragging) return;
    ctx2d.save();
    ctx2d.strokeStyle = '#fff';
    ctx2d.lineWidth = 1 / vt.zoom;
    ctx2d.beginPath();
    ctx2d.moveTo(state.startX, state.startY);
    ctx2d.lineTo(state.lastX, state.lastY);
    ctx2d.stroke();
    ctx2d.restore();
  },
};

const cloneTool: Tool = {
  id: 'clone',
  cursor: 'crosshair',
  onPointerDown(ctx, x, y, e) {
    if (e.altKey || e.ctrlKey) {
      ctx.setCloneSource({ x, y });
      return;
    }
    if (!ctx.cloneSource) return;
    state.dragging = true;
    state.lastX = x;
    state.lastY = y;
  },
  onPointerMove(ctx, x, y) {
    if (!state.dragging || !ctx.cloneSource) return;
    const layer = ctx.doc.activeLayer;
    if (!layer) return;
    const size = Number(ctx.options.brushSize ?? 16);
    withActiveLayer(ctx, (lctx) => {
      lctx.drawImage(
        layer.canvas,
        ctx.cloneSource!.x - size / 2,
        ctx.cloneSource!.y - size / 2,
        size,
        size,
        x - size / 2,
        y - size / 2,
        size,
        size,
      );
    });
    ctx.setCloneSource({ x: ctx.cloneSource.x + (x - state.lastX), y: ctx.cloneSource.y + (y - state.lastY) });
    state.lastX = x;
    state.lastY = y;
    ctx.onRequestRender();
  },
  onPointerUp(ctx) {
    if (!state.dragging) return;
    state.dragging = false;
    ctx.commitHistory('Clone');
  },
};

const recolorTool: Tool = {
  id: 'recolor',
  cursor: 'crosshair',
  onPointerDown(ctx, x, y) {
    state.dragging = true;
    state.lastX = x;
    state.lastY = y;
    recolorAt(ctx, x, y);
  },
  onPointerMove(ctx, x, y) {
    if (!state.dragging) return;
    recolorAt(ctx, x, y);
    state.lastX = x;
    state.lastY = y;
  },
  onPointerUp(ctx) {
    if (!state.dragging) return;
    state.dragging = false;
    ctx.commitHistory('Recolor');
  },
};

function recolorAt(ctx: ToolContext, x: number, y: number): void {
  const layer = ctx.doc.activeLayer;
  if (!layer) return;
  const size = Number(ctx.options.brushSize ?? 16);
  const tol = Number(ctx.options.tolerance ?? 32);
  const data = layer.ctx.getImageData(0, 0, ctx.doc.width, ctx.doc.height);
  const r0 = Math.max(0, Math.floor(x - size / 2));
  const c0 = Math.max(0, Math.floor(y - size / 2));
  const w = Math.min(ctx.doc.width - r0, size);
  const h = Math.min(ctx.doc.height - c0, size);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const px = r0 + dx;
      const py = c0 + dy;
      const i = (py * ctx.doc.width + px) * 4;
      const dist =
        Math.abs(data.data[i] - ctx.primary.r) +
        Math.abs(data.data[i + 1] - ctx.primary.g) +
        Math.abs(data.data[i + 2] - ctx.primary.b);
      if (dist <= tol * 3) {
        data.data[i] = ctx.secondary.r;
        data.data[i + 1] = ctx.secondary.g;
        data.data[i + 2] = ctx.secondary.b;
      }
    }
  }
  layer.ctx.putImageData(data, 0, 0);
  ctx.onRequestRender();
}

const pickerTool: Tool = {
  id: 'picker',
  cursor: 'crosshair',
  onPointerDown(ctx, x, y) {
    const layer = ctx.doc.activeLayer;
    if (!layer) return;
    const p = clampDocPoint(ctx.doc, x, y);
    const d = layer.ctx.getImageData(p.x, p.y, 1, 1).data;
    ctx.onPickColor({ r: d[0], g: d[1], b: d[2], a: d[3] });
  },
};

const shapeTool = (id: ToolId): Tool => ({
  id,
  cursor: 'crosshair',
  onPointerDown(_ctx, x, y) {
    state.dragging = true;
    state.startX = x;
    state.startY = y;
    state.overlayRect = { x, y, w: 0, h: 0 };
  },
  onPointerMove(ctx, x, y) {
    if (!state.dragging) return;
    state.overlayRect = normalizeRect(state.startX, state.startY, x, y);
    ctx.onRequestRender();
  },
  onPointerUp(ctx, x, y) {
    if (!state.dragging) return;
    state.dragging = false;
    const rect = normalizeRect(state.startX, state.startY, x, y);
    const layer = ctx.doc.activeLayer;
    if (!layer || (rect.w < 1 && rect.h < 1)) return;
    withActiveLayer(ctx, (lctx) => {
      lctx.strokeStyle = `rgba(${ctx.primary.r},${ctx.primary.g},${ctx.primary.b},${ctx.primary.a / 255})`;
      lctx.fillStyle = `rgba(${ctx.secondary.r},${ctx.secondary.g},${ctx.secondary.b},${ctx.secondary.a / 255})`;
      lctx.lineWidth = Number(ctx.options.strokeWidth ?? 2);
      if (id === 'rect-shape') {
        if (ctx.options.shapeFill) lctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        lctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
      } else if (id === 'ellipse-shape') {
        lctx.beginPath();
        lctx.ellipse(rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w / 2, rect.h / 2, 0, 0, Math.PI * 2);
        if (ctx.options.shapeFill) lctx.fill();
        lctx.stroke();
      } else if (id === 'line-shape') {
        lctx.beginPath();
        lctx.moveTo(state.startX, state.startY);
        lctx.lineTo(x, y);
        lctx.stroke();
      }
    });
    state.overlayRect = null;
    ctx.commitHistory('Shape');
    ctx.onRequestRender();
  },
  drawOverlay(ctx2d, vt) {
    if (!state.overlayRect) return;
    const r = state.overlayRect;
    ctx2d.save();
    ctx2d.strokeStyle = '#fff';
    ctx2d.lineWidth = 1 / vt.zoom;
    if (id === 'ellipse-shape') {
      ctx2d.beginPath();
      ctx2d.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
      ctx2d.stroke();
    } else {
      ctx2d.strokeRect(r.x, r.y, r.w, r.h);
    }
    ctx2d.restore();
  },
});

const freeformTool: Tool = {
  id: 'freeform',
  cursor: 'crosshair',
  onPointerDown(_ctx, x, y) {
    state.dragging = true;
    state.points = [{ x, y }];
  },
  onPointerMove(ctx, x, y) {
    if (!state.dragging) return;
    state.points.push({ x, y });
    ctx.onRequestRender();
  },
  onPointerUp(ctx) {
    if (!state.dragging || state.points.length < 2) {
      state.dragging = false;
      return;
    }
    state.dragging = false;
    withActiveLayer(ctx, (lctx) => {
      lctx.strokeStyle = `rgba(${ctx.primary.r},${ctx.primary.g},${ctx.primary.b},${ctx.primary.a / 255})`;
      lctx.lineWidth = Number(ctx.options.strokeWidth ?? 2);
      lctx.beginPath();
      lctx.moveTo(state.points[0].x, state.points[0].y);
      for (let i = 1; i < state.points.length; i++) lctx.lineTo(state.points[i].x, state.points[i].y);
      lctx.stroke();
    });
    state.points = [];
    ctx.commitHistory('Freeform');
    ctx.onRequestRender();
  },
};

const DEFAULT_TEXT_BOX = { w: 160, h: 48 };

export function fontSizeFromTextBoxHeight(boxHeight: number): number {
  return Math.round(Math.max(8, Math.min(512, boxHeight * 0.85)));
}

const textTool: Tool = {
  id: 'text',
  cursor: 'crosshair',
  onPointerDown(_ctx, x, y) {
    state.dragging = true;
    state.startX = x;
    state.startY = y;
    state.overlayRect = { x, y, w: 0, h: 0 };
  },
  onPointerMove(ctx, x, y) {
    if (!state.dragging) return;
    state.overlayRect = normalizeRect(state.startX, state.startY, x, y);
    ctx.onRequestRender();
  },
  onPointerUp(ctx, x, y) {
    if (!state.dragging) return;
    state.dragging = false;
    let rect = normalizeRect(state.startX, state.startY, x, y);
    if (rect.w < 4 && rect.h < 4) {
      rect = {
        x: state.startX,
        y: state.startY,
        w: DEFAULT_TEXT_BOX.w,
        h: DEFAULT_TEXT_BOX.h,
      };
    }
    rect = clampSelectionRect(rect, ctx.doc.width, ctx.doc.height);
    state.overlayRect = null;
    if (rect.w <= 0 || rect.h <= 0 || !ctx.doc.activeLayer) return;
    const fontSize = fontSizeFromTextBoxHeight(rect.h);
    ctx.onBeginTextEdit?.(rect, fontSize);
    ctx.onRequestRender();
  },
  drawOverlay(ctx2d, vt) {
    if (!state.overlayRect) return;
    const r = state.overlayRect;
    ctx2d.save();
    ctx2d.strokeStyle = '#fff';
    ctx2d.lineWidth = 1 / vt.zoom;
    ctx2d.setLineDash([4 / vt.zoom, 4 / vt.zoom]);
    ctx2d.strokeRect(r.x, r.y, r.w, r.h);
    ctx2d.restore();
  },
};

export interface TextPlacementOptions {
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
}

export function placeTextOnDocument(
  ctx: ToolContext,
  x: number,
  y: number,
  text: string,
  opts?: TextPlacementOptions,
): void {
  const value = text.trim();
  if (!value) return;
  const fontSize = opts?.fontSize ?? Number(ctx.options.fontSize ?? 24);
  const bold = opts?.bold ?? ctx.options.textBold === true;
  const italic = opts?.italic ?? ctx.options.textItalic === true;
  withActiveLayer(ctx, (lctx) => {
    lctx.font = `${bold ? 'bold ' : ''}${italic ? 'italic ' : ''}${fontSize}px sans-serif`;
    lctx.fillStyle = `rgba(${ctx.primary.r},${ctx.primary.g},${ctx.primary.b},${ctx.primary.a / 255})`;
    lctx.textBaseline = 'top';
    const lineHeight = fontSize * 1.2;
    for (const [i, line] of value.split('\n').entries()) {
      lctx.fillText(line, x, y + i * lineHeight);
    }
  });
  ctx.commitHistory('Text');
  ctx.onRequestRender();
}

type CropAspect = 'free' | '1:1' | '4:3' | '16:9' | '3:2';

function constrainCropRect(rect: SelectionRect, aspect: CropAspect): SelectionRect {
  if (aspect === 'free' || rect.w <= 0 || rect.h <= 0) return rect;
  const ratio = aspect === '1:1' ? 1 : aspect === '4:3' ? 4 / 3 : aspect === '16:9' ? 16 / 9 : 3 / 2;
  let { w, h } = rect;
  if (w / h > ratio) w = h * ratio;
  else h = w / ratio;
  return { x: rect.x, y: rect.y, w, h };
}

let pendingCropRect: SelectionRect | null = null;

export function getPendingCropRect(): SelectionRect | null {
  return pendingCropRect;
}

export function clearPendingCropRect(): void {
  pendingCropRect = null;
  state.overlayRect = null;
}

const cropTool: Tool = {
  id: 'crop',
  cursor: 'crosshair',
  onPointerDown(ctx, x, y) {
    state.startX = x;
    state.startY = y;
    state.dragging = true;
    pendingCropRect = null;
    state.overlayRect = { x, y, w: 0, h: 0 };
  },
  onPointerMove(ctx, x, y) {
    if (!state.dragging) return;
    const aspect = (ctx.options.cropAspect as CropAspect) ?? 'free';
    let rect = normalizeRect(state.startX, state.startY, x, y);
    rect = constrainCropRect(rect, aspect);
    state.overlayRect = rect;
    ctx.onRequestRender();
  },
  onPointerUp(ctx, x, y) {
    if (!state.dragging) return;
    state.dragging = false;
    const aspect = (ctx.options.cropAspect as CropAspect) ?? 'free';
    let rect = normalizeRect(state.startX, state.startY, x, y);
    rect = clampSelectionRect(constrainCropRect(rect, aspect), ctx.doc.width, ctx.doc.height);
    state.overlayRect = rect.w > 2 && rect.h > 2 ? rect : null;
    pendingCropRect = state.overlayRect;
    ctx.onRequestRender();
  },
  drawOverlay(ctx2d, vt) {
    const r = state.overlayRect ?? pendingCropRect;
    if (!r) return;
    ctx2d.save();
    ctx2d.strokeStyle = '#fff';
    ctx2d.lineWidth = 2 / vt.zoom;
    ctx2d.setLineDash([6 / vt.zoom, 4 / vt.zoom]);
    ctx2d.strokeRect(r.x, r.y, r.w, r.h);
    ctx2d.fillStyle = 'rgba(0,0,0,0.35)';
    const dw = ctx2d.canvas.width;
    const dh = ctx2d.canvas.height;
    ctx2d.restore();
    void dw;
    void dh;
  },
};

const panTool: Tool = {
  id: 'pan',
  cursor: 'grab',
};

const zoomTool: Tool = {
  id: 'zoom',
  cursor: 'zoom-in',
};

export const TOOLS: Record<ToolId, Tool> = {
  move: moveSelectionTool,
  'rect-select': rectSelectTool,
  'ellipse-select': ellipseSelectTool,
  lasso: lassoTool,
  'magic-wand': magicWandTool,
  'move-pixels': movePixelsTool,
  pencil: paintTool('pencil', false),
  brush: paintTool('brush', false),
  eraser: paintTool('eraser', true),
  bucket: bucketTool,
  'fill-paint': fillPaintTool,
  gradient: gradientTool,
  clone: cloneTool,
  recolor: recolorTool,
  picker: pickerTool,
  text: textTool,
  'rect-shape': shapeTool('rect-shape'),
  'ellipse-shape': shapeTool('ellipse-shape'),
  'line-shape': shapeTool('line-shape'),
  freeform: freeformTool,
  crop: cropTool,
  pan: panTool,
  zoom: zoomTool,
};

export const TOOL_LABELS: Record<ToolId, string> = {
  'rect-select': 'Rectangle select',
  'ellipse-select': 'Ellipse select',
  lasso: 'Lasso',
  'magic-wand': 'Magic wand',
  move: 'Move',
  'move-pixels': 'Move pixels',
  pencil: 'Pencil',
  brush: 'Brush',
  eraser: 'Eraser',
  'fill-paint': 'Paint bucket',
  bucket: 'Fill bucket',
  gradient: 'Gradient',
  clone: 'Clone stamp',
  recolor: 'Recolor',
  picker: 'Color picker',
  'rect-shape': 'Rectangle',
  'ellipse-shape': 'Ellipse',
  'line-shape': 'Line',
  freeform: 'Freeform',
  text: 'Text',
  crop: 'Crop',
  pan: 'Pan',
  zoom: 'Zoom',
};

export const TOOL_GROUPS: { label: string; tools: ToolId[] }[] = [
  { label: 'Selection', tools: ['rect-select', 'ellipse-select', 'lasso', 'magic-wand', 'move', 'move-pixels'] },
  { label: 'Paint', tools: ['pencil', 'brush', 'eraser', 'fill-paint', 'bucket', 'gradient', 'clone', 'recolor', 'picker'] },
  { label: 'Shapes', tools: ['rect-shape', 'ellipse-shape', 'line-shape', 'freeform', 'text'] },
  { label: 'Image', tools: ['crop'] },
  { label: 'View', tools: ['pan', 'zoom'] },
];

export type { ToolId, Tool, ToolContext };
