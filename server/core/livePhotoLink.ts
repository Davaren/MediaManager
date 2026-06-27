import * as path from 'path';
import type { ManagedLocation, PhotoRecord, ScanProgress } from '../../src/shared/types';
import { DEFAULT_SIMILAR_THRESHOLD } from '../../src/shared/types';
import { IMAGE_EXTENSIONS } from '../../src/shared/mediaKind';
import { hammingDistance } from '../../src/shared/duplicateGrouping';
import type { HashStore } from '../../src/shared/hashStore.types';
import type { PhotoIndex } from './store';
import { shouldReportScanProgress, type ScanLocationOptions } from './scanner';
import {
  fileContainsContentId,
  isLivePhotoProbeCandidate,
  readLivePhotoSignals,
} from './livePhotoMetadata';
import { runPool } from './workPool';
import { getPerformanceLimits } from './ai/hardwareProfile';
import { decodeVideoSampleFrames } from './ai/videoFrameDecode';
import { ensureDhash } from './photoContentHash';
import { computeDhashFromDecodedImage } from './photoDhashSharp';

export interface LivePhotoPairPaths {
  photoRelativePath: string;
  videoRelativePath: string;
}

const STILL_PREFERENCE = ['.heic', '.heif', '.jpg', '.jpeg', '.png', '.tif', '.tiff'];
const VIDEO_PREFERENCE = ['.mov', '.mp4', '.m4v'];

function clearLivePhotoFields(record: PhotoRecord): PhotoRecord {
  const next = { ...record };
  delete next.isLivePhoto;
  delete next.livePhotoRole;
  delete next.livePhotoCompanionId;
  delete next.livePhotoContentId;
  return next;
}

function applyPair(primary: PhotoRecord, companion: PhotoRecord, contentId: string): void {
  primary.isLivePhoto = true;
  primary.livePhotoRole = 'primary';
  primary.livePhotoCompanionId = companion.id;
  primary.livePhotoContentId = contentId;
  companion.livePhotoRole = 'companion';
  companion.livePhotoCompanionId = primary.id;
  companion.livePhotoContentId = contentId;
  delete companion.isLivePhoto;
}

function stillRank(ext: string): number {
  const idx = STILL_PREFERENCE.indexOf(ext.toLowerCase());
  return idx === -1 ? STILL_PREFERENCE.length : idx;
}

function videoRank(ext: string): number {
  const idx = VIDEO_PREFERENCE.indexOf(ext.toLowerCase());
  return idx === -1 ? VIDEO_PREFERENCE.length : idx;
}

function pickPrimaryStill(photos: PhotoRecord[], video: PhotoRecord): PhotoRecord {
  return [...photos].sort((a, b) => {
    const rank = stillRank(a.ext) - stillRank(b.ext);
    if (rank !== 0) return rank;
    return Math.abs(a.mtimeMs - video.mtimeMs) - Math.abs(b.mtimeMs - video.mtimeMs);
  })[0]!;
}

function isStillCandidate(record: PhotoRecord): boolean {
  return record.kind === 'photo' && IMAGE_EXTENSIONS.has(record.ext.toLowerCase());
}

function isVideoCandidate(record: PhotoRecord): boolean {
  return record.kind === 'video' && VIDEO_PREFERENCE.includes(record.ext.toLowerCase());
}

