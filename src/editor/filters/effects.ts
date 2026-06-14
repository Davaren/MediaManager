import { clampByte } from '../color';
import { cloneImageData } from './adjustments';

function convolve(data: ImageData, kernel: number[], size: number): ImageData {
  const out = cloneImageData(data);
  const { width, height } = data;
  const half = Math.floor(size / 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let ky = 0; ky < size; ky++) {
          for (let kx = 0; kx < size; kx++) {
            const px = Math.min(width - 1, Math.max(0, x + kx - half));
            const py = Math.min(height - 1, Math.max(0, y + ky - half));
            sum += data.data[(py * width + px) * 4 + c] * kernel[ky * size + kx];
          }
        }
        out.data[(y * width + x) * 4 + c] = clampByte(sum);
      }
    }
  }
  return out;
}

export function gaussianBlur(data: ImageData, radius: number): ImageData {
  const size = Math.max(3, radius * 2 + 1);
  const sigma = radius / 2;
  const kernel: number[] = [];
  let sum = 0;
  const half = Math.floor(size / 2);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = Math.exp(-((x - half) ** 2 + (y - half) ** 2) / (2 * sigma * sigma));
      kernel.push(v);
      sum += v;
    }
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
  return convolve(data, kernel, size);
}

export function boxBlur(data: ImageData, radius: number): ImageData {
  const size = Math.max(3, radius * 2 + 1);
  const v = 1 / (size * size);
  const kernel = new Array(size * size).fill(v);
  return convolve(data, kernel, size);
}

export function motionBlur(data: ImageData, distance: number, angleDeg: number): ImageData {
  const out = cloneImageData(data);
  const { width, height } = data;
  const angle = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let d = -distance; d <= distance; d++) {
        const sx = Math.round(x + dx * d);
        const sy = Math.round(y + dy * d);
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
        const i = (sy * width + sx) * 4;
        r += data.data[i];
        g += data.data[i + 1];
        b += data.data[i + 2];
        n++;
      }
      const i = (y * width + x) * 4;
      out.data[i] = clampByte(r / n);
      out.data[i + 1] = clampByte(g / n);
      out.data[i + 2] = clampByte(b / n);
    }
  }
  return out;
}

export function sharpen(data: ImageData, amount: number): ImageData {
  const kernel = [0, -amount, 0, -amount, 1 + 4 * amount, -amount, 0, -amount, 0];
  return convolve(data, kernel, 3);
}

export function unsharpMask(data: ImageData, radius: number, amount: number): ImageData {
  const blurred = gaussianBlur(data, radius);
  const out = cloneImageData(data);
  for (let i = 0; i < out.data.length; i += 4) {
    for (let j = 0; j < 3; j++) {
      out.data[i + j] = clampByte(data.data[i + j] + amount * (data.data[i + j] - blurred.data[i + j]));
    }
  }
  return out;
}

export function addNoise(data: ImageData, intensity: number): ImageData {
  const out = cloneImageData(data);
  for (let i = 0; i < out.data.length; i += 4) {
    const n = (Math.random() - 0.5) * intensity * 2;
    for (let j = 0; j < 3; j++) out.data[i + j] = clampByte(out.data[i + j] + n);
  }
  return out;
}

export function medianFilter(data: ImageData, radius: number): ImageData {
  const out = cloneImageData(data);
  const { width, height } = data;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        const vals: number[] = [];
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dx = -radius; dx <= radius; dx++) {
            const px = Math.min(width - 1, Math.max(0, x + dx));
            const py = Math.min(height - 1, Math.max(0, y + dy));
            vals.push(data.data[(py * width + px) * 4 + c]);
          }
        }
        vals.sort((a, b) => a - b);
        out.data[(y * width + x) * 4 + c] = vals[Math.floor(vals.length / 2)];
      }
    }
  }
  return out;
}

export function pixelate(data: ImageData, blockSize: number): ImageData {
  const out = cloneImageData(data);
  const { width, height } = data;
  for (let y = 0; y < height; y += blockSize) {
    for (let x = 0; x < width; x += blockSize) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let dy = 0; dy < blockSize && y + dy < height; dy++) {
        for (let dx = 0; dx < blockSize && x + dx < width; dx++) {
          const i = ((y + dy) * width + (x + dx)) * 4;
          r += data.data[i];
          g += data.data[i + 1];
          b += data.data[i + 2];
          n++;
        }
      }
      r = Math.round(r / n);
      g = Math.round(g / n);
      b = Math.round(b / n);
      for (let dy = 0; dy < blockSize && y + dy < height; dy++) {
        for (let dx = 0; dx < blockSize && x + dx < width; dx++) {
          const i = ((y + dy) * width + (x + dx)) * 4;
          out.data[i] = r;
          out.data[i + 1] = g;
          out.data[i + 2] = b;
        }
      }
    }
  }
  return out;
}

