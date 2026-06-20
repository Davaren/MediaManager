import { describe, expect, it } from 'vitest';
import type { PersonWithStats } from '../types';
import { parseTagCaptionIntent } from './parseTagCaptionIntent';

const PEOPLE: PersonWithStats[] = [
  { id: 'd', name: 'Darren', photoCount: 10, faceCount: 1, createdAt: 0 },
  { id: 't', name: 'Tammara', photoCount: 25, faceCount: 20, createdAt: 0 },
];

describe('parseTagCaptionIntent', () => {
  it('parses non-person word or word as tag any', () => {
    const r = parseTagCaptionIntent('beach or sunset', PEOPLE);
    expect(r.tags).toEqual(['beach', 'sunset']);
    expect(r.tagMatch).toBe('any');
  });

  it('does not treat known people as tag or list', () => {
    const r = parseTagCaptionIntent('darren or tammara', PEOPLE);
    expect(r.tags).toBeUndefined();
    expect(r.tagMatch).toBeUndefined();
  });

  it('does not treat photos-of person or person as tags', () => {
    const r = parseTagCaptionIntent('photos of darren or tammara', PEOPLE);
    expect(r.tags).toBeUndefined();
  });

  it('still parses explicit tagged or tagged syntax', () => {
    const r = parseTagCaptionIntent('tagged beach or tagged sunset', PEOPLE);
    expect(r.tags).toEqual(['beach', 'sunset']);
    expect(r.tagMatch).toBe('any');
  });
});
