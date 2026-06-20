import type { AiSettings, AnalysisSteps, AnalyzeOptions } from './types';
import { DEFAULT_AI_SETTINGS, DEFAULT_ANALYSIS_STEPS } from './types';
import { mergeAiCapabilities } from './aiCapabilities';

export function resolveAnalysisSteps(
  ai: Partial<AiSettings> | AiSettings,
  options?: AnalyzeOptions,
): AnalysisSteps {
  const settings: AiSettings = { ...DEFAULT_AI_SETTINGS, ...ai };

  let steps: AnalysisSteps;
  if (ai.analysisSteps !== undefined) {
    steps = {
      ...DEFAULT_ANALYSIS_STEPS,
      ...settings.analysisSteps,
    };
  } else if (ai.aiCapabilities !== undefined) {
    const caps = mergeAiCapabilities(settings.aiCapabilities);
    steps = {
      faceDetection: caps.faceDetection,
      faceEmbeddings: caps.faceEmbeddings,
      sceneTags: caps.sceneClassification,
      captions: caps.visionCaptions,
    };
  } else {
    steps = {
      ...DEFAULT_ANALYSIS_STEPS,
      ...settings.analysisSteps,
    };
  }

  if (options?.facesOnly === true) {
    steps = { ...steps, sceneTags: false, captions: false };
  }

  if (options?.steps) {
    steps = { ...steps, ...options.steps };
  }

  if (settings.captionProvider === 'none') {
    steps.captions = false;
  } else if (options?.useCaptions === false || options?.useOllama === false) {
    steps.captions = false;
  }

  if (settings.faceTier === 'cloud') {
    steps.faceEmbeddings = steps.faceDetection;
  }

  return steps;
}

export function analysisStepsSummary(steps: AnalysisSteps): string {
  const parts: string[] = [];
  if (steps.faceDetection) parts.push(steps.faceEmbeddings ? 'faces' : 'face detection');
  if (steps.sceneTags) parts.push('scene tags');
  if (steps.captions) parts.push('captions');
  return parts.length > 0 ? parts.join(', ') : 'no steps';
}
