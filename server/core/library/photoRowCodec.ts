import type { BackupRef, PhotoRecord } from '../../../src/shared/types';

import type { CaptureSource } from '../../../src/shared/captureTaken';

import { mediaKind } from '../../../src/shared/mediaKind';



interface PhotoRow {

  id: string;

  location_id: string;

  path: string;

  name: string;

  ext: string;

  kind: string;

  size: number;

  mtime_ms: number;

  birthtime_ms: number | null;

  width: number | null;

  height: number | null;

  duration_ms: number | null;

  is_live_photo: number;

  live_photo_role: string | null;

  live_photo_companion_id: string | null;

  live_photo_content_id: string | null;

  capture_taken_ms?: number | null;

  capture_source?: string | null;

  capture_confidence?: string | null;

}



interface BackupRefRow {

  file_id: string;

  relative_path: string;

  domain: string;

  source: string | null;

  message_context: string | null;

  protection_class: number | null;

  wrapped_key_b64: string | null;

}



export function backupRefFromRow(row: BackupRefRow): BackupRef {

  const ref: BackupRef = {

    fileID: row.file_id,

    relativePath: row.relative_path,

    domain: row.domain,

  };

  if (row.source) ref.source = row.source as BackupRef['source'];

  if (row.message_context) {

    try {

      ref.messageContext = JSON.parse(row.message_context);

    } catch {

      /* ignore corrupt context */

    }

  }

  if (row.protection_class != null) ref.protectionClass = row.protection_class;

  if (row.wrapped_key_b64) ref.wrappedKeyB64 = row.wrapped_key_b64;

  return ref;

}



export function photoRecordFromRow(row: PhotoRow, backupRow?: BackupRefRow | null): PhotoRecord {

  const record: PhotoRecord = {

    id: row.id,

    locationId: row.location_id,

    path: row.path,

    name: row.name,

    ext: row.ext,

    kind: (row.kind as PhotoRecord['kind']) || mediaKind(row.ext),

    size: row.size,

    mtimeMs: row.mtime_ms,

  };

  if (row.birthtime_ms != null) record.birthtimeMs = row.birthtime_ms;

  if (row.width != null) record.width = row.width;

  if (row.height != null) record.height = row.height;

  if (row.duration_ms != null) record.durationMs = row.duration_ms;

  if (row.is_live_photo) record.isLivePhoto = true;

  if (row.live_photo_role) record.livePhotoRole = row.live_photo_role as PhotoRecord['livePhotoRole'];

  if (row.live_photo_companion_id) record.livePhotoCompanionId = row.live_photo_companion_id;

  if (row.live_photo_content_id) record.livePhotoContentId = row.live_photo_content_id;

  if (row.capture_taken_ms != null && row.capture_taken_ms > 0) {

    record.captureTakenMs = row.capture_taken_ms;

  } else if (row.capture_taken_ms === null) {

    record.captureTakenMs = null;

  }

  if (row.capture_source) record.captureSource = row.capture_source as CaptureSource;

  if (row.capture_confidence) {

    record.captureConfidence = row.capture_confidence as PhotoRecord['captureConfidence'];

  }

  if (backupRow) record.backupRef = backupRefFromRow(backupRow);

  return record;

}



export const PHOTO_SELECT_SQL = `

  SELECT p.id, p.location_id, p.path, p.name, p.ext, p.kind, p.size, p.mtime_ms, p.birthtime_ms,

    p.width, p.height, p.duration_ms, p.is_live_photo, p.live_photo_role, p.live_photo_companion_id,

    p.live_photo_content_id, p.capture_taken_ms, p.capture_source, p.capture_confidence,

    b.file_id, b.relative_path, b.domain, b.source, b.message_context, b.protection_class, b.wrapped_key_b64

  FROM photos p

  LEFT JOIN photo_backup_refs b ON b.photo_id = p.id`;



export type PhotoRecordOrderBy = 'id' | 'date-desc';



export function photoRecordOrderSql(orderBy: PhotoRecordOrderBy): string {

  return orderBy === 'date-desc'

    ? 'p.capture_taken_ms DESC NULLS LAST, p.id DESC'

    : 'p.id';

}



/** Effective sort date for analyze ordering — prefers indexed capture date. */

export function photoAnalyzeSortDateMs(photo: PhotoRecord): number {

  if (photo.captureTakenMs != null && photo.captureTakenMs > 0) {

    return photo.captureTakenMs;

  }

  return photo.mtimeMs;

}



export function sortPhotosForAnalyzeNewestFirst(photos: PhotoRecord[]): PhotoRecord[] {

  return [...photos].sort((a, b) => {

    const dateDiff = photoAnalyzeSortDateMs(b) - photoAnalyzeSortDateMs(a);

    if (dateDiff !== 0) return dateDiff;

    return b.id.localeCompare(a.id);

  });

}