export function emboss(data: ImageData): ImageData {
  return convolve(data, [-2, -1, 0, -1, 1, 1, 0, 1, 2], 3);
}

export function edgeDetect(data: ImageData): ImageData {
  return convolve(data, [-1, -1, -1, -1, 8, -1, -1, -1, -1], 3);
}

export function vignette(data: ImageData, amount: number): ImageData {
  const out = cloneImageData(data);
  const { width, height } = data;
  const cx = width / 2;
  const cy = height / 2;
  const maxDist = Math.hypot(cx, cy);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const d = Math.hypot(x - cx, y - cy) / maxDist;
      const factor = 1 - amount * d * d;
      const i = (y * width + x) * 4;
      for (let j = 0; j < 3; j++) out.data[i + j] = clampByte(out.data[i + j] * factor);
    }
  }
  return out;
}

export function glow(data: ImageData, radius: number): ImageData {
  const blurred = gaussianBlur(data, radius);
  const out = cloneImageData(data);
  for (let i = 0; i < out.data.length; i += 4) {
    for (let j = 0; j < 3; j++) {
      out.data[i + j] = clampByte(Math.min(255, data.data[i + j] + blurred.data[i + j] * 0.5));
    }
  }
  return out;
}

export function radialBlur(data: ImageData, strength: number): ImageData {
  const out = cloneImageData(data);
  const { width, height } = data;
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const angle = Math.atan2(y - cy, x - cx);
      const dist = Math.hypot(x - cx, y - cy);
      const samples = Math.max(2, Math.round(strength));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let s = 0; s < samples; s++) {
        const t = s / samples;
        const sx = Math.round(cx + Math.cos(angle + t * 0.1) * dist);
        const sy = Math.round(cy + Math.sin(angle + t * 0.1) * dist);
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
        const i = (sy * width + sx) * 4;
        r += data.data[i];
        g += data.data[i + 1];
        b += data.data[i + 2];
      }
      const i = (y * width + x) * 4;
      out.data[i] = clampByte(r / samples);
      out.data[i + 1] = clampByte(g / samples);
      out.data[i + 2] = clampByte(b / samples);
    }
  }
  return out;
}

export function zoomBlur(data: ImageData, strength: number): ImageData {
  const out = cloneImageData(data);
  const { width, height } = data;
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const samples = Math.max(2, Math.round(strength));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let s = 0; s < samples; s++) {
        const t = s / samples;
        const sx = Math.round(cx + (x - cx) * (1 - t * 0.05));
        const sy = Math.round(cy + (y - cy) * (1 - t * 0.05));
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
        const i = (sy * width + sx) * 4;
        r += data.data[i];
        g += data.data[i + 1];
        b += data.data[i + 2];
      }
      const i = (y * width + x) * 4;
      out.data[i] = clampByte(r / samples);
      out.data[i + 1] = clampByte(g / samples);
      out.data[i + 2] = clampByte(b / samples);
    }
  }
  return out;
}

export function twist(data: ImageData, angle: number): ImageData {
  const out = cloneImageData(data);
  const { width, height } = data;
  const cx = width / 2;
  const cy = height / 2;
  const maxDist = Math.hypot(cx, cy);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx) + (angle * Math.PI) / 180 * (dist / maxDist);
      const sx = Math.round(cx + Math.cos(a) * dist);
      const sy = Math.round(cy + Math.sin(a) * dist);
      const i = (y * width + x) * 4;
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
      const si = (sy * width + sx) * 4;
      out.data[i] = data.data[si];
      out.data[i + 1] = data.data[si + 1];
      out.data[i + 2] = data.data[si + 2];
      out.data[i + 3] = data.data[si + 3];
    }
  }
  return out;
}

