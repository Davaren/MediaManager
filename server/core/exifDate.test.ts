import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { earliestExifDateMsFromRecord } from './exifDate';

describe('earliestExifDateMsFromRecord', () => {
  it('returns DateTimeOriginal when present', () => {
    const original = Date.UTC(2015, 5, 1);
    const created = Date.UTC(2015, 0, 1);
    const modified = Date.UTC(2016, 0, 1);
    assert.equal(
      earliestExifDateMsFromRecord({
        DateTimeOriginal: new Date(original),
        CreateDate: new Date(created),
        ModifyDate: new Date(modified),
      }),
      original,
    );
  });

  it('falls back to CreateDate when DateTimeOriginal missing', () => {
    const created = Date.UTC(2015, 0, 1);
    assert.equal(
      earliestExifDateMsFromRecord({
        DateTimeOriginal: undefined,
        CreateDate: new Date(created),
        ModifyDate: 0,
      }),
      created,
    );
  });
});
