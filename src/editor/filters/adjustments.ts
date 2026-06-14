import { clampByte } from '../color';

export function cloneImageData(src: ImageData): ImageData {
  const out = new ImageData(src.width, src.height);
  out.data.set(src.data);
  return out;
}

export function histogram(data: ImageData): { r: number[]; g: number[]; b: number[] } {
  const r = new Array(256).fill(0);
  const g = new Array(256).fill(0);
  const b = new Array(256).fill(0);
  for (let i = 0; i < data.data.length; i += 4) {
    r[data.data[i]]++;
    g[data.data[i + 1]]++;
    b[data.data[i + 2]]++;
  }
  return { r, g, b };
}

export function brightnessContrast(data: ImageData, brightness: number, contrast: number): ImageData {
  const out = cloneImageData(data);
  const c = (contrast + 100) / 100;
  const b = brightness * 2.55;
  for (let i = 0; i < out.data.length; i += 4) {
    for (let j = 0; j < 3; j++) {
      out.data[i + j] = clampByte((out.data[i + j] - 128) * c + 128 + b);
    }
  }
  return out;
}

export function hueSaturationLightness(data: ImageData, hue: number, sat: number, light: number): ImageData {
  const out = cloneImageData(data);
  const sMult = (sat + 100) / 100;
  const lAdd = light * 2.55;
  for (let i = 0; i < out.data.length; i += 4) {
    let r = out.data[i] / 255;
    let g = out.data[i + 1] / 255;
    let b = out.data[i + 2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h = 0;
    const d = max - min;
    const l = (max + min) / 2;
    if (d !== 0) {
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    let s = max === 0 ? 0 : d / max;
    h = (h + hue / 360 + 1) % 1;
    s = Math.min(1, s * sMult);
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h * 6) % 2) - 1));
    const m = l - c / 2;
    let rp = 0;
    let gp = 0;
    let bp = 0;
    const sector = Math.floor(h * 6);
    switch (sector) {
      case 0:
        rp = c;
        gp = x;
        break;
      case 1:
        rp = x;
        gp = c;
        break;
      case 2:
        gp = c;
        bp = x;
        break;
      case 3:
        gp = x;
        bp = c;
        break;
      case 4:
        rp = x;
        bp = c;
        break;
      default:
        rp = c;
        bp = x;
    }
    out.data[i] = clampByte((rp + m) * 255 + lAdd);
    out.data[i + 1] = clampByte((gp + m) * 255 + lAdd);
    out.data[i + 2] = clampByte((bp + m) * 255 + lAdd);
  }
  return out;
}

export function invertColors(data: ImageData): ImageData {
  const out = cloneImageData(data);
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = 255 - out.data[i];
    out.data[i + 1] = 255 - out.data[i + 1];
    out.data[i + 2] = 255 - out.data[i + 2];
  }
  return out;
}

export function posterize(data: ImageData, levels: number): ImageData {
  const out = cloneImageData(data);
  const step = 255 / Math.max(2, levels - 1);
  for (let i = 0; i < out.data.length; i += 4) {
    for (let j = 0; j < 3; j++) {
      out.data[i + j] = clampByte(Math.round(out.data[i + j] / step) * step);
    }
  }
  return out;
}

export function sepia(data: ImageData): ImageData {
  const out = cloneImageData(data);
  for (let i = 0; i < out.data.length; i += 4) {
    const r = out.data[i];
    const g = out.data[i + 1];
    const b = out.data[i + 2];
    out.data[i] = clampByte(r * 0.393 + g * 0.769 + b * 0.189);
    out.data[i + 1] = clampByte(r * 0.349 + g * 0.686 + b * 0.168);
    out.data[i + 2] = clampByte(r * 0.272 + g * 0.534 + b * 0.131);
  }
  return out;
}

export function blackAndWhite(data: ImageData): ImageData {
  const out = cloneImageData(data);
  for (let i = 0; i < out.data.length; i += 4) {
    const v = clampByte(out.data[i] * 0.299 + out.data[i + 1] * 0.587 + out.data[i + 2] * 0.114);
    out.data[i] = out.data[i + 1] = out.data[i + 2] = v;
  }
  return out;
}

export function levels(
  data: ImageData,
  inBlack: number,
  inWhite: number,
  gamma: number,
  outBlack: number,
  outWhite: number,
): ImageData {
  const out = cloneImageData(data);
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    let v = (i - inBlack) / Math.max(1, inWhite - inBlack);
    v = Math.max(0, Math.min(1, v));
    v = Math.pow(v, 1 / Math.max(0.1, gamma));
    lut[i] = clampByte(outBlack + v * (outWhite - outBlack));
  }
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = lut[out.data[i]];
    out.data[i + 1] = lut[out.data[i + 1]];
    out.data[i + 2] = lut[out.data[i + 2]];
  }
  return out;
}

export function applyCurve(data: ImageData, curve: number[]): ImageData {
  const out = cloneImageData(data);
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    const idx = t * (curve.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.min(curve.length - 1, lo + 1);
    const f = idx - lo;
    lut[i] = clampByte((curve[lo] * (1 - f) + curve[hi] * f) * 255);
  }
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = lut[out.data[i]];
    out.data[i + 1] = lut[out.data[i + 1]];
    out.data[i + 2] = lut[out.data[i + 2]];
  }
  return out;
}

export function autoLevel(data: ImageData): ImageData {
  let min = 255;
  let max = 0;
  for (let i = 0; i < data.data.length; i += 4) {
    for (let j = 0; j < 3; j++) {
      min = Math.min(min, data.data[i + j]);
      max = Math.max(max, data.data[i + j]);
    }
  }
  return levels(data, min, max, 1, 0, 255);
}

export type AdjustmentType =
  | 'brightness-contrast'
  | 'hue-saturation'
  | 'levels'
  | 'curves'
  | 'auto-level'
  | 'black-white'
  | 'sepia'
  | 'invert'
  | 'posterize';

export interface AdjustmentParams {
  brightness?: number;
  contrast?: number;
  hue?: number;
  saturation?: number;
  lightness?: number;
  inBlack?: number;
  inWhite?: number;
  gamma?: number;
  outBlack?: number;
  outWhite?: number;
  curve?: number[];
  posterizeLevels?: number;
}

export function applyAdjustment(data: ImageData, type: AdjustmentType, params: AdjustmentParams): ImageData {
  switch (type) {
    case 'brightness-contrast':
      return brightnessContrast(data, params.brightness ?? 0, params.contrast ?? 0);
    case 'hue-saturation':
      return hueSaturationLightness(
        data,
        params.hue ?? 0,
        params.saturation ?? 0,
        params.lightness ?? 0,
      );
    case 'levels':
      return levels(
        data,
        params.inBlack ?? 0,
        params.inWhite ?? 255,
        params.gamma ?? 1,
        params.outBlack ?? 0,
        params.outWhite ?? 255,
      );
    case 'curves':
      return applyCurve(data, params.curve ?? Array.from({ length: 256 }, (_, i) => i / 255));
    case 'auto-level':
      return autoLevel(data);
    case 'black-white':
      return blackAndWhite(data);
    case 'sepia':
      return sepia(data);
    case 'invert':
      return invertColors(data);
    case 'posterize':
      return posterize(data, params.posterizeLevels ?? 8);
    default:
      return data;
  }
}
