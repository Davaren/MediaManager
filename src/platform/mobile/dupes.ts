import { loadImageData } from './mediaUrls';
import { computeDhashFromImageData, hammingDistanceHex } from '../../shared/dhashCodec';

export { computeDhashFromImageData } from '../../shared/dhashCodec';

export const hammingDistance = hammingDistanceHex;

export async function sha256FromUri(assetUri: string): Promise<string> {
  const src =
    assetUri.startsWith('blob:') || assetUri.startsWith('http')
      ? assetUri
      : window.Capacitor?.convertFileSrc?.(assetUri) ?? assetUri;
  const response = await fetch(src);
  const reader = response.body?.getReader();
  if (!reader) {
    const buffer = await response.arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', buffer);
    return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.length;
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  const hash = await crypto.subtle.digest('SHA-256', merged);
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
