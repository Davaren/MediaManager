import * as fs from 'fs';
import * as path from 'path';
import type { ManagedLocation, PhoneMessage, PhoneMessageAttachment } from '../../../../src/shared/types';
import { photoTimestampsFromStat } from '../../../../src/shared/photoDate';
import type { PhotoIndex } from '../../store';
import { getMetadataStore } from '../../metadata';
import { mediaKind } from '../../scanner';
import { getBackupSession } from '../session';
import type { IosKeybagSession } from '../types';
import { normalizeAttachmentPath } from '../ios/smsDb';
import { backupPhotoId } from '../handlers/shared/backupPhotoId';
import {
  createManifestDbAdapter,
  createManifestMbdbAdapter,
  createManifestMdinfoAdapter,
  createManifestMdbackupAdapter,
} from '../handlers/ios/manifestAdapter';
import type { ManifestAdapter, ManifestFileRef } from '../handlers/types';
import { findMbdbAttachmentFile } from '../ios/mbdb';
import { findMdbackupAttachmentFile, readMdbackupData } from '../ios/mdbackup';

const MEDIA_DOMAINS = ['HomeDomain', 'MediaDomain'] as const;

const ATTACHMENT_GUID_RE =
  /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/i;

function mbdbRecordToFileRef(rec: {
  fileID: string;
  relativePath: string;
  protectionClass?: number;
  wrappedKey?: Buffer;
}): ManifestFileRef {
  return {
    fileID: rec.fileID,
    relativePath: rec.relativePath.replace(/\\/g, '/'),
    fileBlob: null,
    protectionClass: rec.protectionClass,
    wrappedKeyB64: rec.wrappedKey?.toString('base64'),
  };
}

function resolveIosAttachmentFileRef(
  adapter: ManifestAdapter,
  session: IosKeybagSession,
  relativePath: string,
  storagePath: string,
): ManifestFileRef | null {
  for (const domain of MEDIA_DOMAINS) {
    const exact = adapter.findFile(relativePath, domain);
    if (exact) return exact;
  }

  const basename = path.basename(relativePath);
  if (basename) {
    for (const domain of MEDIA_DOMAINS) {
      const like = adapter.findFileLike(`%${basename}`, domain);
      if (like?.relativePath.includes('Library/SMS/Attachments/')) return like;
    }
  }

  const guidMatch = relativePath.match(ATTACHMENT_GUID_RE);
  if (guidMatch) {
    for (const domain of MEDIA_DOMAINS) {
      const like = adapter.findFileLike(`%${guidMatch[0]}%`, domain);
      if (like?.relativePath.includes('Library/SMS/Attachments/')) return like;
    }
  }

  if (session.handlerId === 'ios-manifest-mbdb' && session.manifestMbdbPath) {
    const rec = findMbdbAttachmentFile(session.manifestMbdbPath, storagePath);
    if (rec) return mbdbRecordToFileRef(rec);
  }

  if (session.handlerId === 'ios-manifest-mdbackup') {
    const backupRoot = session.manifestMdbackupRoot ?? session.backupRoot;
    const rec = findMdbackupAttachmentFile(backupRoot, storagePath);
    if (rec) {
      return {
        fileID: rec.fileID,
        relativePath: rec.relativePath.replace(/\\/g, '/'),
        fileBlob: null,
      };
    }
  }

  return null;
}

export class IosAttachmentPhotoResolver {
  private adapter: ManifestAdapter | null = null;

  constructor(
    private readonly location: ManagedLocation,
    private readonly index: PhotoIndex,
  ) {}

  resolve(msg: PhoneMessage, att: PhoneMessageAttachment): string | undefined {
    const storagePath = att.storagePath ?? att.fileName;
    if (!storagePath) return undefined;

    const session = getBackupSession(this.location.id) as IosKeybagSession | undefined;
    if (!session || session.type !== 'ios') return undefined;

    const adapter = this.getAdapter(session);
    if (!adapter) return undefined;

    const relativePath = normalizeAttachmentPath(storagePath);
    const fileRef = resolveIosAttachmentFileRef(adapter, session, relativePath, storagePath);
    if (!fileRef) return undefined;

    const blobPath = adapter.resolveBlobPath(fileRef.fileID);
    if (!blobPath || !fs.existsSync(blobPath)) return undefined;

    const resolvedRelativePath = fileRef.relativePath.replace(/\\/g, '/');
    const id = backupPhotoId(session.handlerId, this.location.id, fileRef.fileID);
    const ext = path.extname(resolvedRelativePath).toLowerCase() || path.extname(att.fileName ?? '').toLowerCase();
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

      let fileSize = stat.size;
      if (session.manifestFormat === 'mdbackup' || blobPath.toLowerCase().endsWith('.mdbackup')) {
        const dataLen = readMdbackupData(session.backupRoot, fileRef.fileID)?.length;
        if (dataLen != null && dataLen > 0) fileSize = dataLen;
      }

      const timestamps = photoTimestampsFromStat(stat);
      const mtimeMs = msg.dateMs || stat.mtimeMs;

      this.index.upsert({
        id,
        path: blobPath,
        locationId: this.location.id,
        name: att.fileName ?? path.basename(resolvedRelativePath),
        ext,
        kind: mediaKind(ext),
        size: fileSize,
        mtimeMs,
        birthtimeMs: timestamps.birthtimeMs,
        backupRef: {
          fileID: fileRef.fileID,
          relativePath: resolvedRelativePath,
          domain: 'HomeDomain',
          source: 'messages',
          fileBlob: fileRef.fileBlob,
          ...(fileRef.protectionClass !== undefined && fileRef.wrappedKeyB64
            ? { protectionClass: fileRef.protectionClass, wrappedKeyB64: fileRef.wrappedKeyB64 }
            : {}),
          messageContext: {
            chatId: msg.chatId,
            messageId: msg.id,
            attachmentId: att.attachmentId,
            handle: msg.handle,
            dateMs: msg.dateMs,
            isFromMe: msg.isFromMe,
          },
        },
      });
      getMetadataStore().ensureDefaultDateTaken(id, timestamps);
    }

    return id;
  }

  close(): void {
    this.adapter?.close();
    this.adapter = null;
  }

  private getAdapter(session: IosKeybagSession): ManifestAdapter | null {
    if (this.adapter) return this.adapter;
    try {
      this.adapter =
        session.handlerId === 'ios-manifest-mbdb'
          ? createManifestMbdbAdapter(session)
          : session.handlerId === 'ios-manifest-mdinfo'
            ? createManifestMdinfoAdapter(session)
            : session.handlerId === 'ios-manifest-mdbackup'
              ? createManifestMdbackupAdapter(session)
              : createManifestDbAdapter(session);
      return this.adapter;
    } catch {
      return null;
    }
  }
}
