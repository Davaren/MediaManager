/** How capture_taken_ms was determined — ordered by trust in resolveCaptureTaken. */
import { defaultDateTakenMs } from './photoDate';

export type CaptureSource =
  | 'user'
  | 'exif_datetime_original'
  | 'exif_create_date'
  | 'xmp_create_date'
  | 'iptc_create_date'
  | 'video_creation_time'
  | 'ios_photos_db'
  | 'message'
  | 'filesystem_min'
  | 'unknown';

export type CaptureConfidence = 'high' | 'low' | 'none';

export interface CaptureTaken {
  ms: number | null;
  source: CaptureSource;
  confidence: CaptureConfidence;
}

export interface EmbeddedCaptureHint {
  ms: number;
  source: Exclude<
    CaptureSource,
    'user' | 'ios_photos_db' | 'message' | 'filesystem_min' | 'unknown'
  >;
}

export interface ResolveCaptureInput {
  userDateMs?: number;
  userDateOverride?: boolean;
  embedded?: EmbeddedCaptureHint;
  iosDateMs?: number;
  messageDateMs?: number;
  photo: { mtimeMs: number; birthtimeMs?: number };
}

export function captureConfidenceForSource(source: CaptureSource): CaptureConfidence {
  if (source === 'unknown') return 'none';
  if (source === 'filesystem_min') return 'low';
  return 'high';
}

function positiveMs(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return undefined;
  return value;
}

/** Last-resort capture date: earlier of filesystem created and modified. */
export function filesystemMinCaptureMs(photo: {
  mtimeMs: number;
  birthtimeMs?: number;
}): number | undefined {
  const ms = defaultDateTakenMs(photo);
  if (!Number.isFinite(ms) || ms <= 0) return undefined;
  return ms;
}

/** Resolve catalog capture date — embedded/platform first, filesystem min last. */
export function resolveCaptureTaken(input: ResolveCaptureInput): CaptureTaken {
  const userMs = positiveMs(input.userDateMs);
  if (input.userDateOverride && userMs !== undefined) {
    return { ms: userMs, source: 'user', confidence: 'high' };
  }

  if (input.embedded && positiveMs(input.embedded.ms) !== undefined) {
    const source = input.embedded.source;
    return {
      ms: input.embedded.ms,
      source,
      confidence: captureConfidenceForSource(source),
    };
  }

  const iosMs = positiveMs(input.iosDateMs);
  if (iosMs !== undefined) {
    return { ms: iosMs, source: 'ios_photos_db', confidence: 'high' };
  }

  const messageMs = positiveMs(input.messageDateMs);
  if (messageMs !== undefined) {
    return { ms: messageMs, source: 'message', confidence: 'high' };
  }

  const fsMs = filesystemMinCaptureMs(input.photo);
  if (fsMs !== undefined) {
    return { ms: fsMs, source: 'filesystem_min', confidence: 'low' };
  }

  return { ms: null, source: 'unknown', confidence: 'none' };
}
