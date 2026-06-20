import { describe, expect, it } from 'vitest';
import { shouldReportItemProgress } from './progressReporting';

describe('shouldReportItemProgress', () => {
  it('reports first, last, and every interval item', () => {
    expect(shouldReportItemProgress(1, 100, 25)).toBe(true);
    expect(shouldReportItemProgress(2, 100, 25)).toBe(false);
    expect(shouldReportItemProgress(25, 100, 25)).toBe(true);
    expect(shouldReportItemProgress(50, 100, 25)).toBe(true);
    expect(shouldReportItemProgress(100, 100, 25)).toBe(true);
  });

  it('always reports when total is small', () => {
    expect(shouldReportItemProgress(1, 3, 25)).toBe(true);
    expect(shouldReportItemProgress(2, 3, 25)).toBe(false);
    expect(shouldReportItemProgress(3, 3, 25)).toBe(true);
  });
});
