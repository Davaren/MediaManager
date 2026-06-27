import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  compactIsoDate,
  eraKeyFromSampling,
  slugify,
  validateSamplingScope,
} from './characterSheetEraKey';

describe('characterSheetEraKey', () => {
  it('derives recent era key', () => {
    assert.equal(eraKeyFromSampling({}), 'recent');
  });

  it('derives year era key', () => {
    assert.equal(eraKeyFromSampling({ year: 2019 }), 'year-2019');
  });

  it('derives range era key with compact dates', () => {
    assert.equal(
      eraKeyFromSampling({ dateFrom: '2010-06-01', dateTo: '2014-12-31' }),
      'range-20100601-20141231',
    );
  });

  it('derives custom slug era key', () => {
    assert.equal(eraKeyFromSampling({ label: 'Wedding' }, { customSlug: 'Wedding' }), 'custom-wedding');
  });

  it('validateSamplingScope rejects year and range together', () => {
    const result = validateSamplingScope({ year: 2019, dateFrom: '2010-01-01', dateTo: '2010-12-31' });
    assert.ok('error' in result);
  });

  it('validateSamplingScope rejects duplicate era without replaceExisting', () => {
    const result = validateSamplingScope({}, ['recent']);
    assert.ok('error' in result);
  });

  it('slugify normalizes labels', () => {
    assert.equal(slugify('College Years!'), 'college-years');
  });

  it('compactIsoDate strips separators', () => {
    assert.equal(compactIsoDate('2019-03-15'), '20190315');
  });
});
