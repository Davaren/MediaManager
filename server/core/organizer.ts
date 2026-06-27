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
import {
  expandPhotoIdsForBundle,
  planSidecarMoves,
} from './appleMediaBundle';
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
import { rekeyLivePhotoReferences } from './livePhotoLink';
import { rekeyMotionCache } from './motionPhotoExtract';
import { rekeyVideoCache } from './videoDisplay';
import { removeEmptyDirs } from './emptyDirs';
import { runPool } from './workPool';
import { getPerformanceLimits } from './ai/hardwareProfile';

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

function collectExpandedPhotos(photos: PhotoRecord[], index: PhotoIndex): PhotoRecord[] {
  const ids = expandPhotoIdsForBundle(
    photos.map((p) => p.id),
    index,
  );
  const out: PhotoRecord[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    const record = index.get(id) ?? photos.find((p) => p.id === id);
    if (!record) continue;
    seen.add(id);
    out.push(record);
  }
  return out;
}

function planMoveForPhoto(
  photo: PhotoRecord,
  destDir: string,
  claimed: Set<string>,
): { move?: OrganizePlanEntry; alreadyOrganized: boolean } {
  let dest = path.join(destDir, photo.name);

  if (samePath(dest, photo.path)) {
    claimed.add(normalizePathForCompare(dest));
    return { alreadyOrganized: true };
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

  claimed.add(normalizePathForCompare(dest));
  return {
    move: { photoId: photo.id, from: photo.path, to: dest, renamed },
    alreadyOrganized: false,
  };
}

function planBundleMoves(
  photos: PhotoRecord[],
  index: PhotoIndex,
  resolveDestDir: (photo: PhotoRecord) => string | null,
): { moves: OrganizePlanEntry[]; alreadyOrganized: number } {
  const expanded = collectExpandedPhotos(photos, index);
  const photoSet = new Set(expanded.map((p) => p.id));
  const claimed = new Set<string>();
  const moves: OrganizePlanEntry[] = [];
  let alreadyOrganized = 0;
  const companionsPlanned = new Set<string>();

  const planOne = (photo: PhotoRecord, destDir: string) => {
    const result = planMoveForPhoto(photo, destDir, claimed);
    if (result.alreadyOrganized) {
      alreadyOrganized++;
      return;
    }
    if (result.move) moves.push(result.move);
  };

  for (const photo of expanded) {
    if (photo.livePhotoRole === 'companion') continue;
    const destDir = resolveDestDir(photo);
    if (!destDir) continue;

    planOne(photo, destDir);

    const companionId = photo.livePhotoCompanionId;
    if (!companionId || !photoSet.has(companionId)) continue;
    const companion = index.get(companionId) ?? expanded.find((p) => p.id === companionId);
    if (!companion) continue;
    planOne(companion, destDir);
    companionsPlanned.add(companion.id);
  }

  for (const photo of expanded) {
    if (photo.livePhotoRole !== 'companion' || companionsPlanned.has(photo.id)) continue;
    const destDir = resolveDestDir(photo);
    if (!destDir) continue;
    planOne(photo, destDir);
  }

  return { moves, alreadyOrganized };
}

function planMovesToDir(
  photos: PhotoRecord[],
  destDir: string,
  index: PhotoIndex,
): OrganizePlan {
  const { moves, alreadyOrganized } = planBundleMoves(photos, index, () => destDir);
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
  index: PhotoIndex,
): OrganizePlan {
  const resolved = path.resolve(destDir);
  const location = resolveLocationForPath(resolved, locations);
  if (!location) {
    throw new Error('Destination must be inside a managed location.');
  }
  return planMovesToDir(photos, resolved, index);
}

export function isManagedPath(targetPath: string, locations: ManagedLocation[]): boolean {
  return resolveLocationForPath(path.resolve(targetPath), locations) !== undefined;
}

export function planOrganize(
  photos: PhotoRecord[],
  locations: ManagedLocation[],
  options: OrganizeOptions,
  index: PhotoIndex,
): OrganizePlan {
  const locationById = new Map(locations.map((l) => [l.id, l]));

  const { moves, alreadyOrganized } = planBundleMoves(photos, index, (photo) => {
    const location = locationById.get(photo.locationId);
    if (!location || isReadOnlyLocation(location.kind)) return null;
    return path.join(location.path, targetRelativeDir(photo, options.pattern));
  });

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

async function applySidecarMoves(mediaFrom: string, mediaTo: string, copyOnly: boolean): Promise<void> {
  for (const sidecar of planSidecarMoves(mediaFrom, mediaTo)) {
    if (!fs.existsSync(sidecar.from)) continue;
    if (copyOnly) await copyFile(sidecar.from, sidecar.to);
    else await moveFile(sidecar.from, sidecar.to);
  }
}

function entryIsCopyOnly(plan: OrganizePlan, move: OrganizePlanEntry): boolean {
  return plan.copyOnly === true || move.copyOnly === true;
}

export async function applyOrganize(
  plan: OrganizePlan,
  index: PhotoIndex,
  locations: ManagedLocation[],
  onProgress: (p: OrganizeProgress) => void,
  resolveSourcePath?: (photo: PhotoRecord) => Promise<string>,
): Promise<OrganizeResult> {
  const result: OrganizeResult = { moved: 0, failed: [] };
  const resolveFrom = resolveSourcePath ?? (async (photo) => photo.path);
  const limits = getPerformanceLimits();
  const organizeConcurrency = Math.min(4, limits.dupeConcurrency);

  const applyMove = async (
    move: OrganizePlanEntry,
  ): Promise<{ moved: boolean; failed?: OrganizeResult['failed'][number] }> => {
    const record = index.get(move.photoId);
    if (!record) return { moved: false };
    try {
      const sourceLocation = locations.find((l) => l.id === record.locationId);
      const copyOnly = entryIsCopyOnly(plan, move);
      if (isReadOnlyLocation(sourceLocation?.kind) && !copyOnly) {
        throw new Error('Cannot move media from a read-only phone backup.');
      }

      const mediaFrom = copyOnly ? await resolveFrom(record) : move.from;

      if (copyOnly) {
        await copyFile(mediaFrom, move.to);
        await applySidecarMoves(mediaFrom, move.to, true);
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
        await applySidecarMoves(move.from, move.to, false);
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
        const locId = location?.id ?? record.locationId;
        rekeyThumbnail(record.id, newId, locId);
        rekeyHeicCache(record.id, newId, locId);
        rekeyMotionCache(record.id, newId, locId);
        rekeyVideoCache(record.id, newId, locId);
        rekeyEdits(record.id, newId, locId);
        rekeyMetadata(record.id, newId);
        rekeyFaces(record.id, newId);
        rekeyAnalysis(record.id, newId);
        index.hashStore.rekey(record.id, newId);
        rekeyLivePhotoReferences(index, record.id, newId);
      }
      return { moved: true };
    } catch (err: unknown) {
      return {
        moved: false,
        failed: {
          photoId: move.photoId,
          from: move.from,
          error: String((err as Error)?.message ?? err),
        },
      };
    }
  };

  const byDestDir = new Map<string, OrganizePlanEntry[]>();
  for (const move of plan.moves) {
    const dir = path.dirname(move.to);
    const list = byDestDir.get(dir) ?? [];
    list.push(move);
    byDestDir.set(dir, list);
  }

  const dirResults = await runPool(
    [...byDestDir.values()],
    organizeConcurrency,
    async (movesInDir) => {
      let localMoved = 0;
      const localFailed: OrganizeResult['failed'] = [];
      for (const move of movesInDir) {
        const outcome = await applyMove(move);
        if (outcome.moved) localMoved++;
        else if (outcome.failed) localFailed.push(outcome.failed);
      }
      return { moved: localMoved, failed: localFailed };
    },
  );

  for (const batch of dirResults) {
    result.moved += batch.moved;
    result.failed.push(...batch.failed);
  }
  onProgress({ done: plan.moves.length, total: plan.moves.length });

  index.flush();

  if (plan.cleanupEmptyDirs) {
    const involved = new Set(
      plan.moves.map((m) => {
        const photo = index.get(makePhotoId(m.to));
        return photo?.locationId;
      }),
    );
    await Promise.all(
      locations
        .filter((location) => involved.has(location.id))
        .map((location) => removeEmptyDirs(location.path)),
    );
  }

  return result;
}
