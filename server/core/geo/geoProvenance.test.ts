import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { shouldUpgradeGeoProvenance, resolveEffectiveGeo } from './geoProvenance';
import type { GeoProvenance } from './geoProvenance';

describe('resolveEffectiveGeo', () => {
  it('prefers user override over EXIF', () => {
    const result = resolveEffectiveGeo({
      metadata: { gpsLatitude: 48.8566, gpsLongitude: 2.3522, updatedAt: Date.now() },
      exifGps: { latitude: 40.7128, longitude: -74.006 },
    });
    assert.ok(result);
    assert.ok(Math.abs(result.latitude - 48.8566) < 0.001);
    assert.equal(result.provenance, 'user');
  });

  it('uses EXIF when no user override', () => {
    const result = resolveEffectiveGeo({
      exifGps: { latitude: 40.7128, longitude: -74.006 },
    });
    assert.equal(result?.provenance, 'exif');
  });

  it('returns null when GPS cleared', () => {
    const result = resolveEffectiveGeo({
      metadata: { gpsCleared: true },
      exifGps: { latitude: 40.7128, longitude: -74.006 },
    });
    assert.equal(result, null);
  });

  it('does not downgrade user provenance', () => {
    const result = resolveEffectiveGeo({
      exifGps: { latitude: 40.7128, longitude: -74.006 },
      currentProvenance: 'user' as GeoProvenance,
    });
    assert.equal(result, null);
  });

  it('upgrades from ios to exif', () => {
    assert.equal(shouldUpgradeGeoProvenance('ios_photos_db', 'exif'), true);
  });
});
