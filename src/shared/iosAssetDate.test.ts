import { describe, expect, it } from 'vitest';
import { iosAssetDateToMs } from './photoDate';

describe('iosAssetDateToMs', () => {
  it('converts Core Data seconds since 2001', () => {
    const ms = iosAssetDateToMs(0);
    expect(ms).toBe(Date.UTC(2001, 0, 1));
  });

  it('converts mid-2001 Core Data timestamps', () => {
    const secondsSince2001 = Math.floor((Date.UTC(2001, 5, 15) - Date.UTC(2001, 0, 1)) / 1000);
    expect(iosAssetDateToMs(secondsSince2001)).toBe(Date.UTC(2001, 5, 15));
  });
});
