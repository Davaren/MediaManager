import * as fs from 'fs';
import * as path from 'path';
import type { ReadonlyDb } from '../../sqlite/readonlyDb';
import { openReadonlyDatabase } from '../../sqlite/readonlyDb';
import { columnExists, tableExists } from '../handlers/phone/dbUtils';
import { ensureBackupCacheDir } from '../session';

export function detectImageMime(buf: Buffer): string {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'image/png';
  }
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'image/heic';
  }
  return 'image/jpeg';
}

function mimeToExt(contentType: string): string {
  if (contentType === 'image/png') return '.png';
  if (contentType === 'image/heic') return '.heic';
  return '.jpg';
}

function blobFromValue(value: unknown): Buffer | null {
  if (Buffer.isBuffer(value) && value.length > 0) return value;
  if (value instanceof Uint8Array && value.length > 0) return Buffer.from(value);
  return null;
}

function readBlobColumn(
  db: ReadonlyDb,
  table: string,
  column: string,
  whereColumn: string,
  contactId: number,
): Buffer | null {
  if (!columnExists(db, table, column)) return null;
  const row = db
    .prepare(`SELECT ${column} AS blob FROM ${table} WHERE ${whereColumn} = ? LIMIT 1`)
    .get(contactId) as { blob?: unknown } | undefined;
  return blobFromValue(row?.blob);
}

function readZabcdAvatar(db: ReadonlyDb, contactId: number, preferThumbnail: boolean): Buffer | null {
  const recordTable = 'ZABCDRECORD';
  const thumbCol = preferThumbnail ? 'ZTHUMBNAILIMAGEDATA' : 'ZIMAGEDATA';
  const fullCol = preferThumbnail ? 'ZIMAGEDATA' : 'ZTHUMBNAILIMAGEDATA';

  const primary = readBlobColumn(db, recordTable, thumbCol, 'Z_PK', contactId);
  if (primary) return primary;

  const secondary = readBlobColumn(db, recordTable, fullCol, 'Z_PK', contactId);
  if (secondary) return secondary;

  if (!tableExists(db, 'ZABCDIMAGE')) return null;

  const imagePrimary = readBlobColumn(db, 'ZABCDIMAGE', thumbCol, 'ZOWNER', contactId);
  if (imagePrimary) return imagePrimary;

  return readBlobColumn(db, 'ZABCDIMAGE', fullCol, 'ZOWNER', contactId);
}

function readAbPersonAvatar(db: ReadonlyDb, contactId: number, preferThumbnail: boolean): Buffer | null {
  const thumbCol = preferThumbnail ? 'ABThumbnailImageData' : 'ABImageData';
  const fullCol = preferThumbnail ? 'ABImageData' : 'ABThumbnailImageData';

  const primary = readBlobColumn(db, 'ABPerson', thumbCol, 'ROWID', contactId);
  if (primary) return primary;

  return readBlobColumn(db, 'ABPerson', fullCol, 'ROWID', contactId);
}

export function iosContactHasAvatar(db: ReadonlyDb, contactId: number): boolean {
  const id = contactId;
  if (tableExists(db, 'ZABCDRECORD')) {
    if (readZabcdAvatar(db, id, true)) return true;
  }
  if (tableExists(db, 'ABPerson')) {
    if (readAbPersonAvatar(db, id, true)) return true;
  }
  return false;
}

export function readIosContactAvatarFromDb(
  db: ReadonlyDb,
  contactId: string,
  preferThumbnail = true,
): Buffer | null {
  const id = Number(contactId);
  if (!Number.isFinite(id)) return null;

  if (tableExists(db, 'ZABCDRECORD')) {
    const blob = readZabcdAvatar(db, id, preferThumbnail);
    if (blob) return blob;
  }
  if (tableExists(db, 'ABPerson')) {
    return readAbPersonAvatar(db, id, preferThumbnail);
  }
  return null;
}

export function readIosContactAvatar(dbPath: string, contactId: string): Buffer | null {
  let db: ReadonlyDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return null;
  }
  try {
    return readIosContactAvatarFromDb(db, contactId, false);
  } finally {
    db.close();
  }
}

export function contactAvatarCachePath(
  locationId: string,
  contactId: string,
  contentType: string,
): string {
  const dir = path.join(ensureBackupCacheDir(locationId), 'contact-avatars');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${contactId}${mimeToExt(contentType)}`);
}

export function writeContactAvatarCache(
  locationId: string,
  contactId: string,
  blob: Buffer,
): { path: string; contentType: string } {
  const contentType = detectImageMime(blob);
  const cachePath = contactAvatarCachePath(locationId, contactId, contentType);
  fs.writeFileSync(cachePath, blob);
  return { path: cachePath, contentType };
}

export function findCachedContactAvatar(
  locationId: string,
  contactId: string,
): { path: string; contentType: string } | null {
  const dir = path.join(ensureBackupCacheDir(locationId), 'contact-avatars');
  for (const ext of ['.jpg', '.jpeg', '.png', '.heic']) {
    const cachePath = path.join(dir, `${contactId}${ext}`);
    if (!fs.existsSync(cachePath)) continue;
    const contentType =
      ext === '.png' ? 'image/png' : ext === '.heic' ? 'image/heic' : 'image/jpeg';
    return { path: cachePath, contentType };
  }
  return null;
}
