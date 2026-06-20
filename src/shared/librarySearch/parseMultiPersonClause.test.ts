import { describe, expect, it } from 'vitest';
import type { PersonWithStats } from '../types';
import { parseMultiPersonClause } from './parseMultiPersonClause';

const PEOPLE: PersonWithStats[] = [
  { id: 'd', name: 'Darren', photoCount: 1, faceCount: 1, createdAt: 0 },
  { id: 'j', name: 'Jaden', photoCount: 1, faceCount: 1, createdAt: 0 },
  { id: 'p', name: 'Paige', photoCount: 1, faceCount: 1, createdAt: 0 },
  { id: 't', name: 'Tammara', photoCount: 1, faceCount: 1, createdAt: 0 },
];

describe('parseMultiPersonClause', () => {
  it('parses comma and Oxford list as AND', () => {
    const r = parseMultiPersonClause('photos of darren, jaden and paige', PEOPLE);
    expect(r.personIds).toEqual(['d', 'j', 'p']);
    expect(r.personMatch).toBe('all');
  });

  it('parses and as all', () => {
    const r = parseMultiPersonClause('photos of Darren and Tammara', PEOPLE);
    expect(r.personIds).toEqual(['d', 't']);
    expect(r.personMatch).toBe('all');
  });

  it('parses bare comma list without photos-of prefix', () => {
    const r = parseMultiPersonClause('darren, paige, and jaden', PEOPLE);
    expect(r.personIds).toEqual(['d', 'p', 'j']);
    expect(r.personMatch).toBe('all');
  });

  it('parses bare comma list without and', () => {
    const r = parseMultiPersonClause('darren, paige, jaden', PEOPLE);
    expect(r.personIds).toEqual(['d', 'p', 'j']);
    expect(r.personMatch).toBe('all');
  });

  it('parses or as any', () => {
    const r = parseMultiPersonClause('photos of Darren or Tammara', PEOPLE);
    expect(r.personIds).toEqual(['d', 't']);
    expect(r.personMatch).toBe('any');
  });

  it('parses bare or list without photos-of prefix', () => {
    const r = parseMultiPersonClause('darren or tammara', PEOPLE);
    expect(r.personIds).toEqual(['d', 't']);
    expect(r.personMatch).toBe('any');
  });

  it('parses bare and list without photos-of prefix', () => {
    const r = parseMultiPersonClause('darren and tammara', PEOPLE);
    expect(r.personIds).toEqual(['d', 't']);
    expect(r.personMatch).toBe('all');
  });
});
