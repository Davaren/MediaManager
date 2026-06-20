import { describe, expect, it } from 'vitest';
import { resolveAnalysisSteps } from './analysisSteps';
import { DEFAULT_AI_SETTINGS } from './types';

describe('resolveAnalysisSteps', () => {
  it('returns all steps enabled by default', () => {
    const steps = resolveAnalysisSteps(DEFAULT_AI_SETTINGS);
    expect(steps).toEqual({
      faceDetection: true,
      faceEmbeddings: true,
      sceneTags: true,
      captions: false,
    });
  });

  it('applies settings analysisSteps defaults', () => {
    const steps = resolveAnalysisSteps({
      ...DEFAULT_AI_SETTINGS,
      captionProvider: 'remote',
      analysisSteps: {
        faceEmbeddings: false,
        sceneTags: false,
      },
    });
    expect(steps.faceDetection).toBe(true);
    expect(steps.faceEmbeddings).toBe(false);
    expect(steps.sceneTags).toBe(false);
    expect(steps.captions).toBe(true);
  });

  it('wizard overrides win over settings defaults', () => {
    const steps = resolveAnalysisSteps(
      {
        ...DEFAULT_AI_SETTINGS,
        captionProvider: 'remote',
        analysisSteps: { sceneTags: true },
      },
      { steps: { sceneTags: false, captions: false } },
    );
    expect(steps.sceneTags).toBe(false);
    expect(steps.captions).toBe(false);
  });

  it('maps facesOnly to scene and captions off', () => {
    const steps = resolveAnalysisSteps(
      { ...DEFAULT_AI_SETTINGS, captionProvider: 'remote' },
      { facesOnly: true },
    );
    expect(steps.faceDetection).toBe(true);
    expect(steps.faceEmbeddings).toBe(true);
    expect(steps.sceneTags).toBe(false);
    expect(steps.captions).toBe(false);
  });

  it('disables captions when provider is none', () => {
    const steps = resolveAnalysisSteps(
      { ...DEFAULT_AI_SETTINGS, analysisSteps: { captions: true } },
      { useCaptions: true },
    );
    expect(steps.captions).toBe(false);
  });

  it('disables captions when useCaptions is false', () => {
    const steps = resolveAnalysisSteps(
      { ...DEFAULT_AI_SETTINGS, captionProvider: 'remote' },
      { useCaptions: false },
    );
    expect(steps.captions).toBe(false);
  });

  it('ties cloud embeddings to detection', () => {
    const steps = resolveAnalysisSteps(
      { ...DEFAULT_AI_SETTINGS, faceTier: 'cloud', captionProvider: 'remote' },
      { steps: { faceDetection: true, faceEmbeddings: false } },
    );
    expect(steps.faceEmbeddings).toBe(true);
  });

  it('cloud with detection off disables embeddings', () => {
    const steps = resolveAnalysisSteps(
      { ...DEFAULT_AI_SETTINGS, faceTier: 'cloud', captionProvider: 'remote' },
      { steps: { faceDetection: false, faceEmbeddings: true } },
    );
    expect(steps.faceDetection).toBe(false);
    expect(steps.faceEmbeddings).toBe(false);
  });
});
