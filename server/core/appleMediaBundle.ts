import * as fs from 'fs';
import * as path from 'path';
import type { PhotoRecord } from '../../src/shared/types';
import type { PhotoIndex } from './store';

export interface SidecarMove {
  from: string;
  to: string;
}

export interface BundleMembers {
  primary: PhotoRecord;
  companion?: PhotoRecord;
  sidecarPaths: string[];
}

const AAE_EXT = '.aae';

function aaePathForBasename(dir: string, basename: string): string | undefined {
  const candidate = path.join(dir, `${basename}${AAE_EXT}`);
  if (fs.existsSync(candidate)) return candidate;
  if (process.platform === 'win32') {
    try {
      const entries = fs.readdirSync(dir);
      const lower = `${basename}${AAE_EXT}`.toLowerCase();
      const match = entries.find((name) => name.toLowerCase() === lower);
      if (match) return path.join(dir, match);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** Original capture basename for edited iOS exports: IMG_E0001.heic → IMG_0001 */
function originalCaptureBasename(basename: string): string | undefined {
  const m = /^IMG_E(\d+.*)$/i.exec(basename);
  if (!m) return undefined;
  return `IMG_${m[1]}`;
}

/** Discover Apple .aae adjustment sidecars adjacent to a media file. */
export function discoverAaeSidecars(mediaPath: string): string[] {
  const dir = path.dirname(mediaPath);
  const ext = path.extname(mediaPath);
  const basename = path.basename(mediaPath, ext);
  const found = new Set<string>();

  const direct = aaePathForBasename(dir, basename);
  if (direct) found.add(direct);

  const originalBase = originalCaptureBasename(basename);
  if (originalBase && originalBase !== basename) {
    const legacy = aaePathForBasename(dir, originalBase);
    if (legacy) found.add(legacy);
  }

  return [...found];
}

export function resolveBundleMembers(photo: PhotoRecord, index: PhotoIndex): BundleMembers {
  let primary = photo;
  let companion: PhotoRecord | undefined;

  if (photo.livePhotoRole === 'companion' && photo.livePhotoCompanionId) {
    const linked = index.get(photo.livePhotoCompanionId);
    if (linked) {
      companion = photo;
      primary = linked;
    }
  } else if (photo.livePhotoCompanionId) {
    companion = index.get(photo.livePhotoCompanionId);
  }

  const sidecarPaths: string[] = [];
  for (const p of [primary.path, companion?.path].filter(Boolean) as string[]) {
    for (const sidecar of discoverAaeSidecars(p)) {
      sidecarPaths.push(sidecar);
    }
  }

  return { primary, companion, sidecarPaths: [...new Set(sidecarPaths)] };
}

/** Expand selected photo ids to include Live Photo companions (deduped). */
export function expandPhotoIdsForBundle(photoIds: string[], index: PhotoIndex): string[] {
  const out = new Set<string>();
  for (const id of photoIds) {
    const photo = index.get(id);
    if (!photo) continue;
    const { primary, companion } = resolveBundleMembers(photo, index);
    out.add(primary.id);
    if (companion) out.add(companion.id);
  }
  return [...out];
}

/** Plan .aae moves when a media file is renamed or moved. */
export function planSidecarMoves(mediaFrom: string, mediaTo: string): SidecarMove[] {
  const moves: SidecarMove[] = [];
  const toDir = path.dirname(mediaTo);
  const fromExt = path.extname(mediaFrom);
  const toExt = path.extname(mediaTo);
  const fromBase = path.basename(mediaFrom, fromExt);
  const toBase = path.basename(mediaTo, toExt);

  for (const sidecarFrom of discoverAaeSidecars(mediaFrom)) {
    const sidecarBase = path.basename(sidecarFrom, AAE_EXT);
    let sidecarToBase: string;
    if (sidecarBase === fromBase) {
      sidecarToBase = toBase;
    } else {
      const originalFrom = originalCaptureBasename(fromBase);
      const originalTo = originalCaptureBasename(toBase);
      if (originalFrom && sidecarBase === originalFrom) {
        sidecarToBase = originalTo ?? originalFrom;
      } else {
        continue;
      }
    }
    const sidecarTo = path.join(toDir, `${sidecarToBase}${AAE_EXT}`);
    if (sidecarFrom !== sidecarTo) moves.push({ from: sidecarFrom, to: sidecarTo });
  }

  return moves;
}

export function countLivePhotoBundles(photoIds: string[], index: PhotoIndex): number {
  const seen = new Set<string>();
  let count = 0;
  for (const id of photoIds) {
    const photo = index.get(id);
    if (!photo) continue;
    const { primary, companion } = resolveBundleMembers(photo, index);
    if (!companion && !primary.isLivePhoto) continue;
    const key = [primary.id, companion?.id].filter(Boolean).sort().join(':');
    if (seen.has(key)) continue;
    seen.add(key);
    if (primary.isLivePhoto && companion) count++;
  }
  return count;
}

export interface CopyBundleOptions {
  copyFile: (from: string, to: string) => Promise<void>;
  resolvePath: (photo: PhotoRecord) => Promise<string>;
}

/** Copy primary, companion, and .aae sidecars to destDir (flat or nested). */
export async function copyAppleBundleToDir(
  photo: PhotoRecord,
  index: PhotoIndex,
  destDir: string,
  options: CopyBundleOptions,
  uniqueName?: (name: string) => string,
): Promise<string[]> {
  const { primary, companion, sidecarPaths } = resolveBundleMembers(photo, index);
  const saved: string[] = [];
  const nameFor = uniqueName ?? ((n: string) => n);

  const copyOne = async (record: PhotoRecord) => {
    const from = await options.resolvePath(record);
    const fileName = nameFor(record.name);
    const to = path.join(destDir, fileName);
    await options.copyFile(from, to);
    saved.push(to);
    for (const move of planSidecarMoves(from, to)) {
      if (fs.existsSync(move.from)) {
        await options.copyFile(move.from, move.to);
        saved.push(move.to);
      }
    }
  };

  await copyOne(primary);
  if (companion) await copyOne(companion);
  else {
    for (const sidecar of sidecarPaths) {
      if (!fs.existsSync(sidecar)) continue;
      const destSidecar = path.join(destDir, path.basename(sidecar));
      await options.copyFile(sidecar, destSidecar);
      saved.push(destSidecar);
    }
  }

  return saved;
}