export function bulge(data: ImageData, amount: number): ImageData {
  const out = cloneImageData(data);
  const { width, height } = data;
  const cx = width / 2;
  const cy = height / 2;
  const maxDist = Math.hypot(cx, cy);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      const t = dist / maxDist;
      const scale = 1 + amount * (1 - t * t);
      const sx = Math.round(cx + dx / scale);
      const sy = Math.round(cy + dy / scale);
      const i = (y * width + x) * 4;
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
      const si = (sy * width + sx) * 4;
      out.data[i] = data.data[si];
      out.data[i + 1] = data.data[si + 1];
      out.data[i + 2] = data.data[si + 2];
      out.data[i + 3] = data.data[si + 3];
    }
  }
  return out;
}

export function frostedGlass(data: ImageData, blockSize: number): ImageData {
  return pixelate(boxBlur(data, 2), blockSize);
}

export function outline(data: ImageData, threshold: number): ImageData {
  const edges = edgeDetect(data);
  const out = cloneImageData(data);
  for (let i = 0; i < out.data.length; i += 4) {
    const v = edges.data[i] > threshold ? 0 : 255;
    out.data[i] = out.data[i + 1] = out.data[i + 2] = v;
  }
  return out;
}

export function oilPainting(data: ImageData, radius: number, intensity: number): ImageData {
  const out = cloneImageData(data);
  const { width, height } = data;
  const levels = Math.max(4, intensity);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const hist = new Array(levels).fill(0);
      const rSum = new Array(levels).fill(0);
      const gSum = new Array(levels).fill(0);
      const bSum = new Array(levels).fill(0);
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const px = Math.min(width - 1, Math.max(0, x + dx));
          const py = Math.min(height - 1, Math.max(0, y + dy));
          const i = (py * width + px) * 4;
          const level = Math.floor(((data.data[i] + data.data[i + 1] + data.data[i + 2]) / 3 / 255) * (levels - 1));
          hist[level]++;
          rSum[level] += data.data[i];
          gSum[level] += data.data[i + 1];
          bSum[level] += data.data[i + 2];
        }
      }
      let maxIdx = 0;
      for (let l = 1; l < levels; l++) if (hist[l] > hist[maxIdx]) maxIdx = l;
      const oi = (y * width + x) * 4;
      const n = hist[maxIdx] || 1;
      out.data[oi] = clampByte(rSum[maxIdx] / n);
      out.data[oi + 1] = clampByte(gSum[maxIdx] / n);
      out.data[oi + 2] = clampByte(bSum[maxIdx] / n);
    }
  }
  return out;
}

export function redEyeRemoval(data: ImageData, cx: number, cy: number, radius: number): ImageData {
  const out = cloneImageData(data);
  const { width, height } = data;
  for (let y = Math.max(0, cy - radius); y < Math.min(height, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x < Math.min(width, cx + radius); x++) {
      if (Math.hypot(x - cx, y - cy) > radius) continue;
      const i = (y * width + x) * 4;
      if (data.data[i] > 100 && data.data[i + 1] < 80 && data.data[i + 2] < 80) {
        const gray = (data.data[i + 1] + data.data[i + 2]) / 2;
        out.data[i] = clampByte(gray);
        out.data[i + 1] = out.data[i + 2] = clampByte(gray * 0.9);
      }
    }
  }
  return out;
}

export function softPortrait(data: ImageData, blurRadius: number): ImageData {
  const blurred = gaussianBlur(data, blurRadius);
  const out = cloneImageData(data);
  for (let i = 0; i < out.data.length; i += 4) {
    for (let j = 0; j < 3; j++) {
      out.data[i + j] = clampByte(data.data[i + j] * 0.6 + blurred.data[i + j] * 0.4);
    }
  }
  return out;
}

export type EffectType =
  | 'gaussian-blur'
  | 'box-blur'
  | 'motion-blur'
  | 'radial-blur'
  | 'zoom-blur'
  | 'sharpen'
  | 'unsharp-mask'
  | 'add-noise'
  | 'median'
  | 'pixelate'
  | 'twist'
  | 'bulge'
  | 'frosted-glass'
  | 'edge-detect'
  | 'emboss'
  | 'outline'
  | 'oil-painting'
  | 'glow'
  | 'vignette'
  | 'red-eye'
  | 'soft-portrait';

export interface EffectParams {
  radius?: number;
  amount?: number;
  angle?: number;
  distance?: number;
  intensity?: number;
  blockSize?: number;
  threshold?: number;
  cx?: number;
  cy?: number;
  strength?: number;
}

