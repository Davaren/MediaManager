import { describe, expect, it } from 'vitest';
import { parseResultLimit, sampleCountFromMessage } from './parseResultLimit';

describe('parseResultLimit', () => {
  it('parses most recent N', () => {
    expect(parseResultLimit('most recent 20 photos')).toEqual({
      resultLimit: 20,
      recencyIntent: true,
      kind: 'photo',
    });
  });

  it('parses show me N photos of person', () => {
    expect(parseResultLimit('show me 5 photos of Sarah')).toEqual({
      resultLimit: 5,
      recencyIntent: false,
      kind: 'photo',
    });
  });

  it('parses latest videos', () => {
    expect(parseResultLimit('latest 10 videos')).toEqual({
      resultLimit: 10,
      recencyIntent: true,
      kind: 'video',
    });
  });
});

describe('sampleCountFromMessage', () => {
  it('returns limit from recency phrase', () => {
    expect(sampleCountFromMessage('most recent 20')).toBe(20);
  });
});
