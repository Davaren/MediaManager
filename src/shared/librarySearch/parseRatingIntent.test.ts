import { describe, expect, it } from 'vitest';
import { parseRatingIntent } from './parseRatingIntent';

describe('parseRatingIntent', () => {
  it('parses rank 4+', () => {
    const r = parseRatingIntent('photos rank 4+');
    expect(r.minRating).toBe(4);
    expect(r.maxRating).toBeUndefined();
  });

  it('parses exact 5', () => {
    const r = parseRatingIntent('rated 5 only');
    expect(r.minRating).toBe(5);
    expect(r.maxRating).toBe(5);
  });

  it('parses range 4-5', () => {
    const r = parseRatingIntent('rank 4-5');
    expect(r.minRating).toBe(4);
    expect(r.maxRating).toBe(5);
  });
});
