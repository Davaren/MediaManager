import * as fs from 'fs';
import * as path from 'path';
import type {
  ManagedLocation,
  OrganizeOptions,
  OrganizePlan,
  OrganizePlanEntry,
  OrganizeProgress,
  OrganizeResult,
  PhotoRecord,
} from '../../src/shared/types';
import { isReadOnlyLocation } from './backups/detect';
import { normalizePathForCompare } from './pathNormalize';
import { photoId as makePhotoId } from './scanner';
import type { PhotoIndex } from './store';
import { rekeyEdits } from './edits';
import { rekeyHeicCache } from './heic';
import { rekeyMetadata } from './metadata';
import { rekeyFaces } from './ai/facesStore';
import { rekeyAnalysis } from './ai/analysisStore';
import { rekeyThumbnail } from './thumbnails';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function targetRelativeDir(photo: PhotoRecord, pattern: OrganizePlan['pattern']): string {
  const d = new Date(photo.mtimeMs);
  const year = String(d.getFullYear());
  const monthDir = `${String(d.getMonth() + 1).padStart(2, '0')} - ${MONTH_NAMES[d.getMonth()]}`;
  switch (pattern) {
    case 'year':
      return year;
    case 'year-month':
      return path.join(year, monthDir);
    case 'year-month-day':
      return path.join(year, monthDir, String(d.getDate()).padStart(2, '0'));
    case 'type':
      return photo.ext.replace(/^\./, '').toUpperCase() || 'OTHER';
  }
}

function samePath(a: string, b: string): boolean {
  return normalizePathForCompare(a) === normalizePathForCompare(b);
}

function resolveLocationForPath(
  filePath: string,
  locations: ManagedLocation[],
): ManagedLocation | undefined {
  const normalized = path.resolve(filePath);
  let best: ManagedLocation | undefined;
  for (const location of locations) {
    const root = path.resolve(location.path);
    const prefix = root.endsWith(path.sep) ? root : root + path.sep;
    const normalizedKey = normalizePathForCompare(normalized);
    const rootKey = normalizePathForCompare(root);
    const prefixKey = normalizePathForCompare(prefix);
    if (normalizedKey === rootKey || normalizedKey.startsWith(prefixKey)) {
      if (!best || root.length > path.resolve(best.path).length) best = location;
    }
  }
  return best;
}

function planMovesToDir(photos: PhotoRecord[], destDir: string): OrganizePlan {
  const moves: OrganizePlanEntry[] = [];
  let alreadyOrganized = 0;
  const claimed = new Set<string>();

  for (const photo of photos) {
    let dest = path.join(destDir, photo.name);

    if (samePath(dest, photo.path)) {
      alreadyOrganized++;
      claimed.add(normalizePathForCompare(dest));
      continue;
    }

    const ext = path.extname(photo.name);
    const base = photo.name.slice(0, photo.name.length - ext.length);
    let renamed = false;
    let n = 2;
    while (
      claimed.has(normalizePathForCompare(dest)) ||
      (fs.existsSync(dest) && !samePath(dest, photo.path))
    ) {
      dest = path.join(destDir, `${base} (${n})${ext}`);
      n++;
      renamed = true;
    }

    claimed.add(dest.toLowerCase());
    moves.push({ photoId: photo.id, from: photo.path, to: dest, renamed });
  }

  return {
    pattern: 'type',
    moves,
    alreadyOrganized,
    cleanupEmptyDirs: false,
  };
}

export function planMoveToFolder(
  photos: PhotoRecord[],
  destDir: string,
  locations: ManagedLocation[],
): OrganizePlan {
  const resolved = path.resolve(destDir);
  const location = resolveLocationForPath(resolved, locations);
  if (!location) {
    throw new Error('Destination must be inside a managed location.');
  }
  return planMovesToDir(photos, resolved);
}

export function isManagedPath(targetPath: string, locations: ManagedLocation[]): boolean {
  return resolveLocationForPath(path.resolve(targetPath), locations) !== undefined;
}

