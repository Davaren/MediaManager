import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileContainsContentId, parseMotionBoundsFromExifData } from './livePhotoMetadata';

describe('parseMotionBoundsFromExifData', () => {
  it('parses MicroVideo offset from end of file', () => {
    const fileSize = 1_000_000;
    const offsetFromEof = 250_000;
    const bounds = parseMotionBoundsFromExifData(
      {
        GCamera: { MicroVideo: 1, MicroVideoOffset: offsetFromEof },
      },
      fileSize,
    );
    assert.deepEqual(bounds, {
      variant: 'micro-video',
      offset: fileSize - offsetFromEof,
      length: offsetFromEof,
    });
  });

  it('parses Motion Photo v2 container video item', () => {
    const bounds = parseMotionBoundsFromExifData(
      {
        Camera: { MotionPhoto: 1 },
        Container: {
          Directory: [
            { Mime: 'image/jpeg', Length: 500_000, Padding: 0 },
            { Mime: 'video/mp4', Length: 120_000, Padding: 8 },
          ],
        },
      },
      620_008,
    );
    assert.deepEqual(bounds, {
      variant: 'container',
      offset: 500_000,
      length: 120_000,
    });
  });

  it('returns undefined when motion markers are absent', () => {
    assert.equal(parseMotionBoundsFromExifData({ Make: 'Google' }, 1000), undefined);
  });
});

describe('fileContainsContentId', () => {
  it('finds an ASCII content identifier embedded in a still file', async () => {
    const contentId = '194367DB-ACEC-4E34-9210-2CD1F2871E87';
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-content-id-'));
    const filePath = path.join(tmpDir, 'still.heic');
    fs.writeFileSync(filePath, Buffer.concat([
      Buffer.from('ftypheic'),
      Buffer.from(contentId, 'ascii'),
    ]));

    assert.equal(await fileContainsContentId(filePath, contentId), true);
    assert.equal(await fileContainsContentId(filePath, '00000000-0000-0000-0000-000000000000'), false);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
