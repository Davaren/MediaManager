import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { geoCacheKey, isValidGpsCoordinate, normalizeGps } from './geoUtils';

describe('geoUtils', () => {
  it('deduplicates nearby coordinates in cache keys', () => {
    assert.equal(geoCacheKey(48.85661, 2.352221), geoCacheKey(48.85662, 2.352219));
  });

  it('validates GPS coordinates', () => {
    assert.equal(isValidGpsCoordinate(45, 2), true);
    assert.equal(isValidGpsCoordinate(0, 0), false);
    assert.equal(isValidGpsCoordinate(91, 0), false);
  });

  it('normalizes coordinates to micro-degree precision', () => {
    const { latitude, longitude } = normalizeGps(48.8566123456, 2.3522219876);
    assert.equal(latitude, 48.856612);
    assert.equal(longitude, 2.352222);
  });
});
