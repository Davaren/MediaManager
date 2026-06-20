import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeVideoSampleSeekSeconds,
  mergeDetectedFacesAcrossFrames,
  type DetectedFaceWithSource,
} from './videoFrameDecode';
import { isFaceAnalyzableMedia, analysisStepsForMedia } from './analysisMedia';
import { DEFAULT_AI_SETTINGS, DEFAULT_ANALYSIS_STEPS } from '../../../src/shared/types';

describe('computeVideoSampleSeekSeconds', () => {
  it('returns a single seek for unknown duration', () => {
    assert.deepEqual(computeVideoSampleSeekSeconds(0), ['0']);
  });

  it('spaces seeks across a long clip', () => {
    const seeks = computeVideoSampleSeekSeconds(120_000, 8);
    assert.equal(seeks.length, 5);
    assert.equal(seeks[0], '0');
    assert.ok(Number(seeks[seeks.length - 1]) > 0);
  });
});

describe('mergeDetectedFacesAcrossFrames', () => {
  it('keeps distinct faces when embeddings differ', () => {
    const a: DetectedFaceWithSource = {
      box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
      embedding: [1, 0, 0],
      confidence: 0.9,
      embeddingVersion: 2,
    };
    const b: DetectedFaceWithSource = {
      box: { x: 0.6, y: 0.1, w: 0.2, h: 0.2 },
      embedding: [0, 1, 0],
      confidence: 0.8,
      embeddingVersion: 2,
    };
    const merged = mergeDetectedFacesAcrossFrames([a, b], 0.62, true);
    assert.equal(merged.length, 2);
  });

  it('dedupes similar embeddings and keeps higher confidence', () => {
    const weak: DetectedFaceWithSource = {
      box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
      embedding: [1, 0, 0],
      confidence: 0.7,
      embeddingVersion: 2,
    };
    const strong: DetectedFaceWithSource = {
      box: { x: 0.12, y: 0.11, w: 0.2, h: 0.2 },
      embedding: [0.99, 0.01, 0],
      confidence: 0.95,
      embeddingVersion: 2,
    };
    const merged = mergeDetectedFacesAcrossFrames([weak, strong], 0.62, true);
    assert.equal(merged.length, 1);
    assert.equal(merged[0]?.confidence, 0.95);
  });
});

describe('analysisMedia', () => {
  it('includes videos when video face mode is enabled', () => {
    assert.equal(
      isFaceAnalyzableMedia({ kind: 'video' }, { videoFaceMode: 'poster' }),
      true,
    );
    assert.equal(
      isFaceAnalyzableMedia({ kind: 'video' }, { videoFaceMode: 'off' }),
      false,
    );
    assert.equal(isFaceAnalyzableMedia({ kind: 'audio' }, DEFAULT_AI_SETTINGS), false);
  });

  it('limits video analysis to face steps', () => {
    const steps = analysisStepsForMedia({ kind: 'video' }, DEFAULT_ANALYSIS_STEPS);
    assert.equal(steps.faceDetection, true);
    assert.equal(steps.faceEmbeddings, true);
    assert.equal(steps.sceneTags, false);
    assert.equal(steps.captions, false);
  });
});
