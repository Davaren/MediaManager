import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveScanCaptureTaken, resolveScanDateTakenMs } from './scanDate';

describe('resolveScanCaptureTaken', () => {
  it('prefers embedded video date over filesystem', async () => {
    const result = await resolveScanCaptureTaken(
      'D:/Pictures/2026/03 - March/018.MOV',
      { mtimeMs: Date.UTC(2026, 5, 25) },
      '.mov',
      {
        readEmbedded: false,
        hints: {
          embedded: {
            embeddedCapture: {
              ms: Date.UTC(2026, 2, 18, 14, 0, 0),
              source: 'video_creation_time',
            },
          },
        },
      },
    );
    assert.equal(result.capture.ms, Date.UTC(2026, 2, 18, 14, 0, 0));
    assert.equal(result.capture.source, 'video_creation_time');
    assert.equal(result.capture.confidence, 'high');
  });

  it('uses filesystem_min when embedded is missing', async () => {
    const mtimeMs = Date.UTC(2020, 5, 15);
    const result = await resolveScanCaptureTaken(
      'D:/Pictures/2026/03 - March/018.MOV',
      { mtimeMs, birthtimeMs: Date.UTC(2021, 0, 1) },
      '.mov',
      { readEmbedded: false, hints: { embedded: {} } },
    );
    assert.equal(result.capture.ms, mtimeMs);
    assert.equal(result.capture.source, 'filesystem_min');
    assert.equal(result.capture.confidence, 'low');
  });

  it('returns unknown when no signals exist', async () => {
    const result = await resolveScanCaptureTaken(
      'D:/Pictures/misc/photo.jpg',
      { mtimeMs: 0 },
      '.jpg',
      { readEmbedded: false },
    );
    assert.equal(result.capture.ms, null);
    assert.equal(result.capture.source, 'unknown');
  });
});

describe('resolveScanDateTakenMs (compat)', () => {
  it('maps capture to legacy shape', async () => {
    const result = await resolveScanDateTakenMs(
      'D:/Pictures/a.jpg',
      'D:/Pictures',
      { mtimeMs: Date.UTC(2020, 0, 1) },
      '.jpg',
      {
        readExif: false,
        embedded: {
          embeddedCapture: {
            ms: Date.UTC(2019, 0, 1),
            source: 'exif_datetime_original',
          },
        },
      },
    );
    assert.equal(result.dateMs, Date.UTC(2019, 0, 1));
    assert.equal(result.authoritative, true);
  });
});
