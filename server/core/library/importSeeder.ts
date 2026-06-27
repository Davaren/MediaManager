import { captureDateFromExifRecord, IMAGE_EMBEDDED_EXIF_PICK } from '../capture/imageEmbedded';
import type { EmbeddedCaptureHint } from '../../../src/shared/captureTaken';
import { parseExif } from '../exifrRead';
import type { PhotoMetadata } from '../../../src/shared/types';
import { supportsExifDate } from '../../../src/shared/mediaExtensions';
import { getLibraryDb, scheduleLibraryFlush } from './libraryDb';
import type { WritableDb } from '../sqlite/writableDb';
import { isValidGpsCoordinate, normalizeGps } from '../geo/geoUtils';

export interface EmbeddedMetadata {
  caption?: string;
  notes?: string;
  rating?: number;
  tags: string[];
  exifDateMs?: number;
  embeddedCapture?: EmbeddedCaptureHint;
  gpsLatitude?: number;
  gpsLongitude?: number;
}

export interface ImportSeederContext {
  photoId: string;
  filePath: string;
  ext: string;
  metadata?: PhotoMetadata | null;
}

function parseRating(value: unknown): number | undefined {
  if (typeof value === 'number' && value >= 1 && value <= 5) return Math.round(value);
  if (typeof value === 'number' && value > 5) return Math.min(5, Math.max(1, Math.round(value / 20)));
  return undefined;
}

/** Read embedded EXIF/IPTC metadata from a media file. */
export async function readEmbeddedMetadata(
  filePath: string,
  ext: string,
): Promise<EmbeddedMetadata> {
  const lower = ext.toLowerCase();
  const result: EmbeddedMetadata = { tags: [] };
  if (!supportsExifDate(lower) && !['.jpg', '.jpeg', '.png', '.tif', '.tiff', '.webp'].includes(lower)) {
    return result;
  }

  try {
    const data = (await parseExif(filePath, {
      pick: [
        ...IMAGE_EMBEDDED_EXIF_PICK,
        'ImageDescription',
        'UserComment',
        'Rating',
        'Keywords',
        'latitude',
        'longitude',
      ],
      iptc: true,
      reviveValues: true,
    })) as Record<string, unknown> | undefined;
    if (!data) return result;

    if (typeof data.ImageDescription === 'string' && data.ImageDescription.trim()) {
      result.caption = data.ImageDescription.trim();
    }
    if (typeof data.UserComment === 'string' && data.UserComment.trim()) {
      result.notes = data.UserComment.trim();
    }
    const rating = parseRating(data.Rating);
    if (rating) result.rating = rating;

    const keywords = data.Keywords;
    if (Array.isArray(keywords)) {
      for (const kw of keywords) {
        if (typeof kw === 'string' && kw.trim()) result.tags.push(kw.trim());
      }
    } else if (typeof keywords === 'string' && keywords.trim()) {
      for (const part of keywords.split(/[,;]/)) {
        const t = part.trim();
        if (t) result.tags.push(t);
      }
    }

    const embeddedCapture = captureDateFromExifRecord(data);
    if (embeddedCapture) {
      result.embeddedCapture = embeddedCapture;
      result.exifDateMs = embeddedCapture.ms;
    }

    if (isValidGpsCoordinate(data.latitude, data.longitude)) {
      const gps = normalizeGps(data.latitude as number, data.longitude as number);
      result.gpsLatitude = gps.latitude;
      result.gpsLongitude = gps.longitude;
    }
  } catch {
    /* unreadable EXIF */
  }

  return result;
}

function isUserSourced(source: string | null | undefined): boolean {
  return source === 'user';
}

function upsertImportedTag(database: WritableDb, photoId: string, tag: string, kind: 'exif' | 'iptc'): void {
  database
    .prepare(
      `INSERT INTO photo_tags (photo_id, tag, kind) VALUES (?, ?, ?)
       ON CONFLICT(photo_id, tag, kind) DO NOTHING`,
    )
    .run(photoId, tag.toLowerCase(), kind);
}

/** Seed library tables from embedded file metadata; respects user overrides. */
export async function seedFromEmbeddedFile(ctx: ImportSeederContext): Promise<EmbeddedMetadata> {
  const embedded = await readEmbeddedMetadata(ctx.filePath, ctx.ext);
  const database = getLibraryDb();
  const existing = database
    .prepare('SELECT caption_source, rating_source, notes_source FROM photo_metadata WHERE photo_id = ?')
    .get(ctx.photoId) as Record<string, unknown> | undefined;

  const captionSource = existing?.caption_source as string | undefined;
  const ratingSource = existing?.rating_source as string | undefined;
  const notesSource = existing?.notes_source as string | undefined;

  const now = Date.now();
  let caption = embedded.caption;
  let notes = embedded.notes;
  let rating = embedded.rating;
  let newCaptionSource: string | null = null;
  let newRatingSource: string | null = null;
  let newNotesSource: string | null = null;

  if (caption && !isUserSourced(captionSource)) {
    newCaptionSource = 'exif';
  } else {
    caption = undefined;
  }
  if (notes && !isUserSourced(notesSource)) {
    newNotesSource = 'exif';
  } else {
    notes = undefined;
  }
  if (rating && !isUserSourced(ratingSource)) {
    newRatingSource = 'exif';
  } else {
    rating = undefined;
  }

  if (caption !== undefined || notes !== undefined || rating !== undefined || ctx.metadata?.dateTakenMs) {
    database
      .prepare(
        `INSERT INTO photo_metadata (photo_id, caption, notes, rating, date_override_ms, updated_at, caption_source, rating_source, notes_source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(photo_id) DO UPDATE SET
           caption = COALESCE(excluded.caption, photo_metadata.caption),
           notes = COALESCE(excluded.notes, photo_metadata.notes),
           rating = COALESCE(excluded.rating, photo_metadata.rating),
           updated_at = excluded.updated_at,
           caption_source = COALESCE(excluded.caption_source, photo_metadata.caption_source),
           rating_source = COALESCE(excluded.rating_source, photo_metadata.rating_source),
           notes_source = COALESCE(excluded.notes_source, photo_metadata.notes_source)`,
      )
      .run(
        ctx.photoId,
        caption ?? null,
        notes ?? null,
        rating ?? null,
        ctx.metadata?.dateTakenMs ?? null,
        ctx.metadata?.updatedAt ?? now,
        newCaptionSource,
        newRatingSource,
        newNotesSource,
      );
  }

  database.prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND kind IN ('exif', 'iptc')`).run(ctx.photoId);
  for (const tag of embedded.tags) {
    upsertImportedTag(database, ctx.photoId, tag, 'iptc');
  }

  scheduleLibraryFlush();
  return embedded;
}
