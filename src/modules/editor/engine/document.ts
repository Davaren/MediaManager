import type { BlendMode, LayerMeta } from '../../../shared/types';
import { randomId } from '../../../shared/randomId';

export interface EditorLayer {
  meta: LayerMeta;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

export function createLayerCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function createLayer(
  meta: LayerMeta,
  width: number,
  height: number,
  image?: CanvasImageSource,
): EditorLayer {
  const canvas = createLayerCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  if (image) {
    ctx.drawImage(image, 0, 0, width, height);
  }
  return { meta, canvas, ctx };
}

export function cloneLayerData(layer: EditorLayer): ImageData {
  return layer.ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
}

export function putLayerData(layer: EditorLayer, data: ImageData, x = 0, y = 0): void {
  layer.ctx.putImageData(data, x, y);
}

export function newLayerId(): string {
  return randomId();
}

export function defaultLayerName(index: number): string {
  return index === 0 ? 'Background' : `Layer ${index}`;
}

export interface DocumentSnapshot {
  width: number;
  height: number;
  layers: { meta: LayerMeta; imageData: ImageData }[];
  activeLayerId: string;
}

export class EditorDocument {
  width: number;
  height: number;
  layers: EditorLayer[] = [];
  activeLayerId: string;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.activeLayerId = '';
  }

  get activeLayer(): EditorLayer | undefined {
    return this.layers.find((l) => l.meta.id === this.activeLayerId);
  }

  setActiveLayer(id: string): void {
    if (this.layers.some((l) => l.meta.id === id)) this.activeLayerId = id;
  }

  addLayer(name?: string, image?: CanvasImageSource, insertAt?: number): EditorLayer {
    const meta: LayerMeta = {
      id: newLayerId(),
      name: name ?? defaultLayerName(this.layers.length),
      opacity: 1,
      blendMode: 'normal' as BlendMode,
      visible: true,
    };
    const layer = createLayer(meta, this.width, this.height, image);
    if (insertAt !== undefined) this.layers.splice(insertAt, 0, layer);
    else this.layers.push(layer);
    this.activeLayerId = meta.id;
    return layer;
  }

  duplicateLayer(id: string): EditorLayer | null {
    const src = this.layers.find((l) => l.meta.id === id);
    if (!src) return null;
    const idx = this.layers.indexOf(src);
    const meta: LayerMeta = {
      ...src.meta,
      id: newLayerId(),
      name: `${src.meta.name} copy`,
    };
    const layer = createLayer(meta, this.width, this.height);
    layer.ctx.drawImage(src.canvas, 0, 0);
    this.layers.splice(idx + 1, 0, layer);
    this.activeLayerId = meta.id;
    return layer;
  }

  deleteLayer(id: string): boolean {
    if (this.layers.length <= 1) return false;
    const idx = this.layers.findIndex((l) => l.meta.id === id);
    if (idx < 0) return false;
    this.layers.splice(idx, 1);
    if (this.activeLayerId === id) {
      this.activeLayerId = this.layers[Math.max(0, idx - 1)].meta.id;
    }
    return true;
  }

  moveLayer(id: string, toIndex: number): void {
    const from = this.layers.findIndex((l) => l.meta.id === id);
    if (from < 0) return;
    const [layer] = this.layers.splice(from, 1);
    this.layers.splice(Math.max(0, Math.min(toIndex, this.layers.length)), 0, layer);
  }

  mergeDown(id: string): boolean {
    const idx = this.layers.findIndex((l) => l.meta.id === id);
    if (idx <= 0) return false;
    const top = this.layers[idx];
    const bottom = this.layers[idx - 1];
    bottom.ctx.globalAlpha = 1;
    bottom.ctx.globalCompositeOperation = 'source-over';
    bottom.ctx.drawImage(top.canvas, 0, 0);
    this.layers.splice(idx, 1);
    this.activeLayerId = bottom.meta.id;
    return true;
  }

  flatten(): void {
    const flat = createLayer(
      {
        id: newLayerId(),
        name: 'Background',
        opacity: 1,
        blendMode: 'normal',
        visible: true,
      },
      this.width,
      this.height,
    );
    for (const layer of this.layers) {
      if (!layer.meta.visible) continue;
      flat.ctx.globalAlpha = layer.meta.opacity;
      flat.ctx.globalCompositeOperation = 'source-over';
      flat.ctx.drawImage(layer.canvas, 0, 0);
    }
    this.layers = [flat];
    this.activeLayerId = flat.meta.id;
  }

  snapshot(): DocumentSnapshot {
    return {
      width: this.width,
      height: this.height,
      activeLayerId: this.activeLayerId,
      layers: this.layers.map((l) => ({
        meta: { ...l.meta },
        imageData: cloneLayerData(l),
      })),
    };
  }

  restore(snapshot: DocumentSnapshot): void {
    this.width = snapshot.width;
    this.height = snapshot.height;
    this.activeLayerId = snapshot.activeLayerId;
    this.layers = snapshot.layers.map(({ meta, imageData }) => {
      const layer = createLayer(meta, snapshot.width, snapshot.height);
      putLayerData(layer, imageData);
      return layer;
    });
  }

  resize(newW: number, newH: number): void {
    for (const layer of this.layers) {
      const tmp = createLayerCanvas(newW, newH);
      const tctx = tmp.getContext('2d')!;
      tctx.drawImage(layer.canvas, 0, 0, newW, newH);
      layer.canvas.width = newW;
      layer.canvas.height = newH;
      layer.ctx.drawImage(tmp, 0, 0);
    }
    this.width = newW;
    this.height = newH;
  }

  resizeCanvas(newW: number, newH: number, offsetX: number, offsetY: number): void {
    for (const layer of this.layers) {
      const tmp = createLayerCanvas(newW, newH);
      const tctx = tmp.getContext('2d')!;
      tctx.drawImage(layer.canvas, offsetX, offsetY);
      layer.canvas.width = newW;
      layer.canvas.height = newH;
      layer.ctx.drawImage(tmp, 0, 0);
    }
    this.width = newW;
    this.height = newH;
  }

  rotate90(clockwise: boolean): void {
    const newW = this.height;
    const newH = this.width;
    for (const layer of this.layers) {
      const tmp = createLayerCanvas(newW, newH);
      const tctx = tmp.getContext('2d')!;
      tctx.translate(newW / 2, newH / 2);
      tctx.rotate(clockwise ? Math.PI / 2 : -Math.PI / 2);
      tctx.drawImage(layer.canvas, -this.width / 2, -this.height / 2);
      layer.canvas.width = newW;
      layer.canvas.height = newH;
      layer.ctx.drawImage(tmp, 0, 0);
    }
    this.width = newW;
    this.height = newH;
  }

  flip(horizontal: boolean): void {
    for (const layer of this.layers) {
      const tmp = createLayerCanvas(this.width, this.height);
      const tctx = tmp.getContext('2d')!;
      tctx.translate(horizontal ? this.width : 0, horizontal ? 0 : this.height);
      tctx.scale(horizontal ? -1 : 1, horizontal ? 1 : -1);
      tctx.drawImage(layer.canvas, 0, 0);
      layer.ctx.clearRect(0, 0, this.width, this.height);
      layer.ctx.drawImage(tmp, 0, 0);
    }
  }

  crop(x: number, y: number, w: number, h: number): void {
    for (const layer of this.layers) {
      const data = layer.ctx.getImageData(x, y, w, h);
      layer.canvas.width = w;
      layer.canvas.height = h;
      layer.ctx.putImageData(data, 0, 0);
    }
    this.width = w;
    this.height = h;
  }
}
