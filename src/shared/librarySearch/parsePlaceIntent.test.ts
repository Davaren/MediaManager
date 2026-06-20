import { describe, it } from 'vitest';
import { expect } from 'vitest';
import { parsePlaceIntent } from './parsePlaceIntent';

describe('parsePlaceIntent', () => {
  it('parses in Paris', () => {
    const r = parsePlaceIntent('photos in Paris');
    expect(r.placeSearch).toBe('Paris');
    expect(r.strippedText).toBe('photos');
  });

  it('parses from Italy', () => {
    const r = parsePlaceIntent('from Italy');
    expect(r.placeSearch).toBe('Italy');
  });

  it('detects with location', () => {
    const r = parsePlaceIntent('beach with location');
    expect(r.hasGeo).toBe(true);
  });

  it('detects no location', () => {
    const r = parsePlaceIntent('portraits no location');
    expect(r.hasGeo).toBe(false);
  });
});
