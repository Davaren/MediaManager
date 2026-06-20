import * as crypto from 'crypto';
import * as fs from 'fs';
import type { HashEntry, HashStore, PhotoHashMeta } from '../../src/shared/hashStore.types';
import { cleanupDecodeTempPath, resolveDecodeInput } from './ai/imageDecode';
import { computeDhashFromPath } from './photoDhashSharp';
import { computeDhashInWorker } from './dhashWorkerRunner';
import { ioSemaphore, decodeSemaphore } from './semaphore';

export { computeDhashFromGrayscaleBuffer, computeDhashFromImageData } from '../../src/shared/dhashCodec';
export { computeDhashFromPath } from './photoDhashSharp';

export function computeSha256Stream(filePath: string): Promise<string> {
  return ioSemaphore.acquire(
    () =>
      new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        fs.createReadStream(filePath)
          .on('data', (chunk) => hash.update(chunk))
          .on('end', () => resolve(hash.digest('hex')))
          .on('error', reject);
      }),
  );
}

export async function computeDhashFromResolvedPath(resolvedInputPath: string): Promise<string> {
  return decodeSemaphore.acquire(async () => computeDhashInWorker(resolvedInputPath));
}

export async function computeDhashFromFile(
  filePath: string,
  photoId: string,
  sourcePath?: string,
): Promise<string> {
  const { input, tempPath } = await resolveDecodeInput(filePath, photoId);
  try {
    return await computeDhashFromResolvedPath(input);
  } finally {
    await cleanupDecodeTempPath(tempPath);
  }
}

export interface EnsureHashOptions {
  deferFlush?: boolean;
}

export async function ensureSha256(
  hashStore: HashStore,
  meta: PhotoHashMeta,
  filePath: string,
  options?: EnsureHashOptions,
): Promise<string | undefined> {
  const cached = hashStore.get(meta.photoId, meta);
  if (cached?.sha256) return cached.sha256;
  const sha256 = await computeSha256Stream(filePath);
  hashStore.upsert(meta.photoId, { sha256 }, meta, options);
  return sha256;
}

export async function ensureDhash(
  hashStore: HashStore,
  meta: PhotoHashMeta,
  filePath: string,
  options?: EnsureHashOptions,
): Promise<string | undefined> {
  if (meta.kind === 'video' || meta.kind === 'audio') return undefined;
  const cached = hashStore.get(meta.photoId, meta);
  if (cached?.dhash) return cached.dhash;
  try {
    const dhash = await computeDhashFromFile(filePath, meta.photoId, filePath);
    hashStore.upsert(meta.photoId, { dhash }, meta, options);
    return dhash;
  } catch {
    return undefined;
  }
}

export interface EnsureContentHashesOptions extends EnsureHashOptions {
  sha256?: boolean;
  dhash?: boolean;
}

export async function ensureContentHashes(
  hashStore: HashStore,
  meta: PhotoHashMeta,
  filePath: string,
  opts: EnsureContentHashesOptions,
): Promise<Partial<HashEntry>> {
  const patch: Partial<HashEntry> = {};
  const cached = hashStore.get(meta.photoId, meta) ?? {};
  const storeOpts = opts.deferFlush ? { deferFlush: true } : undefined;

  if (opts.sha256 && !cached.sha256) {
    patch.sha256 = await computeSha256Stream(filePath);
  }
  if (opts.dhash && meta.kind !== 'video' && meta.kind !== 'audio' && !cached.dhash) {
    try {
      patch.dhash = await computeDhashFromFile(filePath, meta.photoId, filePath);
    } catch {
      /* unreadable */
    }
  }

  if (patch.sha256 || patch.dhash) {
    hashStore.upsert(meta.photoId, patch, meta, storeOpts);
  }
  return patch;
}

/** Opportunistic dHash during analysis — uses resolved decode path, not full RGBA buffer. */
export async function opportunisticDhashFromResolvedInput(
  hashStore: HashStore,
  meta: PhotoHashMeta,
  resolvedInputPath: string,
): Promise<void> {
  if (meta.kind === 'video' || meta.kind === 'audio') return;
  const cached = hashStore.get(meta.photoId, meta);
  if (cached?.dhash) return;
  try {
    const dhash = await computeDhashFromResolvedPath(resolvedInputPath);
    hashStore.upsert(meta.photoId, { dhash }, meta, { deferFlush: true });
  } catch {
    /* skip */
  }
}
