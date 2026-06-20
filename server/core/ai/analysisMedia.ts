import type { AiSettings, AnalysisSteps, PhotoRecord } from '../../../src/shared/types';

export function isFaceAnalyzableMedia(
  photo: Pick<PhotoRecord, 'kind'>,
  ai: Pick<AiSettings, 'videoFaceMode'>,
): boolean {
  if (photo.kind === 'photo') return true;
  if (photo.kind === 'video' && ai.videoFaceMode !== 'off') return true;
  return false;
}

/** Videos run face steps only; photos use the full resolved step set. */
export function analysisStepsForMedia(
  photo: Pick<PhotoRecord, 'kind'>,
  steps: AnalysisSteps,
): AnalysisSteps {
  if (photo.kind !== 'video') return steps;
  return {
    faceDetection: steps.faceDetection,
    faceEmbeddings: steps.faceEmbeddings,
    sceneTags: false,
    captions: false,
  };
}
