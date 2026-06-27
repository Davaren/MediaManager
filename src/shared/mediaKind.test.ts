import { describe, expect, it } from 'vitest';
import {
  isBrowserPlayableVideo,
  needsVideoTranscodeForPlayback,
} from './mediaKind';

describe('browser video playback helpers', () => {
  it('treats mp4, m4v, and webm as browser-playable', () => {
    expect(isBrowserPlayableVideo('.mp4')).toBe(true);
    expect(isBrowserPlayableVideo('.m4v')).toBe(true);
    expect(isBrowserPlayableVideo('.webm')).toBe(true);
  });

  it('treats mov and other containers as needing transcode', () => {
    expect(isBrowserPlayableVideo('.mov')).toBe(false);
    expect(needsVideoTranscodeForPlayback('.mov')).toBe(true);
    expect(needsVideoTranscodeForPlayback('.mkv')).toBe(true);
    expect(needsVideoTranscodeForPlayback('.avi')).toBe(true);
    expect(needsVideoTranscodeForPlayback('.3gp')).toBe(true);
  });

  it('does not transcode already-playable video extensions', () => {
    expect(needsVideoTranscodeForPlayback('.mp4')).toBe(false);
    expect(needsVideoTranscodeForPlayback('.webm')).toBe(false);
  });
});
