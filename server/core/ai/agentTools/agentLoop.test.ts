import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatAgentToolTrace,
  isImageGenerationIntent,
  isVideoGenerationIntent,
  normalizeGenerationToolArgs,
  resolveReferencePhotoId,
  shouldStopAfterBrowseTool,
  shouldChainImageToVideo,
  shouldEndLoopAfterTool,
  buildGenerationChainToolPayload,
  shouldUseLastGeneratedImage,
  isAnimateLastGeneratedImageIntent,
  extractVideoMotionPrompt,
  shouldInjectGeneratedImageReference,
} from './agentLoop';

describe('agentLoop', () => {
  it('detects image generation intent', () => {
    assert.equal(isImageGenerationIntent('reimagine this photo as a watercolor'), true);
    assert.equal(isImageGenerationIntent('create a picture of a woman on the beach'), true);
    assert.equal(isImageGenerationIntent('photos of Darren'), false);
  });

  it('fills missing prompt from user message for generation tools', () => {
    const args = normalizeGenerationToolArgs(
      {},
      'create a picture of a woman on the beach',
    );
    assert.equal(args.prompt, 'create a picture of a woman on the beach');
  });

  it('detects video generation intent', () => {
    assert.equal(isVideoGenerationIntent('animate this photo with gentle motion'), true);
    assert.equal(isVideoGenerationIntent('photos of Darren'), false);
  });

  it('formats queryLibrary trace with sample photo ids', () => {
    const trace = formatAgentToolTrace(
      { tool: 'queryLibrary', args: {} },
      { reply: 'Found 2 photos.' },
      { samplePhotos: [{ id: 'p1', name: 'beach.jpg' }] },
    );
    assert.match(trace, /beach\.jpg \(id: p1\)/);
  });

  it('stops browse tools for plain photo search', () => {
    assert.equal(
      shouldStopAfterBrowseTool(
        'queryLibrary',
        { reply: 'Found 3 photos.', resultCount: 3, toolUsed: 'queryLibrary' },
        'photos of Darren',
      ),
      true,
    );
  });

  it('resolves reference photo from session samples', () => {
    const id = resolveReferencePhotoId(
      { referencePick: 'first' },
      { lastSamplePhotos: [{ id: 'photo-1', name: 'a.jpg' }] },
    );
    assert.equal(id, 'photo-1');
  });

  it('detects image-then-video chain intent', () => {
    const message =
      'create a photo of tammara running on the beach and turn it into a video where she runs and does a cartwheel';
    assert.equal(shouldChainImageToVideo(message), true);
    assert.equal(
      shouldEndLoopAfterTool('generateMedia', message, {
        reply: 'Generating…',
        pendingGeneration: { jobId: 'j1', kind: 'image' },
      }),
      true,
    );
    assert.equal(shouldEndLoopAfterTool('generateMedia', message, { reply: 'failed' }), false);
  });

  it('builds chain payload after generateMedia image', () => {
    const message =
      'create a picture of Darren at the beach and turn it into a video of him surfing';
    const pendingPayload = buildGenerationChainToolPayload(
      'generateMedia',
      {
        reply: 'Generating image.',
        pendingGeneration: { jobId: 'abc', kind: 'image' },
      },
      message,
    );
    assert.equal(pendingPayload?.referenceGeneratedImage, true);

    const completedPayload = buildGenerationChainToolPayload(
      'generateMedia',
      {
        reply: 'Generated your image.',
        generatedMedia: { type: 'image', url: '/api/ai/generate/abc/preview', prompt: 'beach' },
      },
      message,
    );
    assert.equal(completedPayload?.referenceGeneratedImage, true);
  });

  it('detects animate last generated image', () => {
    assert.equal(isAnimateLastGeneratedImageIntent('turn that into a video'), true);
    assert.equal(
      shouldUseLastGeneratedImage(
        { lastGeneratedImage: { jobId: 'j1', url: '/p', prompt: 'beach' } },
        'animate it',
      ),
      true,
    );
  });

  it('extracts motion prompt from follow-up', () => {
    const motion = extractVideoMotionPrompt('turn that into a video where she cartwheels');
    assert.ok(motion?.includes('cartwheel'));
  });

  it('injects generated image reference for chained video', () => {
    assert.equal(
      shouldInjectGeneratedImageReference(
        'generateMedia',
        'create a picture and turn it into a video',
        { lastGeneratedImage: { jobId: 'j1', url: '/p', prompt: 'x' } },
      ),
      true,
    );
  });
});
