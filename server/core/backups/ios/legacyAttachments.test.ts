import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readLegacyMessageAttachments } from './legacyAttachments';

describe('readLegacyMessageAttachments', () => {
  it('preserves full storagePath from madrid_attachment filename', () => {
    const fullPath =
      'Library/SMS/Attachments/3c/06/A1B2C3D4-E5F6-7890-ABCD-EF1234567890/IMG_0001.jpeg';
    const db = {
      prepare(_sql: string) {
        return {
          all(_messageId: number) {
            return [];
          },
          get(guid: string) {
            if (guid === 'A1B2C3D4-E5F6-7890-ABCD-EF1234567890') {
              return {
                attachment_id: 7,
                filename: fullPath,
                mime_type: 'image/jpeg',
              };
            }
            return undefined;
          },
        };
      },
    };

    const attachments = readLegacyMessageAttachments(
      db as never,
      42,
      Buffer.from('A1B2C3D4-E5F6-7890-ABCD-EF1234567890'),
    );

    assert.equal(attachments.length, 1);
    assert.equal(attachments[0]?.storagePath, fullPath);
    assert.equal(attachments[0]?.fileName, 'IMG_0001.jpeg');
  });
});
