import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseVideoContainerDateMs, supportsVideoContainerDate } from './videoContainerDate';

describe('supportsVideoContainerDate', () => {
  it('includes common video extensions', () => {
    assert.equal(supportsVideoContainerDate('.mov'), true);
    assert.equal(supportsVideoContainerDate('.MP4'), true);
    assert.equal(supportsVideoContainerDate('.m4v'), true);
    assert.equal(supportsVideoContainerDate('.jpg'), false);
  });
});

describe('parseVideoContainerDateMs', () => {
  it('parses creation_time from ffmpeg stderr', () => {
    const stderr = `
      Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'clip.mov':
        Metadata:
          creation_time   : 2026-03-18T14:22:33.000000Z
    `;
    const ms = parseVideoContainerDateMs(stderr);
    assert.ok(ms !== undefined);
    assert.equal(new Date(ms!).toISOString(), '2026-03-18T14:22:33.000Z');
  });

  it('parses QuickTime creationdate tag', () => {
    const stderr = `
      Metadata:
        com.apple.quicktime.creationdate: 2026-03-18T09:15:00-04:00
    `;
    const ms = parseVideoContainerDateMs(stderr);
    assert.ok(ms !== undefined);
    const d = new Date(ms!);
    assert.equal(d.getUTCFullYear(), 2026);
    assert.equal(d.getUTCMonth(), 2);
    assert.equal(d.getUTCDate(), 18);
  });

  it('returns undefined when no date tags are present', () => {
    assert.equal(parseVideoContainerDateMs('Input #0, mov, from clip.mov'), undefined);
  });
});
