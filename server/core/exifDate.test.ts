import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readExifDateTakenMs } from './exifDate';

describe('readExifDateTakenMs', () => {
  it('skips unsupported extensions', async () => {
    const result = await readExifDateTakenMs('D:/media/track.mp3', '.mp3');
    assert.equal(result, undefined);
  });

  it('returns undefined for missing files on supported extensions', async () => {
    const result = await readExifDateTakenMs('D:/does-not-exist/photo.jpg', '.jpg');
    assert.equal(result, undefined);
  });

  it('uses extname when ext argument is omitted', async () => {
    const result = await readExifDateTakenMs('D:/does-not-exist/photo.bmp');
    assert.equal(result, undefined);
  });
});
