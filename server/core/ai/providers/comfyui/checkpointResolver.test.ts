import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractCheckpointNamesFromObjectInfo,
  findCheckpointInList,
  pickDefaultCheckpoint,
  resolveCheckpointName,
  resolveModelName,
} from './checkpointResolver.js';

describe('checkpointResolver', () => {
  it('extracts checkpoint names from object_info', () => {
    const names = extractCheckpointNamesFromObjectInfo({
      CheckpointLoaderSimple: {
        input: {
          required: {
            ckpt_name: [['wan2.1_t2v_1.3B.safetensors', 'sd_xl_base_1.0.safetensors']],
          },
        },
      },
    });
    assert.deepEqual(names, ['wan2.1_t2v_1.3B.safetensors', 'sd_xl_base_1.0.safetensors']);
  });

  it('matches configured checkpoint by basename', () => {
    const available = ['checkpoints/wan2.1_t2v_1.3B.safetensors'];
    assert.equal(
      findCheckpointInList('wan2.1_t2v_1.3B.safetensors', available),
      'checkpoints/wan2.1_t2v_1.3B.safetensors',
    );
  });

  it('picks wan i2v checkpoint for image-to-video', () => {
    const available = ['wan2.1_t2v.safetensors', 'wan2.1_i2v_480p.safetensors'];
    assert.equal(
      pickDefaultCheckpoint({
        available,
        kind: 'video',
        imageToVideo: true,
      }),
      'wan2.1_i2v_480p.safetensors',
    );
  });

  it('resolves fallback when bundled default name differs from installed file', () => {
    const available = ['wan2.1_t2v_1.3B.safetensors', 'flux1-dev.safetensors'];
    assert.equal(
      resolveCheckpointName({
        preferred: '',
        fallbackPreferred: 'wan2.1_t2v.safetensors',
        available,
        kind: 'video',
      }),
      'wan2.1_t2v_1.3B.safetensors',
    );
  });

  it('resolves wan clip and vae by pattern', () => {
    assert.equal(
      resolveModelName({
        preferred: '',
        fallbackPreferred: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
        available: ['other.safetensors', 'umt5_xxl_fp16.safetensors'],
        patterns: [/umt5/i],
      }),
      'umt5_xxl_fp16.safetensors',
    );
    assert.equal(
      resolveModelName({
        preferred: '',
        fallbackPreferred: 'wan_2.1_vae.safetensors',
        available: ['ae.safetensors', 'wan_2.1_vae.safetensors'],
        patterns: [/wan.*vae/i],
      }),
      'wan_2.1_vae.safetensors',
    );
  });
});
