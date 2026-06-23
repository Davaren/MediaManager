import type { DupeGroup, DupeProgress, FindSimilarOptions } from '../../src/shared/types';
import { DEFAULT_SIMILAR_THRESHOLD } from '../../src/shared/types';
import { findDuplicateGroups } from '../../src/shared/duplicateScan';
import type { DuplicateScanCandidate } from '../../src/shared/duplicateScan';
import { hammingDistance } from '../../src/shared/duplicateGrouping';
import { dhashBucketKeyFromHex, adjacentBucketKeys } from '../../src/shared/dhashCodec';
import type { PhotoIndex } from './store';
import { runPool } from './workPool';
import { getPerformanceLimits } from './ai/hardwareProfile';
import { applySemaphoreLimits } from './semaphore';
import { resetDhashWorkerPool } from './dhashWorkerRunner';
import { isBackupLocation } from './backups/detect';
import { ensureContentHashes, ensureDhash } from './photoContentHash';

function* iterateDupesCandidates(index: PhotoIndex, locationIds: string[]): Generator<DuplicateScanCandidate> {
  for (const locationId of locationIds) {
    const ids = index.getIdsByLocation(locationId);
    const photos = index.getBatch
      ? index.getBatch(ids)
      : ids.map((id) => index.get(id)).filter((photo): photo is NonNullable<typeof photo> => !!photo);
    for (const photo of photos) {
      yield {
        photoId: photo.id,
        locationId: photo.locationId,
        size: photo.size,
        mtimeMs: photo.mtimeMs,
        kind: photo.kind,
        path: photo.path,
      };
    }
  }
}

export async function findDuplicates(
  locationIds: string[],
  index: PhotoIndex,
  includeSimilar: boolean,
  threshold: number,
  onProgress: (p: DupeProgress) => void,
  isCancelled: () => boolean,
): Promise<DupeGroup[]> {
  const limits = getPerformanceLimits();
  applySemaphoreLimits(limits);
  resetDhashWorkerPool();

  const hashStore = index.hashStore;

  return findDuplicateGroups({
    hashStore,
    locationIds,
    includeSimilar,
    threshold,
    onProgress,
    isCancelled,
    iterateCandidates: () => iterateDupesCandidates(index, locationIds),
    concurrency: limits.dupeConcurrency,
    runPool,
    computeHashes: async (candidate, cached, needsSha256) => {
      const diskPath = candidate.path ?? index.get(candidate.photoId)?.path;
      if (!diskPath) return {};

      const wantSha256 = !cached.sha256 && needsSha256;
      const wantDhash =
        includeSimilar && candidate.kind !== 'video' && candidate.kind !== 'audio' && !cached.dhash;

      if (wantSha256 && wantDhash) {
        return ensureContentHashes(hashStore, candidate, diskPath, {
          sha256: true,
          dhash: true,
          deferFlush: true,
        });
      }
      if (wantSha256) {
        return ensureContentHashes(hashStore, candidate, diskPath, {
          sha256: true,
          deferFlush: true,
        });
      }
      if (wantDhash) {
        return ensureContentHashes(hashStore, candidate, diskPath, {
          dhash: true,
          deferFlush: true,
        });
      }
      return {};
    },
  });
}

export function resolveDupeScanLocationIds(
  allLocations: { id: string; kind: string }[],
  requestedIds: string[],
): string[] {
  const scannableIds = new Set(
    allLocations.filter((l) => !isBackupLocation(l.kind)).map((l) => l.id),
  );
  if (requestedIds.length === 0) return [...scannableIds];
  return requestedIds.filter((id) => scannableIds.has(id));
}

export async function findSimilarPhotos(
  photoId: string,
  candidateIds: string[],
  index: PhotoIndex,
  options: FindSimilarOptions = {},
): Promise<{ anchorId: string; matches: { id: string; distance: number }[] }> {
  const threshold = options.threshold ?? DEFAULT_SIMILAR_THRESHOLD;
  const excludeExact = options.excludeExact ?? true;
  const hashStore = index.hashStore;

  const anchorRaw = index.get(photoId);
  if (!anchorRaw) throw new Error('Photo not found');
  if (anchorRaw.kind === 'video' || anchorRaw.kind === 'audio') {
    return { anchorId: photoId, matches: [] };
  }

  const anchorMeta = {
    photoId: anchorRaw.id,
    locationId: anchorRaw.locationId,
    size: anchorRaw.size,
    mtimeMs: anchorRaw.mtimeMs,
    kind: anchorRaw.kind,
  };
  const anchorDhash = await ensureDhash(hashStore, anchorMeta, anchorRaw.path);
  if (!anchorDhash) {
    return { anchorId: photoId, matches: [] };
  }

  const anchorHashes = hashStore.get(photoId, anchorRaw);
  const anchorBucketKeys = adjacentBucketKeys(dhashBucketKeyFromHex(anchorDhash));
  const bucketCandidateIds = new Set(
    hashStore.getIdsInDhashBuckets(anchorBucketKeys, [anchorRaw.locationId]),
  );

  const candidateRecords = index.getBatch
    ? index.getBatch(candidateIds)
    : candidateIds.map((id) => index.get(id)).filter((photo): photo is NonNullable<typeof photo> => !!photo);
  const candidateById = new Map(candidateRecords.map((photo) => [photo.id, photo]));

  const matches: { id: string; distance: number }[] = [];
  let hashed = 0;

  for (const candidateId of candidateIds) {
    if (candidateId === photoId) continue;
    if (bucketCandidateIds.size > 0 && !bucketCandidateIds.has(candidateId)) continue;

    const candidate = candidateById.get(candidateId);
    if (!candidate || candidate.kind === 'video' || candidate.kind === 'audio') continue;

    const candidateHashes = hashStore.get(candidateId, candidate);
    if (
      excludeExact &&
      anchorHashes?.sha256 &&
      candidateHashes?.sha256 &&
      anchorHashes.sha256 === candidateHashes.sha256
    ) {
      continue;
    }

    const dhash = await ensureDhash(
      hashStore,
      {
        photoId: candidate.id,
        locationId: candidate.locationId,
        size: candidate.size,
        mtimeMs: candidate.mtimeMs,
        kind: candidate.kind,
      },
      candidate.path,
    );
    if (!dhash) continue;

    const distance = hammingDistance(anchorDhash, dhash);
    if (distance <= threshold) {
      matches.push({ id: candidateId, distance });
    }
    hashed++;
    if (hashed % 25 === 0) {
      hashStore.flush();
    }
  }

  hashStore.flush();
  matches.sort((a, b) => {
    const ca = candidateById.get(a.id);
    const cb = candidateById.get(b.id);
    return a.distance - b.distance || (ca?.name ?? '').localeCompare(cb?.name ?? '');
  });
  return { anchorId: photoId, matches };
}
