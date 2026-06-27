import { describe, expect, it } from 'vitest';
import { resolveCaptureTaken, filesystemMinCaptureMs } from './captureTaken';

describe('resolveCaptureTaken', () => {
  it('prefers user override when flagged', () => {
    const result = resolveCaptureTaken({
      userDateMs: Date.UTC(2021, 0, 1),
      userDateOverride: true,
      photo: { mtimeMs: 1 },
      embedded: { ms: Date.UTC(2019, 0, 1), source: 'exif_datetime_original' },
    });
    expect(result.source).toBe('user');
    expect(result.ms).toBe(Date.UTC(2021, 0, 1));
  });

  it('prefers EXIF over filesystem', () => {
    const result = resolveCaptureTaken({
      photo: { mtimeMs: Date.UTC(2026, 0, 1) },
      embedded: { ms: Date.UTC(2019, 0, 1), source: 'exif_datetime_original' },
    });
    expect(result.source).toBe('exif_datetime_original');
  });

  it('uses filesystem_min when birthtime is newer than mtime', () => {
    const mtimeMs = Date.UTC(2018, 0, 1);
    const result = resolveCaptureTaken({
      photo: { mtimeMs, birthtimeMs: Date.UTC(2026, 0, 1) },
    });
    expect(result.source).toBe('filesystem_min');
    expect(result.ms).toBe(mtimeMs);
  });

  it('uses filesystem_min when birthtime is older than mtime', () => {
    const birthtimeMs = Date.UTC(2018, 0, 1);
    const result = resolveCaptureTaken({
      photo: { mtimeMs: Date.UTC(2020, 0, 1), birthtimeMs },
    });
    expect(result.source).toBe('filesystem_min');
    expect(result.ms).toBe(birthtimeMs);
  });

  it('returns unknown when no valid timestamps', () => {
    const result = resolveCaptureTaken({ photo: { mtimeMs: 0 } });
    expect(result.source).toBe('unknown');
    expect(result.ms).toBeNull();
  });
});

describe('filesystemMinCaptureMs', () => {
  it('returns min of birthtime and mtime', () => {
    expect(
      filesystemMinCaptureMs({
        mtimeMs: Date.UTC(2020, 0, 1),
        birthtimeMs: Date.UTC(2018, 0, 1),
      }),
    ).toBe(Date.UTC(2018, 0, 1));
  });
});
