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
} from '../handlers/ios/manifestAdapter';
import type { ManifestAdapter } from '../handlers/types';

const MEDIA_DOMAINS = ['HomeDomain', 'MediaDomain'] as const;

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
    let fileRef: ReturnType<ManifestAdapter['findFile']> = null;
    for (const domain of MEDIA_DOMAINS) {
      fileRef = adapter.findFile(relativePath, domain);
      if (fileRef) break;
    }
    if (!fileRef) return undefined;

    const blobPath = adapter.resolveBlobPath(fileRef.fileID);
    if (!blobPath || !fs.existsSync(blobPath)) return undefined;

    const id = backupPhotoId(session.handlerId, this.location.id, fileRef.fileID);
    const ext = path.extname(relativePath).toLowerCase() || path.extname(att.fileName ?? '').toLowerCase();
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
      const mtimeMs = msg.dateMs || stat.mtimeMs;
      getMetadataStore().ensureDefaultDateTaken(id, { mtimeMs });

      this.index.upsert({
        id,
        path: blobPath,
        locationId: this.location.id,
        name: att.fileName ?? path.basename(relativePath),
        ext,
        kind: mediaKind(ext),
        size: stat.size,
        mtimeMs,
        birthtimeMs: timestamps.birthtimeMs,
        backupRef: {
          fileID: fileRef.fileID,
          relativePath,
          domain: 'HomeDomain',
          source: 'messages',
          fileBlob: fileRef.fileBlob,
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
            : createManifestDbAdapter(session);
      return this.adapter;
    } catch {
      return null;
    }
  }
}
