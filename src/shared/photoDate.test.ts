import { describe, expect, it } from 'vitest';
import {
  defaultDateTakenMs,
  inferDateTakenFromPath,
  minPositiveMs,
  shouldCorrectStoredDateTaken,
} from './photoDate';

describe('inferDateTakenFromPath', () => {
  const root = 'D:/Pictures';
  const ref = Date.UTC(2004, 5, 15, 14, 30, 0);

  it('reads year from a top-level folder', () => {
    const ms = inferDateTakenFromPath(`${root}/2001/vacation.jpg`, root, ref);
    expect(ms).not.toBeUndefined();
    expect(new Date(ms!).getFullYear()).toBe(2001);
    expect(new Date(ms!).getMonth()).toBe(5);
    expect(new Date(ms!).getDate()).toBe(15);
  });

  it('reads year-month-day organizer folders', () => {
    const ms = inferDateTakenFromPath(
      `${root}/2001/03 - March/15/IMG_0001.jpg`,
      root,
      ref,
    );
    expect(ms).not.toBeUndefined();
    const d = new Date(ms!);
    expect(d.getFullYear()).toBe(2001);
    expect(d.getMonth()).toBe(2);
    expect(d.getDate()).toBe(15);
  });

  it('supports Windows path separators', () => {
    const ms = inferDateTakenFromPath(String.raw`D:\Pictures\2001\photo.jpg`, root, ref);
    expect(new Date(ms!).getFullYear()).toBe(2001);
  });

  it('reads Jaden1.bmp path as April 2001', () => {
    const mtimeMs = 987832298000;
    const ms = inferDateTakenFromPath(
      String.raw`D:\Pictures\2001\04 - April\Jaden1.bmp`,
      'D:/Pictures',
      mtimeMs,
    );
    const d = new Date(ms!);
    expect(d.getFullYear()).toBe(2001);
    expect(d.getMonth()).toBe(3);
    expect(d.getDate()).toBe(21);
  });

  it('infers year-month from organizer path without day folder', () => {
    const mtimeMs = Date.UTC(2026, 2, 18, 14, 30, 0);
    const ms = inferDateTakenFromPath(
      String.raw`E:\Pictures\2026\03 - March\018.MOV`,
      'E:/Pictures',
      mtimeMs,
    );
    const d = new Date(ms!);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(2);
    expect(d.getDate()).toBe(18);
  });

  it('ignores paths outside the location root', () => {
    expect(inferDateTakenFromPath('D:/Other/2001/photo.jpg', root, ref)).toBeUndefined();
  });

  it('ignores implausible year folders', () => {
    expect(inferDateTakenFromPath(`${root}/99999/photo.jpg`, root, ref)).toBeUndefined();
  });
});

describe('defaultDateTakenMs', () => {
  it('prefers older timestamp when birthtime is a copy date', () => {
    const ms = defaultDateTakenMs({
      mtimeMs: 987832298000,
      birthtimeMs: 1529532300572,
    });
    expect(ms).toBe(987832298000);
  });
});

describe('minPositiveMs', () => {
  it('returns the earliest valid timestamp', () => {
    expect(minPositiveMs(undefined, 500, 200, 0, -1)).toBe(200);
  });

  it('returns undefined when no valid timestamps exist', () => {
    expect(minPositiveMs(undefined, null, 0)).toBeUndefined();
  });
});

describe('shouldCorrectStoredDateTaken', () => {
  it('flags metadata newer than preserved mtime', () => {
    expect(
      shouldCorrectStoredDateTaken(1529532300572, {
        mtimeMs: 987832298000,
        birthtimeMs: 1529532300572,
      }),
    ).toBe(true);
  });
});
