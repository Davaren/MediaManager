import { loadImageData } from './mediaUrls';

export function computeDhashFromImageData(data: Uint8ClampedArray, width = 9, height = 8): string {
  let bits = 0n;
  for (let row = 0; row < height - 1; row++) {
    for (let col = 0; col < width - 1; col++) {
      const left = grayscale(data, row, col, width);
      const right = grayscale(data, row, col + 1, width);
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

function grayscale(data: Uint8ClampedArray, row: number, col: number, width: number): number {
  const i = (row * width + col) * 4;
  return data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
}

export function hammingDistance(a: string, b: string): number {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let count = 0;
  while (x !== 0n) {
    x &= x - 1n;
    count++;
  }
  return count;
}

export async function sha256FromUri(assetUri: string): Promise<string> {
  const src =
    assetUri.startsWith('blob:') || assetUri.startsWith('http')
      ? assetUri
      : window.Capacitor?.convertFileSrc?.(assetUri) ?? assetUri;
  const response = await fetch(src);
  const buffer = await response.arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function dhashFromUri(assetUri: string): Promise<string> {
  const src =
    assetUri.startsWith('blob:') || assetUri.startsWith('http')
      ? assetUri
      : window.Capacitor?.convertFileSrc?.(assetUri) ?? assetUri;
  const data = await loadImageData(src, 9, 8);
  return computeDhashFromImageData(data);
}
