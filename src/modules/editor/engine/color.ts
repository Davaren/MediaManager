export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export const DEFAULT_PRIMARY: Rgba = { r: 0, g: 0, b: 0, a: 255 };
export const DEFAULT_SECONDARY: Rgba = { r: 255, g: 255, b: 255, a: 255 };

export function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

export function rgbaToCss(c: Rgba): string {
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a / 255})`;
}

export function cssToRgba(css: string): Rgba {
  const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!m) return { ...DEFAULT_PRIMARY };
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] !== undefined ? Math.round(Number(m[4]) * 255) : 255,
  };
}

export function hexToRgba(hex: string): Rgba {
  const h = hex.replace('#', '');
  if (h.length === 3) {
    return {
      r: parseInt(h[0] + h[0], 16),
      g: parseInt(h[1] + h[1], 16),
      b: parseInt(h[2] + h[2], 16),
      a: 255,
    };
  }
  if (h.length === 6) {
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: 255,
    };
  }
  if (h.length === 8) {
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: parseInt(h.slice(6, 8), 16),
    };
  }
  return { ...DEFAULT_PRIMARY };
}

export function rgbaToHex(c: Rgba, includeAlpha = false): string {
  const p = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${p(c.r)}${p(c.g)}${p(c.b)}${includeAlpha ? p(c.a) : ''}`;
}

export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  const s = max === 0 ? 0 : d / max;
  return { h: h * 360, s, v: max };
}

export function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
  h = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (h < 60) {
    rp = c;
    gp = x;
  } else if (h < 120) {
    rp = x;
    gp = c;
  } else if (h < 180) {
    gp = c;
    bp = x;
  } else if (h < 240) {
    gp = x;
    bp = c;
  } else if (h < 300) {
    rp = x;
    bp = c;
  } else {
    rp = c;
    bp = x;
  }
  return {
    r: clampByte((rp + m) * 255),
    g: clampByte((gp + m) * 255),
    b: clampByte((bp + m) * 255),
  };
}

export function colorDistance(a: Rgba, b: Rgba): number {
  return Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) + Math.abs(a.a - b.a);
}

export function colorsMatch(a: Rgba, b: Rgba, tolerance: number): boolean {
  return colorDistance(a, b) <= tolerance * 4;
}

export const DEFAULT_PALETTE: Rgba[] = [
  { r: 0, g: 0, b: 0, a: 255 },
  { r: 64, g: 64, b: 64, a: 255 },
  { r: 128, g: 128, b: 128, a: 255 },
  { r: 192, g: 192, b: 192, a: 255 },
  { r: 255, g: 255, b: 255, a: 255 },
  { r: 255, g: 0, b: 0, a: 255 },
  { r: 255, g: 128, b: 0, a: 255 },
  { r: 255, g: 255, b: 0, a: 255 },
  { r: 0, g: 255, b: 0, a: 255 },
  { r: 0, g: 255, b: 255, a: 255 },
  { r: 0, g: 0, b: 255, a: 255 },
  { r: 128, g: 0, b: 255, a: 255 },
  { r: 255, g: 0, b: 255, a: 255 },
  { r: 255, g: 192, b: 203, a: 255 },
  { r: 139, g: 69, b: 19, a: 255 },
  { r: 0, g: 128, b: 0, a: 255 },
];