export function applyEffect(data: ImageData, type: EffectType, params: EffectParams = {}): ImageData {
  switch (type) {
    case 'gaussian-blur':
      return gaussianBlur(data, params.radius ?? 3);
    case 'box-blur':
      return boxBlur(data, params.radius ?? 3);
    case 'motion-blur':
      return motionBlur(data, params.distance ?? 10, params.angle ?? 0);
    case 'radial-blur':
      return radialBlur(data, params.strength ?? 8);
    case 'zoom-blur':
      return zoomBlur(data, params.strength ?? 8);
    case 'sharpen':
      return sharpen(data, params.amount ?? 0.5);
    case 'unsharp-mask':
      return unsharpMask(data, params.radius ?? 2, params.amount ?? 0.8);
    case 'add-noise':
      return addNoise(data, params.intensity ?? 30);
    case 'median':
      return medianFilter(data, params.radius ?? 1);
    case 'pixelate':
      return pixelate(data, params.blockSize ?? 8);
    case 'twist':
      return twist(data, params.angle ?? 30);
    case 'bulge':
      return bulge(data, params.amount ?? 0.5);
    case 'frosted-glass':
      return frostedGlass(data, params.blockSize ?? 6);
    case 'edge-detect':
      return edgeDetect(data);
    case 'emboss':
      return emboss(data);
    case 'outline':
      return outline(data, params.threshold ?? 50);
    case 'oil-painting':
      return oilPainting(data, params.radius ?? 2, params.intensity ?? 16);
    case 'glow':
      return glow(data, params.radius ?? 5);
    case 'vignette':
      return vignette(data, params.amount ?? 0.6);
    case 'red-eye':
      return redEyeRemoval(data, params.cx ?? data.width / 2, params.cy ?? data.height / 2, params.radius ?? 20);
    case 'soft-portrait':
      return softPortrait(data, params.radius ?? 3);
    default:
      return data;
  }
}

export const EFFECT_CATALOG: { type: EffectType; label: string; category: string; defaults: EffectParams }[] = [
  { type: 'gaussian-blur', label: 'Gaussian Blur', category: 'Blurs', defaults: { radius: 3 } },
  { type: 'box-blur', label: 'Box Blur', category: 'Blurs', defaults: { radius: 3 } },
  { type: 'motion-blur', label: 'Motion Blur', category: 'Blurs', defaults: { distance: 10, angle: 0 } },
  { type: 'radial-blur', label: 'Radial Blur', category: 'Blurs', defaults: { strength: 8 } },
  { type: 'zoom-blur', label: 'Zoom Blur', category: 'Blurs', defaults: { strength: 8 } },
  { type: 'sharpen', label: 'Sharpen', category: 'Sharpen', defaults: { amount: 0.5 } },
  { type: 'unsharp-mask', label: 'Unsharp Mask', category: 'Sharpen', defaults: { radius: 2, amount: 0.8 } },
  { type: 'add-noise', label: 'Add Noise', category: 'Noise', defaults: { intensity: 30 } },
  { type: 'median', label: 'Median', category: 'Noise', defaults: { radius: 1 } },
  { type: 'pixelate', label: 'Pixelate', category: 'Distort', defaults: { blockSize: 8 } },
  { type: 'twist', label: 'Twist', category: 'Distort', defaults: { angle: 30 } },
  { type: 'bulge', label: 'Bulge', category: 'Distort', defaults: { amount: 0.5 } },
  { type: 'frosted-glass', label: 'Frosted Glass', category: 'Distort', defaults: { blockSize: 6 } },
  { type: 'edge-detect', label: 'Edge Detect', category: 'Stylize', defaults: {} },
  { type: 'emboss', label: 'Emboss', category: 'Stylize', defaults: {} },
  { type: 'outline', label: 'Outline', category: 'Stylize', defaults: { threshold: 50 } },
  { type: 'oil-painting', label: 'Oil Painting', category: 'Stylize', defaults: { radius: 2, intensity: 16 } },
  { type: 'glow', label: 'Glow', category: 'Photo', defaults: { radius: 5 } },
  { type: 'vignette', label: 'Vignette', category: 'Photo', defaults: { amount: 0.6 } },
  { type: 'red-eye', label: 'Red Eye Removal', category: 'Photo', defaults: { radius: 20 } },
  { type: 'soft-portrait', label: 'Soft Portrait', category: 'Photo', defaults: { radius: 3 } },
];
