import { canvasCompositeOp, needsManualBlend } from './blend';
import type { EditorDocument } from './document';

export interface ViewTransform {
  zoom: number;
  panX: number;
  panY: number;
}

export function screenToDoc(
  vt: ViewTransform,
  sx: number,
  sy: number,
  rect: DOMRect,
  docWidth: number,
  docHeight: number,
): { x: number; y: number } {
  const cx = sx - rect.left;
  const cy = sy - rect.top;
  const docX = (cx - vt.panX - rect.width / 2) / vt.zoom + docWidth / 2;
  const docY = (cy - vt.panY - rect.height / 2) / vt.zoom + docHeight / 2;
  return { x: docX, y: docY };
}

export function docToContainer(
  vt: ViewTransform,
  docX: number,
  docY: number,
  containerWidth: number,
  containerHeight: number,
  docWidth: number,
  docHeight: number,
): { x: number; y: number } {
  return {
    x: (docX - docWidth / 2) * vt.zoom + containerWidth / 2 + vt.panX,
    y: (docY - docHeight / 2) * vt.zoom + containerHeight / 2 + vt.panY,
  };
}

let scratchCanvas: HTMLCanvasElement | null = null;
let scratchBlendBuffer: ImageData | null = null;

function getScratchCanvas(width: number, height: number): HTMLCanvasElement {
  if (!scratchCanvas) scratchCanvas = document.createElement('canvas');
  if (scratchCanvas.width !== width || scratchCanvas.height !== height) {
    scratchCanvas.width = width;
    scratchCanvas.height = height;
    scratchBlendBuffer = null;
  }
  return scratchCanvas;
}

export function compositeDocument(
  doc: EditorDocument,
  targetCtx: CanvasRenderingContext2D,
  targetW: number,
  targetH: number,
): void {
  targetCtx.clearRect(0, 0, targetW, targetH);
  const scaleX = targetW / doc.width;
  const scaleY = targetH / doc.height;

  const scratch = getScratchCanvas(doc.width, doc.height);
  const scratchCtx = scratch.getContext('2d')!;

  for (const layer of doc.layers) {
    if (!layer.meta.visible || layer.meta.opacity <= 0) continue;

    if (needsManualBlend(layer.meta.blendMode)) {
      const base = scratchCtx.getImageData(0, 0, doc.width, doc.height);
      const blend = layer.ctx.getImageData(0, 0, doc.width, doc.height);
      if (
        !scratchBlendBuffer ||
        scratchBlendBuffer.width !== doc.width ||
        scratchBlendBuffer.height !== doc.height
      ) {
        scratchBlendBuffer = new ImageData(doc.width, doc.height);
      }
      const out = scratchBlendBuffer;
      for (let i = 0; i < base.data.length; i += 4) {
        const o = (blend.data[i + 3] / 255) * layer.meta.opacity;
        out.data[i] = Math.round(base.data[i] * (1 - o) + blend.data[i] * o);
        out.data[i + 1] = Math.round(base.data[i + 1] * (1 - o) + blend.data[i + 1] * o);
        out.data[i + 2] = Math.round(base.data[i + 2] * (1 - o) + blend.data[i + 2] * o);
        out.data[i + 3] = Math.round(base.data[i + 3] * (1 - o) + blend.data[i + 3] * o);
      }
      scratchCtx.putImageData(out, 0, 0);
    } else {
      scratchCtx.globalAlpha = layer.meta.opacity;
      scratchCtx.globalCompositeOperation = canvasCompositeOp(layer.meta.blendMode);
      scratchCtx.drawImage(layer.canvas, 0, 0);
      scratchCtx.globalAlpha = 1;
      scratchCtx.globalCompositeOperation = 'source-over';
    }
  }

  targetCtx.imageSmoothingEnabled = scaleX < 1 || scaleY < 1;
  targetCtx.drawImage(scratch, 0, 0, doc.width, doc.height, 0, 0, targetW, targetH);
}

export function flattenDocument(doc: EditorDocument): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = doc.width;
  canvas.height = doc.height;
  const ctx = canvas.getContext('2d')!;
  compositeDocument(doc, ctx, doc.width, doc.height);
  return canvas;
}

export function canvasToBase64(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode canvas'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result as string;
        resolve(result.split(',')[1] ?? '');
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    }, 'image/png');
  });
}

export function base64ToImage(base64: string, contentType = 'image/png'): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = `data:${contentType};base64,${base64}`;
  });
}

function decodeImageSource(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to decode image from ${src}`));
    img.src = src;
  });
}

/** Load via fetch+blob so pixels are readable on canvas (avoids CORS taint). */
export async function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  if (url.startsWith('data:') || url.startsWith('blob:')) {
    return decodeImageSource(url);
  }

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load image from ${url} (${res.status})`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    return await decodeImageSource(objectUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
