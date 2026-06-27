export type SelectionCombineMode = 'replace' | 'add' | 'subtract' | 'intersect';

export interface SelectionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class SelectionMask {
  width: number;
  height: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  /** Marching ants animation offset */
  dashOffset = 0;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d')!;
  }

  clear(): void {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  isEmpty(): boolean {
    const d = this.ctx.getImageData(0, 0, this.width, this.height).data;
    for (let i = 3; i < d.length; i += 4) {
      if (d[i] > 0) return false;
    }
    return true;
  }

  combine(other: SelectionMask, mode: SelectionCombineMode): void {
    const a = this.ctx.getImageData(0, 0, this.width, this.height);
    const b = other.ctx.getImageData(0, 0, this.width, this.height);
    const out = new ImageData(this.width, this.height);
    for (let i = 0; i < a.data.length; i += 4) {
      const av = a.data[i + 3] > 0 ? 1 : 0;
      const bv = b.data[i + 3] > 0 ? 1 : 0;
      let v = 0;
      switch (mode) {
        case 'add':
          v = av || bv ? 1 : 0;
          break;
        case 'subtract':
          v = av && !bv ? 1 : 0;
          break;
        case 'intersect':
          v = av && bv ? 1 : 0;
          break;
        default:
          v = bv;
      }
      out.data[i + 3] = v ? 255 : 0;
    }
    this.ctx.putImageData(out, 0, 0);
  }

  setRect(rect: SelectionRect, mode: SelectionCombineMode = 'replace'): void {
    const tmp = new SelectionMask(this.width, this.height);
    tmp.ctx.fillStyle = '#fff';
    tmp.ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    if (mode === 'replace') this.clear();
    this.combine(tmp, mode);
  }

  setEllipse(rect: SelectionRect, mode: SelectionCombineMode = 'replace'): void {
    const tmp = new SelectionMask(this.width, this.height);
    tmp.ctx.fillStyle = '#fff';
    tmp.ctx.beginPath();
    tmp.ctx.ellipse(rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w / 2, rect.h / 2, 0, 0, Math.PI * 2);
    tmp.ctx.fill();
    if (mode === 'replace') this.clear();
    this.combine(tmp, mode);
  }

  setFromImageData(data: ImageData, mode: SelectionCombineMode = 'replace'): void {
    const tmp = new SelectionMask(this.width, this.height);
    tmp.ctx.putImageData(data, 0, 0);
    if (mode === 'replace') this.clear();
    this.combine(tmp, mode);
  }

  private buildMarchingAntsCanvas(offset: number): HTMLCanvasElement {
    const src = this.ctx.getImageData(0, 0, this.width, this.height);
    const out = new ImageData(this.width, this.height);
    const w = this.width;
    const h = this.height;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (src.data[i + 3] === 0) continue;
        const onEdge =
          x === 0 ||
          src.data[i - 4 + 3] === 0 ||
          x === w - 1 ||
          src.data[i + 4 + 3] === 0 ||
          y === 0 ||
          src.data[i - w * 4 + 3] === 0 ||
          y === h - 1 ||
          src.data[i + w * 4 + 3] === 0;
        if (!onEdge) continue;
        const dark = (x + y + offset) % 8 < 4;
        const v = dark ? 0 : 255;
        out.data[i] = v;
        out.data[i + 1] = v;
        out.data[i + 2] = v;
        out.data[i + 3] = 255;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.putImageData(out, 0, 0);
    return canvas;
  }

  contains(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return false;
    const d = this.ctx.getImageData(x, y, 1, 1).data;
    return d[3] > 0;
  }

  drawMarchingAnts(targetCtx: CanvasRenderingContext2D): void {
    if (this.isEmpty()) return;
    targetCtx.save();
    targetCtx.globalAlpha = 0.1;
    targetCtx.fillStyle = '#0078d4';
    targetCtx.drawImage(this.canvas, 0, 0);
    targetCtx.globalAlpha = 1;
    targetCtx.drawImage(this.buildMarchingAntsCanvas(this.dashOffset), 0, 0);
    targetCtx.restore();
  }

  clipContext(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.drawImage(this.canvas, 0, 0);
  }

  unclipContext(ctx: CanvasRenderingContext2D): void {
    ctx.restore();
  }
}

export interface FloatingSelection {
  x: number;
  y: number;
  canvas: HTMLCanvasElement;
  mask: SelectionMask;
}
