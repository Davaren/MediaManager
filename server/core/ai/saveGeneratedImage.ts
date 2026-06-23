import * as fs from 'fs';

export interface DownloadedGeneratedImage {
  buffer: Buffer;
  ext: string;
  mime: string;
}

export function extensionFromMime(mime: string, kind?: 'image' | 'video'): string {
  const lower = mime.toLowerCase();
  if (kind === 'video' || lower.includes('mp4') || lower.startsWith('video/')) return 'mp4';
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('gif')) return 'gif';
  return 'png';
}

export interface GeneratedMediaFilenameOptions {
  /** Person name when generation is scoped to a library person. */
  personName?: string;
}

function filenameLabelFromSubject(
  subject: string | undefined,
  kind: 'image' | 'video',
  options?: GeneratedMediaFilenameOptions,
): string {
  const defaultName = kind === 'video' ? 'generated video' : 'generated image';
  const person = options?.personName?.trim();
  const scene = subject?.trim();
  if (person && scene) {
    if (scene.toLowerCase().includes(person.toLowerCase())) return scene;
    return `${person} ${scene}`;
  }
  return person || scene || defaultName;
}

export function suggestGeneratedMediaFilename(
  subject: string | undefined,
  ext: string,
  kind: 'image' | 'video' = 'image',
  options?: GeneratedMediaFilenameOptions,
): string {
  const defaultName = kind === 'video' ? 'generated-video' : 'generated-image';
  const cleaned = filenameLabelFromSubject(subject, kind, options)
    .slice(0, 80)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
  const base =
    cleaned
      .replace(/\s/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase() || defaultName;
  const safeExt = ext.replace(/^\./, '').toLowerCase() || (kind === 'video' ? 'mp4' : 'png');
  return `${base}.${safeExt}`;
}

export function suggestGeneratedImageFilename(
  subject: string | undefined,
  ext: string,
  options?: GeneratedMediaFilenameOptions,
): string {
  return suggestGeneratedMediaFilename(subject, ext, 'image', options);
}

export function assertDownloadableImageUrl(url: string): URL {
  const trimmed = url.trim();
  if (!trimmed) throw new Error('Media URL is required');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid media URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Unsupported media URL');
  }
  return parsed;
}

export async function downloadGeneratedImageBuffer(
  url: string,
  kind?: 'image' | 'video',
): Promise<DownloadedGeneratedImage> {
  assertDownloadableImageUrl(url);
  const timeout = kind === 'video' ? 300_000 : 120_000;
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!res.ok) {
    throw new Error(`Failed to download ${kind === 'video' ? 'video' : 'image'} (HTTP ${res.status})`);
  }
  const mime =
    res.headers.get('content-type')?.split(';')[0]?.trim() ||
    (kind === 'video' ? 'video/mp4' : 'image/png');
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length === 0) {
    throw new Error(`Downloaded ${kind === 'video' ? 'video' : 'image'} is empty`);
  }
  return { buffer, ext: extensionFromMime(mime, kind), mime };
}

export function writeGeneratedImageFile(filePath: string, buffer: Buffer): void {
  fs.writeFileSync(filePath, buffer);
}