export function planOrganize(
  photos: PhotoRecord[],
  locations: ManagedLocation[],
  options: OrganizeOptions,
): OrganizePlan {
  const locationById = new Map(locations.map((l) => [l.id, l]));
  const moves: OrganizePlanEntry[] = [];
  let alreadyOrganized = 0;
  // Destinations claimed by this plan (lowercased), so two photos with the
  // same name never get planned into the same target path.
  const claimed = new Set<string>();

  for (const photo of photos) {
    const location = locationById.get(photo.locationId);
    if (!location) continue;
    if (isReadOnlyLocation(location.kind)) continue;

    const destDir = path.join(location.path, targetRelativeDir(photo, options.pattern));
    let dest = path.join(destDir, photo.name);

    if (samePath(dest, photo.path)) {
      alreadyOrganized++;
      claimed.add(normalizePathForCompare(dest));
      continue;
    }

    const ext = path.extname(photo.name);
    const base = photo.name.slice(0, photo.name.length - ext.length);
    let renamed = false;
    let n = 2;
    while (
      claimed.has(normalizePathForCompare(dest)) ||
      (fs.existsSync(dest) && !samePath(dest, photo.path))
    ) {
      dest = path.join(destDir, `${base} (${n})${ext}`);
      n++;
      renamed = true;
    }

    claimed.add(dest.toLowerCase());
    moves.push({ photoId: photo.id, from: photo.path, to: dest, renamed });
  }

  return {
    pattern: options.pattern,
    moves,
    alreadyOrganized,
    cleanupEmptyDirs: options.cleanupEmptyDirs,
  };
}

async function moveFile(from: string, to: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(to), { recursive: true });
  try {
    await fs.promises.rename(from, to);
  } catch (err: any) {
    if (err?.code !== 'EXDEV') throw err;
    await fs.promises.copyFile(from, to, fs.constants.COPYFILE_EXCL);
    await fs.promises.unlink(from);
  }
}

async function copyFile(from: string, to: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(to), { recursive: true });
  await fs.promises.copyFile(from, to);
}

function entryIsCopyOnly(plan: OrganizePlan, move: OrganizePlanEntry): boolean {
  return plan.copyOnly === true || move.copyOnly === true;
}

/** Removes empty directories under root (bottom-up), never root itself. */
async function removeEmptyDirs(root: string): Promise<void> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(root, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const full = path.join(root, entry.name);
    await removeEmptyDirs(full);
    try {
      if ((await fs.promises.readdir(full)).length === 0) {
        await fs.promises.rmdir(full);
      }
    } catch {}
  }
}

export async function applyOrganize(
  plan: OrganizePlan,
  index: PhotoIndex,
  locations: ManagedLocation[],
  onProgress: (p: OrganizeProgress) => void,
  resolveSourcePath?: (photo: PhotoRecord) => Promise<string>,
): Promise<OrganizeResult> {
  const result: OrganizeResult = { moved: 0, failed: [] };
  let done = 0;
  const resolveFrom = resolveSourcePath ?? (async (photo) => photo.path);

  for (const move of plan.moves) {
    const record = index.get(move.photoId);
    if (record) {
      try {
        const sourceLocation = locations.find((l) => l.id === record.locationId);
        const copyOnly = entryIsCopyOnly(plan, move);
        if (isReadOnlyLocation(sourceLocation?.kind) && !copyOnly) {
          throw new Error('Cannot move media from a read-only phone backup.');
        }

        if (copyOnly) {
          const from = await resolveFrom(record);
          await copyFile(from, move.to);
          const newId = makePhotoId(move.to);
          const destLocation = resolveLocationForPath(move.to, locations);
          const stat = fs.statSync(move.to);
          index.upsert({
            id: newId,
            path: move.to,
            locationId: destLocation?.id ?? record.locationId,
            name: path.basename(move.to),
            ext: path.extname(move.to).toLowerCase(),
            kind: record.kind,
            size: stat.size,
            mtimeMs: stat.mtimeMs,
          });
        } else {
          await moveFile(move.from, move.to);
          // Ids are derived from the path, so a move re-keys the record while
          // preserving computed hashes and the cached thumbnail.
          const newId = makePhotoId(move.to);
          index.remove(record.id);
          const location = resolveLocationForPath(move.to, locations);
          index.upsert({
            ...record,
            id: newId,
            path: move.to,
            name: path.basename(move.to),
            locationId: location?.id ?? record.locationId,
          });
          rekeyThumbnail(record.id, newId);
          rekeyHeicCache(record.id, newId);
          rekeyEdits(record.id, newId);
          rekeyMetadata(record.id, newId);
          rekeyFaces(record.id, newId);
          rekeyAnalysis(record.id, newId);
          index.hashStore.rekey(record.id, newId);
        }
        result.moved++;
      } catch (err: any) {
        result.failed.push({ photoId: move.photoId, from: move.from, error: String(err?.message ?? err) });
      }
    }
    done++;
    if (done % 10 === 0 || done === plan.moves.length) {
      onProgress({ done, total: plan.moves.length });
    }
  }

  index.flush();

  if (plan.cleanupEmptyDirs) {
    const involved = new Set(
      plan.moves.map((m) => {
        const photo = index.get(makePhotoId(m.to));
        return photo?.locationId;
      }),
    );
    for (const location of locations) {
      if (involved.has(location.id)) {
        await removeEmptyDirs(location.path);
      }
    }
  }

  return result;
}