export function normalizeBackupMediaPath(relativePath: string): string {
  return relativePath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

export function buildBackupPathIndex(records: PhotoRecord[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const record of records) {
    const rel = record.backupRef?.relativePath;
    if (!rel) continue;
    map.set(normalizeBackupMediaPath(rel), record.id);
  }
  return map;
}

export function resolveIndexedPhotoByPath(
  pathIndex: Map<string, string>,
  relativePath: string,
): string | undefined {
  const normalized = normalizeBackupMediaPath(relativePath);
  const direct = pathIndex.get(normalized);
  if (direct) return direct;
  const basename = normalized.split('/').pop();
  if (!basename) return undefined;
  for (const [key, id] of pathIndex) {
    if (key.endsWith(`/${basename}`) || key === basename) return id;
  }
  return undefined;
}

export function applyLivePhotoPairsByPath(
  locationId: string,
  index: PhotoIndex,
  pairs: LivePhotoPairPaths[],
): number {
  const records: PhotoRecord[] = [];
  index.forEachByLocation(locationId, (record) => records.push(record));
  const pathIndex = buildBackupPathIndex(records);
  let linked = 0;

  for (const pair of pairs) {
    const photoId = resolveIndexedPhotoByPath(pathIndex, pair.photoRelativePath);
    const videoId = resolveIndexedPhotoByPath(pathIndex, pair.videoRelativePath);
    if (!photoId || !videoId || photoId === videoId) continue;

    const primary = index.get(photoId);
    const companion = index.get(videoId);
    if (!primary || !companion) continue;

    const contentId =
      primary.livePhotoContentId ?? companion.livePhotoContentId ?? `path:${photoId}:${videoId}`;
    applyPair(primary, companion, contentId);
    index.upsert(primary, true);
    index.upsert(companion, true);
    linked++;
  }
  return linked;
}

interface ProbeResult {
  id: string;
  contentId?: string;
  embeddedMotionPhoto?: boolean;
}

const BASENAME_STILL_EXTS = new Set(['.heic', '.heif', '.jpg', '.jpeg']);

function basenameKey(record: PhotoRecord): string {
  return path.basename(record.path, path.extname(record.path)).toLowerCase();
}

/** True when still dhash is within threshold of at least one video sample frame dhash. */
export function stillMatchesVideoFrameDhashes(
  stillDhash: string,
  frameDhashes: string[],
  threshold = DEFAULT_SIMILAR_THRESHOLD,
): boolean {
  for (const frameDhash of frameDhashes) {
    if (hammingDistance(stillDhash, frameDhash) <= threshold) return true;
  }
  return false;
}

export async function computeVideoSampleFrameDhashes(
  videoPath: string,
  durationMs?: number,
): Promise<string[]> {
  const { decoded } = await decodeVideoSampleFrames(videoPath, durationMs);
  const dhashes: string[] = [];
  for (const frame of decoded) {
    const dhash = await computeDhashFromDecodedImage(frame);
    if (dhash) dhashes.push(dhash);
  }
  return dhashes;
}

export async function verifyBasenameVisualMatch(
  still: PhotoRecord,
  video: PhotoRecord,
  stillPath: string,
  videoPath: string,
  hashStore: HashStore,
  threshold = DEFAULT_SIMILAR_THRESHOLD,
): Promise<boolean> {
  const stillDhash = await ensureDhash(
    hashStore,
    {
      photoId: still.id,
      locationId: still.locationId,
      size: still.size,
      mtimeMs: still.mtimeMs,
      kind: still.kind,
    },
    stillPath,
  );
  if (!stillDhash) return false;

  const frameDhashes = await computeVideoSampleFrameDhashes(videoPath, video.durationMs);
  if (frameDhashes.length === 0) return false;

  return stillMatchesVideoFrameDhashes(stillDhash, frameDhashes, threshold);
}

export type BasenameSimilarityVerifier = (
  still: PhotoRecord,
  video: PhotoRecord,
  stillPath: string,
  videoPath: string,
) => Promise<boolean>;

async function pairByBasename(
  records: PhotoRecord[],
  usedPhotos: Set<string>,
  usedVideos: Set<string>,
  deps: {
    resolvePath: (record: PhotoRecord) => Promise<string | null>;
    hashStore: HashStore;
    threshold?: number;
    verifySimilarity?: BasenameSimilarityVerifier;
    isCancelled?: () => boolean;
  },
): Promise<Map<string, { primaryId: string; companionId: string }>> {
  const byDir = new Map<string, { photos: PhotoRecord[]; videos: PhotoRecord[] }>();

  for (const record of records) {
    const dir = path.dirname(record.path).toLowerCase();
    const bucket = byDir.get(dir) ?? { photos: [], videos: [] };
    if (
      isStillCandidate(record) &&
      BASENAME_STILL_EXTS.has(record.ext.toLowerCase()) &&
      !usedPhotos.has(record.id)
    ) {
      bucket.photos.push(record);
    } else if (
      isVideoCandidate(record) &&
      record.ext.toLowerCase() === '.mov' &&
      !usedVideos.has(record.id)
    ) {
      bucket.videos.push(record);
    }
    byDir.set(dir, bucket);
  }

  const pairs = new Map<string, { primaryId: string; companionId: string }>();
  for (const [dir, bucket] of byDir) {
    const videosByBase = new Map(bucket.videos.map((v) => [basenameKey(v), v]));
    const photosByBase = new Map<string, PhotoRecord[]>();
    for (const photo of bucket.photos) {
      const base = basenameKey(photo);
      const list = photosByBase.get(base) ?? [];
      list.push(photo);
      photosByBase.set(base, list);
    }
    for (const [base, photos] of photosByBase) {
      const video = videosByBase.get(base);
      if (!video || usedVideos.has(video.id)) continue;
      const stillCandidates = photos.filter((p) => !usedPhotos.has(p.id));
      if (stillCandidates.length === 0) continue;

      const videoPath = await deps.resolvePath(video);
      if (!videoPath) continue;

      const verify =
        deps.verifySimilarity ??
        ((still, vid, stillPath, vidPath) =>
          verifyBasenameVisualMatch(
            still,
            vid,
            stillPath,
            vidPath,
            deps.hashStore,
            deps.threshold ?? DEFAULT_SIMILAR_THRESHOLD,
          ));

      const matching: PhotoRecord[] = [];
      for (const still of stillCandidates) {
        if (deps.isCancelled?.()) break;
        const stillPath = await deps.resolvePath(still);
        if (!stillPath) continue;
        if (await verify(still, video, stillPath, videoPath)) {
          matching.push(still);
        }
      }
      if (matching.length === 0) continue;

      const primary = pickPrimaryStill(matching, video);
      const key = `basename:${dir}:${base}`;
      pairs.set(key, { primaryId: primary.id, companionId: video.id });
      usedPhotos.add(primary.id);
      usedVideos.add(video.id);
    }
  }

  return pairs;
}

function pairByContentIds(
  records: PhotoRecord[],
): Map<string, { primaryId: string; companionId: string }> {
  const byContentId = new Map<string, { photos: PhotoRecord[]; videos: PhotoRecord[] }>();
  for (const record of records) {
    const contentId = record.livePhotoContentId;
    if (!contentId) continue;
    const bucket = byContentId.get(contentId) ?? { photos: [], videos: [] };
    if (isStillCandidate(record)) bucket.photos.push(record);
    else if (isVideoCandidate(record)) bucket.videos.push(record);
    byContentId.set(contentId, bucket);
  }

  const pairs = new Map<string, { primaryId: string; companionId: string }>();
  const usedPhotos = new Set<string>();
  const usedVideos = new Set<string>();

  for (const [contentId, bucket] of byContentId) {
    if (bucket.photos.length === 0 || bucket.videos.length === 0) continue;

    const availableVideos = bucket.videos.filter((v) => !usedVideos.has(v.id));
    for (const video of availableVideos) {
      const stillCandidates = bucket.photos.filter((p) => !usedPhotos.has(p.id));
      if (stillCandidates.length === 0) break;
      const primary = pickPrimaryStill(stillCandidates, video);
      if (usedPhotos.has(primary.id) || usedVideos.has(video.id)) continue;
      pairs.set(contentId, { primaryId: primary.id, companionId: video.id });
      usedPhotos.add(primary.id);
      usedVideos.add(video.id);
    }
  }

  return pairs;
}

async function pairByBinaryContentId(
  records: PhotoRecord[],
  usedPhotos: Set<string>,
  usedVideos: Set<string>,
  resolvePath: (record: PhotoRecord) => Promise<string | null>,
): Promise<Map<string, { primaryId: string; companionId: string }>> {
  const byDir = new Map<string, { photos: PhotoRecord[]; videos: PhotoRecord[] }>();

  for (const record of records) {
    const dir = path.dirname(record.path).toLowerCase();
    const bucket = byDir.get(dir) ?? { photos: [], videos: [] };
    if (
      isStillCandidate(record) &&
      BASENAME_STILL_EXTS.has(record.ext.toLowerCase()) &&
      !usedPhotos.has(record.id)
    ) {
      bucket.photos.push(record);
    } else if (
      isVideoCandidate(record) &&
      record.ext.toLowerCase() === '.mov' &&
      record.livePhotoContentId &&
      !usedVideos.has(record.id)
    ) {
      bucket.videos.push(record);
    }
    byDir.set(dir, bucket);
  }

  const pairs = new Map<string, { primaryId: string; companionId: string }>();

  for (const bucket of byDir.values()) {
    for (const video of bucket.videos) {
      if (usedVideos.has(video.id)) continue;
      const contentId = video.livePhotoContentId;
      if (!contentId) continue;

      const matches: PhotoRecord[] = [];
      for (const still of bucket.photos) {
        if (usedPhotos.has(still.id)) continue;
        const filePath = await resolvePath(still);
        if (!filePath) continue;
        if (await fileContainsContentId(filePath, contentId)) matches.push(still);
      }
      if (matches.length === 0) continue;

      const primary = pickPrimaryStill(matches, video);
      pairs.set(`binary:${contentId}`, { primaryId: primary.id, companionId: video.id });
      usedPhotos.add(primary.id);
      usedVideos.add(video.id);
    }
  }

  return pairs;
}

export async function linkLivePhotosForLocation(
  locationId: string,
  index: PhotoIndex,
  options: {
    resolvePath?: (record: PhotoRecord) => Promise<string | null>;
    isCancelled?: () => boolean;
    basenameSimilarityThreshold?: number;
    verifyBasenameSimilarity?: BasenameSimilarityVerifier;
    onProgress?: (stepDone: number, stepTotal: number) => void;
  } = {},
): Promise<number> {
  const records: PhotoRecord[] = [];
  index.forEachByLocation(locationId, (record) => records.push({ ...record }));

  const probeTargets = records.filter((r) => isLivePhotoProbeCandidate(r.kind, r.ext));
  const limits = getPerformanceLimits();
  const stepTotal = probeTargets.length;
  let stepDone = 0;

  if (stepTotal > 0) {
    options.onProgress?.(0, stepTotal);
  }

  const probeResults = await runPool(
    probeTargets,
    limits.dupeConcurrency,
    async (record): Promise<ProbeResult> => {
      try {
        if (record.livePhotoContentId) {
          return { id: record.id, contentId: record.livePhotoContentId };
        }
        if (
          record.isLivePhoto &&
          record.livePhotoRole !== 'companion' &&
          !record.livePhotoCompanionId
        ) {
          return { id: record.id, embeddedMotionPhoto: true };
        }
        const filePath = options.resolvePath ? await options.resolvePath(record) : record.path;
        if (!filePath) return { id: record.id };
        const signals = await readLivePhotoSignals(filePath, record.kind, record.ext);
        return {
          id: record.id,
          ...(signals.contentId ? { contentId: signals.contentId } : {}),
          ...(signals.embeddedMotionPhoto ? { embeddedMotionPhoto: true } : {}),
        };
      } catch {
        return { id: record.id };
      } finally {
        stepDone++;
        if (shouldReportScanProgress(stepDone) || stepDone === stepTotal) {
          options.onProgress?.(stepDone, stepTotal);
        }
      }
    },
    { isCancelled: options.isCancelled },
  );

  const embeddedMotion = new Set<string>();
  const contentIds = new Map<string, string>();
  for (const result of probeResults) {
    if (!result) continue;
    if (result.embeddedMotionPhoto) embeddedMotion.add(result.id);
    if (result.contentId) contentIds.set(result.id, result.contentId);
  }
  for (const record of records) {
    if (record.livePhotoContentId && !contentIds.has(record.id)) {
      contentIds.set(record.id, record.livePhotoContentId);
    }
  }

  const working = records.map((record) => {
    const cleared = clearLivePhotoFields(record);
    const contentId = contentIds.get(record.id);
    if (contentId) cleared.livePhotoContentId = contentId;
    if (embeddedMotion.has(record.id)) cleared.isLivePhoto = true;
    return cleared;
  });

  const pairs = pairByContentIds(working);
  const usedPhotos = new Set<string>();
  const usedVideos = new Set<string>();
  for (const { primaryId, companionId } of pairs.values()) {
    usedPhotos.add(primaryId);
    usedVideos.add(companionId);
  }

  const resolvePath =
    options.resolvePath ?? (async (record: PhotoRecord) => record.path);
  for (const [key, pair] of await pairByBasename(working, usedPhotos, usedVideos, {
    resolvePath,
    hashStore: index.hashStore,
    threshold: options.basenameSimilarityThreshold,
    verifySimilarity: options.verifyBasenameSimilarity,
    isCancelled: options.isCancelled,
  })) {
    pairs.set(key, pair);
  }

  for (const [key, pair] of await pairByBinaryContentId(
    working,
    usedPhotos,
    usedVideos,
    resolvePath,
  )) {
    pairs.set(key, pair);
  }

  const primaryById = new Map<string, PhotoRecord>();
  const companionById = new Map<string, PhotoRecord>();

  for (const { primaryId, companionId } of pairs.values()) {
    const primary = working.find((r) => r.id === primaryId);
    const companion = working.find((r) => r.id === companionId);
    if (!primary || !companion) continue;
    const contentId =
      primary.livePhotoContentId ??
      companion.livePhotoContentId ??
      `path:${primaryId}:${companionId}`;
    applyPair(primary, companion, contentId);
    primaryById.set(primaryId, primary);
    companionById.set(companionId, companion);
  }

  for (const record of working) {
    if (primaryById.has(record.id) || companionById.has(record.id)) {
      const updated = primaryById.get(record.id) ?? companionById.get(record.id)!;
      index.upsert(updated, true);
      continue;
    }
    index.upsert(record, true);
  }

  return pairs.size;
}

/** Update companion pointers when a photo id is rekeyed after organize/move. */
export function rekeyLivePhotoReferences(index: PhotoIndex, oldId: string, newId: string): void {
  const record = index.get(newId);
  if (!record) return;

  index.forEachByLocation(record.locationId, (other) => {
    if (other.livePhotoCompanionId !== oldId) return;
    index.upsert({ ...other, livePhotoCompanionId: newId }, true);
  });

  if (record.livePhotoCompanionId === oldId) {
    index.upsert({ ...record, livePhotoCompanionId: newId }, true);
  }
}

export async function finishLocationScanWithLivePhotoLink(
  location: ManagedLocation,
  index: PhotoIndex,
  onProgress: (p: ScanProgress) => void,
  stats: { found: number; processed: number; currentFolder?: string },
  options: ScanLocationOptions & {
    resolvePath?: (record: PhotoRecord) => Promise<string | null>;
  } = {},
): Promise<void> {
  onProgress({
    locationId: location.id,
    phase: 'linking-live-photos',
    found: stats.found,
    processed: stats.processed,
    currentFolder: stats.currentFolder,
    stepDone: 0,
    stepTotal: 0,
  });
  try {
    await linkLivePhotosForLocation(location.id, index, {
      resolvePath: options.resolvePath,
      isCancelled: options.shouldCancel,
      onProgress: (stepDone, stepTotal) => {
        onProgress({
          locationId: location.id,
          phase: 'linking-live-photos',
          found: stats.found,
          processed: stats.processed,
          currentFolder: stats.currentFolder,
          stepDone,
          stepTotal,
        });
      },
    });
  } catch (err) {
    console.error('[live-photo-link] failed for location', location.id, err);
  }
  index.flush();
  onProgress({
    locationId: location.id,
    phase: 'done',
    found: stats.found,
    processed: stats.processed,
    currentFolder: stats.currentFolder,
  });
}
