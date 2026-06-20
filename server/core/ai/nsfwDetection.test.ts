import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeNsfwSuggestedTag, clearNsfwFlagOnAnalysis, resetNsfwOnAnalysis, photoHasActiveNsfwFlag, photoHasNsfwState } from './analysisStore';
import { parseNsfwVisionResponse } from './remoteLlmClient';
import {
  NSFW_CLIP_GORE_LABEL,
  NSFW_CLIP_NUDITY_LABEL,
  NSFW_CLIP_SAFE_LABEL,
  scoreNsfwClipLabels,
} from './nsfwDetection';

describe('mergeNsfwSuggestedTag', () => {
  it('appends nsfw when flagged', () => {
    assert.deepEqual(mergeNsfwSuggestedTag(['beach'], true), ['beach', 'nsfw']);
  });

  it('does not duplicate nsfw', () => {
    assert.deepEqual(mergeNsfwSuggestedTag(['nsfw', 'beach'], true), ['nsfw', 'beach']);
  });

  it('leaves tags unchanged when not flagged', () => {
    assert.deepEqual(mergeNsfwSuggestedTag(['beach'], false), ['beach']);
  });

  it('removes nsfw tag when dismissed', () => {
    assert.deepEqual(mergeNsfwSuggestedTag(['beach', 'nsfw'], true, true), ['beach']);
  });
});

describe('clearNsfwFlagOnAnalysis', () => {
  it('clears nsfw fields and marks dismissed', () => {
    const cleared = clearNsfwFlagOnAnalysis({
      photoId: 'p1',
      sceneTags: [],
      suggestedTags: ['beach', 'nsfw'],
      faceIds: [],
      analyzedAt: 1,
      status: 'done',
      isNsfw: true,
      nsfwScore: 0.9,
      nsfwMethod: 'clip',
    });
    assert.equal(cleared.isNsfw, false);
    assert.equal(cleared.nsfwDismissed, true);
    assert.deepEqual(cleared.suggestedTags, ['beach']);
    assert.equal(cleared.nsfwScore, undefined);
    assert.equal(photoHasActiveNsfwFlag(cleared), false);
  });
});

describe('resetNsfwOnAnalysis', () => {
  it('clears nsfw fields without marking dismissed', () => {
    const reset = resetNsfwOnAnalysis({
      photoId: 'p1',
      sceneTags: [],
      suggestedTags: ['beach', 'nsfw'],
      faceIds: [],
      analyzedAt: 1,
      status: 'done',
      isNsfw: true,
      nsfwDismissed: true,
      nsfwScore: 0.9,
      nsfwMethod: 'clip',
    });
    assert.equal(reset.isNsfw, undefined);
    assert.equal(reset.nsfwDismissed, undefined);
    assert.deepEqual(reset.suggestedTags, ['beach']);
    assert.equal(reset.nsfwScore, undefined);
    assert.equal(photoHasActiveNsfwFlag(reset), false);
    assert.equal(photoHasNsfwState(reset), false);
  });
});

describe('scoreNsfwClipLabels', () => {
  it('flags nudity above threshold when it beats safe', () => {
    const result = scoreNsfwClipLabels(
      [
        { label: NSFW_CLIP_SAFE_LABEL, score: 0.2 },
        { label: NSFW_CLIP_NUDITY_LABEL, score: 0.85 },
        { label: NSFW_CLIP_GORE_LABEL, score: 0.1 },
      ],
      0.7,
    );
    assert.equal(result.isNsfw, true);
    assert.equal(result.score, 0.85);
  });

  it('flags gore above threshold when it beats safe', () => {
    const result = scoreNsfwClipLabels(
      [
        { label: NSFW_CLIP_SAFE_LABEL, score: 0.15 },
        { label: NSFW_CLIP_NUDITY_LABEL, score: 0.1 },
        { label: NSFW_CLIP_GORE_LABEL, score: 0.8 },
      ],
      0.7,
    );
    assert.equal(result.isNsfw, true);
    assert.equal(result.score, 0.8);
  });

  it('does not flag when safe score dominates', () => {
    const result = scoreNsfwClipLabels(
      [
        { label: NSFW_CLIP_SAFE_LABEL, score: 0.9 },
        { label: NSFW_CLIP_NUDITY_LABEL, score: 0.75 },
        { label: NSFW_CLIP_GORE_LABEL, score: 0.05 },
      ],
      0.7,
    );
    assert.equal(result.isNsfw, false);
  });
});

describe('parseNsfwVisionResponse', () => {
  it('parses NSFW', () => {
    assert.deepEqual(parseNsfwVisionResponse('NSFW'), { isNsfw: true });
    assert.deepEqual(parseNsfwVisionResponse('The image is NSFW.'), { isNsfw: true });
  });

  it('parses SAFE', () => {
    assert.deepEqual(parseNsfwVisionResponse('SAFE'), { isNsfw: false });
    assert.deepEqual(parseNsfwVisionResponse('safe'), { isNsfw: false });
  });

  it('returns null for unparseable text', () => {
    assert.equal(parseNsfwVisionResponse('maybe'), null);
    assert.equal(parseNsfwVisionResponse(''), null);
  });
});
