import * as fs from 'fs';
import * as path from 'path';
import type { ManagedLocation, PhoneMessage, PhoneMessageAttachment } from '../../../../src/shared/types';
import { photoTimestampsFromStat } from '../../../../src/shared/photoDate';
import type { PhotoIndex } from '../../store';
import { getMetadataStore } from '../../metadata';
import { mediaKind } from '../../scanner';
import { getBackupSession } from '../session';
import type { AndroidAbSession } from '../types';
import { backupPhotoId } from '../handlers/shared/backupPhotoId';
import { findAndroidPhoneDb } from '../android/findPhoneDb';
import { androidPhoneDbDir } from '../android/scanAndroidBackup';
import { loadAndroidMmsAttachmentMeta, lookupAndroidMmsMeta } from '../android/smsDb';

function findAttachmentBlob(extractDir: string, rel: string): string | undefined {
  const candidates = [
    path.join(extractDir, rel),
    path.join(androidPhoneDbDir(extractDir), rel),
    path.join(extractDir, path.basename(rel)),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  const base = path.basename(rel).toLowerCase();
  let found: string | undefined;
  const walk = (dir: string): void => {
    if (found) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found) return;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.toLowerCase() === base) found = full;
    }
  };
  walk(extractDir);
  return found;
}

export class AndroidAttachmentPhotoResolver {
  private mmsMeta: ReturnType<typeof loadAndroidMmsAttachmentMeta> | null = null;

  constructor(
    private readonly location: ManagedLocation,
    private readonly index: PhotoIndex,
  ) {}

  private getMmsMeta(): ReturnType<typeof loadAndroidMmsAttachmentMeta> {
    if (this.mmsMeta) return this.mmsMeta;
    const session = getBackupSession(this.location.id) as AndroidAbSession | undefined;
    if (!session || session.type !== 'android') {
      this.mmsMeta = new Map();
      return this.mmsMeta;
    }
    const smsDb = findAndroidPhoneDb(session.extractDir, 'sms', session.abVersion);
    this.mmsMeta = smsDb ? loadAndroidMmsAttachmentMeta(smsDb) : new Map();
    return this.mmsMeta;
  }

  resolve(msg: PhoneMessage, att: PhoneMessageAttachment): string | undefined {
    const storagePath = att.storagePath ?? att.fileName;
    if (!storagePath) return undefined;

    const session = getBackupSession(this.location.id) as AndroidAbSession | undefined;
    if (!session || session.type !== 'android') return undefined;

    const rel = storagePath.replace(/\\/g, '/');
    const meta = lookupAndroidMmsMeta(this.getMmsMeta(), rel);
    const handlerId = session.handlerId ?? 'android-ab';
    const id = backupPhotoId(handlerId, this.location.id, rel);
    const blobPath = findAttachmentBlob(session.extractDir, rel);
    if (!blobPath) return undefined;

    const ext = path.extname(blobPath).toLowerCase() || path.extname(att.fileName ?? '').toLowerCase();
    const existing = this.index.get(id);
    if (
      !existing ||
      !existing.backupRef?.messageContext ||
      existing.backupRef.messageContext.messageId !== msg.id
    ) {
      let stat: fs.Stats;
      try {
        stat = fs.statSync(blobPath);
      } catch {
        return undefined;
      }
      const timestamps = photoTimestampsFromStat(stat);
      const mtimeMs = msg.dateMs || meta?.dateMs || stat.mtimeMs;
      getMetadataStore().ensureDefaultDateTaken(id, { mtimeMs });
      this.index.upsert({
        id,
        path: blobPath,
        locationId: this.location.id,
        name: att.fileName ?? path.basename(blobPath),
        ext,
        kind: mediaKind(ext),
        size: stat.size,
        mtimeMs,
        birthtimeMs: timestamps.birthtimeMs,
        backupRef: {
          fileID: rel,
          relativePath: rel,
          domain: 'android',
          source: 'messages',
          messageContext: {
            chatId: msg.chatId,
            messageId: msg.id,
            handle: msg.handle ?? meta?.handle,
            isFromMe: msg.isFromMe,
          },
        },
      });
    }
    return id;
  }

  close(): void {
    this.mmsMeta = null;
  }
}
