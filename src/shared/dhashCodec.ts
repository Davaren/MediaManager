/** dhash is 64 bits, stored as 16 hex chars in legacy JSON. */

export const DHASH_WIDTH = 9;
export const DHASH_HEIGHT = 8;
export const DHASH_INPUT_PIXEL_LIMIT = 64 << 20;

/** 9×8 grayscale buffer from Sharp — horizontal difference hash (64 bits). */
export function computeDhashFromGrayscaleBuffer(buf: Uint8Array, width = DHASH_WIDTH): string {
  let bits = 0n;
  for (let row = 0; row < DHASH_HEIGHT; row++) {
    for (let col = 0; col < DHASH_HEIGHT; col++) {
      const left = buf[row * width + col];
      const right = buf[row * width + col + 1];
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

/** RGBA ImageData at 9×8 — matches Sharp grayscale pipeline via ITU luminance. */
export function computeDhashFromImageData(
  data: Uint8ClampedArray,
  width = DHASH_WIDTH,
  height = DHASH_HEIGHT,
): string {
  const gray = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const i = (row * width + col) * 4;
      gray[row * width + col] = Math.round(
        data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114,
      );
    }
  }
  return computeDhashFromGrayscaleBuffer(gray, width);
}

export function dhashHexToInt(hex: string): bigint {
  return BigInt(`0x${hex}`);
}

export function dhashIntToHex(value: bigint | number): string {
  const n = typeof value === 'bigint' ? value : BigInt(value);
  return n.toString(16).padStart(16, '0');
}

export function hammingDistanceHex(a: string, b: string): number {
  let x = dhashHexToInt(a) ^ dhashHexToInt(b);
  let count = 0;
  while (x !== 0n) {
    x &= x - 1n;
    count++;
  }
  return count;
}

export function hammingDistanceInt(a: bigint | number, b: bigint | number): number {
  let x = (typeof a === 'bigint' ? a : BigInt(a)) ^ (typeof b === 'bigint' ? b : BigInt(b));
  let count = 0;
  while (x !== 0n) {
    x &= x - 1n;
    count++;
  }
  return count;
}

export function dhashBucketKeyFromHex(dhash: string): string {
  return dhash.slice(0, 3);
}

export function dhashBucketKeyFromInt(dhash: bigint | number): string {
  const n = typeof dhash === 'bigint' ? dhash : BigInt(dhash);
  const bucket = Number((n >> 52n) & 0xfffn);
  return bucket.toString(16).padStart(3, '0');
}

export function adjacentBucketKeys(key: string): string[] {
  const val = parseInt(key, 16);
  const keys = new Set<string>([key]);
  for (let delta = -1; delta <= 1; delta++) {
    const next = (val + delta) & 0xfff;
    keys.add(next.toString(16).padStart(3, '0'));
  }
  return [...keys];
}
