import type { BlendMode } from '../../../shared/types';

export function canvasCompositeOp(mode: BlendMode): GlobalCompositeOperation {
  switch (mode) {
    case 'multiply':
      return 'multiply';
    case 'screen':
      return 'screen';
    case 'overlay':
      return 'overlay';
    case 'darken':
      return 'darken';
    case 'lighten':
      return 'lighten';
    case 'color-dodge':
      return 'color-dodge';
    case 'color-burn':
      return 'color-burn';
    case 'hard-light':
      return 'hard-light';
    case 'soft-light':
      return 'soft-light';
    case 'difference':
      return 'difference';
    case 'exclusion':
      return 'exclusion';
    case 'lighter':
      return 'lighter';
    case 'xor':
      return 'xor';
    default:
      return 'source-over';
  }
}

export function needsManualBlend(mode: BlendMode): boolean {
  return mode === 'reflect' || mode === 'glow';
}

function blendChannel(base: number, blend: number, mode: BlendMode): number {
  const b = base / 255;
  const s = blend / 255;
  let r = s;
  switch (mode) {
    case 'reflect':
      r = s === 1 ? 1 : Math.min(1, b * b / (1 - s + 0.001));
      break;
    case 'glow':
      r = b === 1 ? 1 : Math.min(1, s * s / (1 - b + 0.001));
      break;
    default:
      r = s;
  }
  return Math.round(r * 255);
}

export function manualBlendPixel(
  base: Uint8ClampedArray,
  blend: Uint8ClampedArray,
  out: Uint8ClampedArray,
  mode: BlendMode,
  opacity: number,
): void {
  const o = opacity;
  for (let i = 0; i < 4; i += 4) {
    const ba = blend[i + 3] / 255;
    const effective = ba * o;
    if (effective <= 0) {
      out[i] = base[i];
      out[i + 1] = base[i + 1];
      out[i + 2] = base[i + 2];
      out[i + 3] = base[i + 3];
      continue;
    }
    const br = blendChannel(base[i], blend[i], mode);
    const bg = blendChannel(base[i + 1], blend[i + 1], mode);
    const bb = blendChannel(base[i + 2], blend[i + 2], mode);
    out[i] = Math.round(base[i] * (1 - effective) + br * effective);
    out[i + 1] = Math.round(base[i + 1] * (1 - effective) + bg * effective);
    out[i + 2] = Math.round(base[i + 2] * (1 - effective) + bb * effective);
    out[i + 3] = Math.round(base[i + 3] * (1 - effective) + blend[i + 3] * effective);
  }
}

export const BLEND_MODES: BlendMode[] = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'lighter',
  'reflect',
  'glow',
  'xor',
];
