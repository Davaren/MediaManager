import { describe, expect, it } from 'vitest';
import {
  DEFAULT_IMAGE_GENERATION_TIMEOUT_SEC,
  DEFAULT_VIDEO_GENERATION_TIMEOUT_SEC,
  resolveGenerationTimeoutMs,
} from './aiProviders';

describe('resolveGenerationTimeoutMs', () => {
  it('uses extended defaults when unset', () => {
    expect(resolveGenerationTimeoutMs(undefined, 'image')).toBe(
      DEFAULT_IMAGE_GENERATION_TIMEOUT_SEC * 1000,
    );
    expect(resolveGenerationTimeoutMs(undefined, 'video')).toBe(
      DEFAULT_VIDEO_GENERATION_TIMEOUT_SEC * 1000,
    );
  });

  it('respects per-connection override', () => {
    expect(resolveGenerationTimeoutMs({ kind: 'comfyui', generationTimeoutSec: 900 }, 'image')).toBe(
      900_000,
    );
  });

  it('clamps out-of-range values', () => {
    expect(resolveGenerationTimeoutMs({ kind: 'xai', generationTimeoutSec: 5 }, 'video')).toBe(
      30_000,
    );
    expect(resolveGenerationTimeoutMs({ kind: 'xai', generationTimeoutSec: 99_999 }, 'video')).toBe(
      7_200_000,
    );
  });
});
