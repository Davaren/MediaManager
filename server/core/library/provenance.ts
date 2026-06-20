import type { PhotoMetadata, PhotoRecord } from '../../../src/shared/types';
import { defaultDateTakenMs } from '../../../src/shared/photoDate';

export type DateProvenance =
  | 'user'
  | 'exif'
  | 'ios_photos_db'
  | 'path'
  | 'message'
  | 'birthtime'
  | 'mtime';

export interface DateCandidate {
  ms: number;
  provenance: DateProvenance;
}

const PROVENANCE_RANK: Record<DateProvenance, number> = {
  user: 7,
  exif: 6,
  ios_photos_db: 5,
  path: 4,
  message: 3,
  birthtime: 2,
  mtime: 1,
};

export function provenanceRank(provenance: DateProvenance): number {
  return PROVENANCE_RANK[provenance] ?? 0;
}

export function shouldUpgradeProvenance(
  current: DateProvenance,
  next: DateProvenance,
): boolean {
  return provenanceRank(next) >= provenanceRank(current);
}

export interface EffectiveDateInput {
  metadata?: PhotoMetadata | null;
  exifDateMs?: number;
  iosDateMs?: number;
  pathDateMs?: number;
  messageDateMs?: number;
  photo: Pick<PhotoRecord, 'mtimeMs' | 'birthtimeMs'>;
  currentProvenance?: DateProvenance;
}

/** Resolve effective capture date using provenance priority chain. */
export function resolveEffectiveDate(input: EffectiveDateInput): DateCandidate {
  const override = input.metadata?.dateTakenMs;
  if (override !== undefined && override > 0 && input.metadata?.updatedAt) {
    return { ms: override, provenance: 'user' };
  }
  if (input.metadata?.dateTakenMs !== undefined && input.metadata.dateTakenMs > 0) {
    const src = input.currentProvenance ?? 'mtime';
    if (src === 'user' || provenanceRank(src) >= provenanceRank('exif')) {
      return { ms: input.metadata.dateTakenMs, provenance: src };
    }
  }

  const chain: Array<DateCandidate | undefined> = [
    input.exifDateMs !== undefined && input.exifDateMs > 0
      ? { ms: input.exifDateMs, provenance: 'exif' }
      : undefined,
    input.iosDateMs !== undefined && input.iosDateMs > 0
      ? { ms: input.iosDateMs, provenance: 'ios_photos_db' }
      : undefined,
    input.pathDateMs !== undefined && input.pathDateMs > 0
      ? { ms: input.pathDateMs, provenance: 'path' }
      : undefined,
    input.messageDateMs !== undefined && input.messageDateMs > 0
      ? { ms: input.messageDateMs, provenance: 'message' }
      : undefined,
    input.photo.birthtimeMs !== undefined && input.photo.birthtimeMs > 0
      ? { ms: input.photo.birthtimeMs, provenance: 'birthtime' }
      : undefined,
    { ms: defaultDateTakenMs(input.photo), provenance: 'mtime' },
  ];

  for (const candidate of chain) {
    if (!candidate) continue;
    if (
      input.currentProvenance &&
      input.currentProvenance !== 'user' &&
      !shouldUpgradeProvenance(input.currentProvenance, candidate.provenance)
    ) {
      continue;
    }
    return candidate;
  }

  return { ms: defaultDateTakenMs(input.photo), provenance: 'mtime' };
}
