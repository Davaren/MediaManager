import * as fs from 'fs';
import * as path from 'path';
import type { ManagedLocation, PhoneMessage, PhotoRecord } from '../../../../src/shared/types';
import { copyBackupPhotoToDest } from '../../downloadPhotos';
import { copyBackupPhotoDeduped, type MediaDedupContext } from './mediaDedup';
import { uniqueFilePath } from './sanitize';
import type { AttachmentRef } from './markdown';

export async function copyMessageAttachments(
  msg: PhoneMessage,
  attachmentsDir: string,
  getPhoto: (photoId: string) => PhotoRecord | undefined,
  getLocation: (locationId: string) => ManagedLocation | undefined,
  locationId: string,
  dedup?: MediaDedupContext,
): Promise<AttachmentRef[]> {
  if (!msg.attachments?.length) return [];
  const refs: AttachmentRef[] = [];

  for (const att of msg.attachments) {
    if (att.photoId) {
      const photo = getPhoto(att.photoId);
      if (photo) {
        fs.mkdirSync(attachmentsDir, { recursive: true });
        const fileName = att.fileName ?? photo.name;
        try {
          let relativePath: string | undefined;
          if (dedup) {
            const copied = await copyBackupPhotoDeduped(
              photo,
              attachmentsDir,
              dedup,
              fileName,
            );
            if (copied) {
              relativePath = path.posix.join(
                'attachments',
                path.basename(copied.absolutePath),
              );
            }
          } else {
            const destPath = uniqueFilePath(attachmentsDir, fileName);
            await copyBackupPhotoToDest(photo, getLocation(locationId), destPath);
            relativePath = path.posix.join(
              'attachments',
              path.basename(destPath),
            );
          }
          if (relativePath) {
            refs.push({
              attachmentId: att.attachmentId,
              fileName: att.fileName,
              mimeType: att.mimeType,
              relativePath,
            });
          } else {
            refs.push({
              attachmentId: att.attachmentId,
              fileName: att.fileName,
              mimeType: att.mimeType,
              notIndexed: true,
            });
          }
        } catch {
          refs.push({
            attachmentId: att.attachmentId,
            fileName: att.fileName,
            mimeType: att.mimeType,
            notIndexed: true,
          });
        }
      } else {
        refs.push({
          attachmentId: att.attachmentId,
          fileName: att.fileName,
          mimeType: att.mimeType,
          notIndexed: true,
        });
      }
    } else {
      refs.push({
        attachmentId: att.attachmentId,
        fileName: att.fileName,
        mimeType: att.mimeType,
        notIndexed: true,
      });
    }
  }

  return refs;
}
