import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolvePathDateTakenMs,
  resolveRefreshScanDateTakenMs,
  resolveScanDateTakenMs,
} from './scanDate';

describe('resolvePathDateTakenMs', () => {
  it('infers date from organizer folder path', () => {
    const root = 'D:/Pictures';
    const ref = Date.UTC(2004, 5, 15, 14, 30, 0);
    const ms = resolvePathDateTakenMs(`${root}/2001/03 - March/15/IMG_0001.jpg`, root, ref);
    assert.ok(ms !== undefined);
    const d = new Date(ms!);
    assert.equal(d.getFullYear(), 2001);
    assert.equal(d.getMonth(), 2);
    assert.equal(d.getDate(), 15);
  });
});

describe('resolveRefreshScanDateTakenMs', () => {
  it('returns path date when folder encodes capture time', () => {
    const result = resolveRefreshScanDateTakenMs(
      'D:/Pictures/2001/photo.jpg',
      'D:/Pictures',
      { mtimeMs: 987832298000, birthtimeMs: 1529532300572 },
      { dateTakenMs: 1529532300572 },
    );
    assert.ok(result);
    assert.equal(result!.authoritative, true);
    assert.equal(new Date(result!.dateMs).getFullYear(), 2001);
  });

  it('corrects stored metadata when it matches copy birthtime', () => {
    const result = resolveRefreshScanDateTakenMs(
      'D:/Pictures/misc/photo.jpg',
      'D:/Pictures',
      { mtimeMs: 987832298000, birthtimeMs: 1529532300572 },
      { dateTakenMs: 1529532300572 },
    );
    assert.ok(result);
    assert.equal(result!.dateMs, 987832298000);
    assert.equal(result!.authoritative, true);
  });

  it('returns null when no refresh is needed', () => {
    const result = resolveRefreshScanDateTakenMs(
      'D:/Pictures/misc/photo.jpg',
      'D:/Pictures',
      { mtimeMs: 987832298000 },
      { dateTakenMs: 987832298000 },
    );
    assert.equal(result, null);
  });
});

describe('resolveScanDateTakenMs', () => {
  it('falls back to path inference when EXIF is disabled', async () => {
    const result = await resolveScanDateTakenMs(
      'D:/Pictures/2002/summer.jpg',
      'D:/Pictures',
      { mtimeMs: 987832298000 },
      '.jpg',
      { readExif: false },
    );
    assert.equal(new Date(result.dateMs).getFullYear(), 2002);
    assert.equal(result.authoritative, true);
    assert.deepEqual(result.embedded, {});
  });

  it('uses default timestamps when path has no date cues', async () => {
    const timestamps = { mtimeMs: 987832298000, birthtimeMs: 1529532300572 };
    const result = await resolveScanDateTakenMs(
      'D:/Pictures/misc/photo.jpg',
      'D:/Pictures',
      timestamps,
      '.jpg',
      { readExif: false },
    );
    assert.equal(result.dateMs, 987832298000);
    assert.equal(result.authoritative, false);
    assert.deepEqual(result.embedded, {});
  });
});
