import { captureDateFromExifRecord } from './imageEmbedded';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

describe('captureDateFromExifRecord', () => {
  it('prefers DateTimeOriginal over CreateDate', () => {
    const dto = new Date('2019-06-15T12:00:00Z');
    const create = new Date('2020-01-01T00:00:00Z');
    const result = captureDateFromExifRecord({
      DateTimeOriginal: dto,
      CreateDate: create,
      ModifyDate: new Date('2025-01-01T00:00:00Z'),
    });
    assert.equal(result?.source, 'exif_datetime_original');
    assert.equal(result?.ms, dto.getTime());
  });

  it('uses CreateDate when DateTimeOriginal missing', () => {
    const create = new Date('2020-01-01T00:00:00Z');
    const result = captureDateFromExifRecord({
      CreateDate: create,
      ModifyDate: new Date('2025-01-01T00:00:00Z'),
    });
    assert.equal(result?.source, 'exif_create_date');
    assert.equal(result?.ms, create.getTime());
  });

  it('ignores ModifyDate alone', () => {
    const result = captureDateFromExifRecord({
      ModifyDate: new Date('2025-01-01T00:00:00Z'),
    });
    assert.equal(result, undefined);
  });
});
