import sharp from 'sharp';
import type { AiSettings } from '../../src/shared/types';
import { normalizeAiSettings } from './ai/aiSettingsMigration';
import { auraFaceDetectScores } from './ai/auraFaceBackend';
import { faceApiDetectScoresFromDecoded } from './ai/faceApiBackend';
import type { DecodedImage } from './ai/imageDecode';
import { uprightScoreFromDecoded } from './ai/sceneClassification';

export type StraightenDegrees = 0 | 90 | 180 | 270;
export type OrientationMethod = 'face' | 'clip';

export type OrientationResult =
  | { action: 'skip'; reason: 'already_upright' | 'ambiguous' | 'unsupported' }
  | { action: 'rotate'; degreesCw: 90 | 180 | 270; method: OrientationMethod; confidence: number };

const CANDIDATE_DEGREES: StraightenDegrees[] = [0, 90, 180, 270];
const CLIP_MARGIN = 0.15;
const FACE_MARGIN = 0.05;

interface RotationScore {
  degreesCw: StraightenDegrees;
  score: number;
  method: OrientationMethod;
  maxConfidence: number;
}

export async function rotateDecoded(
  decoded: DecodedImage,
  degreesCw: StraightenDegrees,
): Promise<DecodedImage> {
  if (degreesCw === 0) return decoded;

  const { data, info } = await sharp(decoded.data, {
    raw: { width: decoded.width, height: decoded.height, channels: 4 },
  })
    .rotate(degreesCw)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return { width: info.width, height: info.height, data };
}

async function scoreFacesOnDecoded(
  decoded: DecodedImage,
  ai: AiSettings,
): Promise<{ count: number; score: number; maxConfidence: number }> {
  const settings = normalizeAiSettings(ai);
  if (settings.faceTier === 'essential') {
    return faceApiDetectScoresFromDecoded(decoded);
  }
  if (settings.faceTier === 'enhanced') {
    return auraFaceDetectScores(decoded);
  }
  return { count: 0, score: 0, maxConfidence: 0 };
}

async function scoreRotation(
  decoded: DecodedImage,
  degreesCw: StraightenDegrees,
  ai: AiSettings,
  anyFaces: boolean,
): Promise<RotationScore> {
  const rotated = await rotateDecoded(decoded, degreesCw);
  if (anyFaces) {
    const face = await scoreFacesOnDecoded(rotated, ai);
    return {
      degreesCw,
      score: face.score,
      method: 'face',
      maxConfidence: face.maxConfidence,
    };
  }
  const clipScore = await uprightScoreFromDecoded(rotated);
  return {
    degreesCw,
    score: clipScore,
    method: 'clip',
    maxConfidence: clipScore,
  };
}

function pickWinner(scores: RotationScore[], anyFaces: boolean): OrientationResult {
  const sorted = [...scores].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.maxConfidence !== a.maxConfidence) return b.maxConfidence - a.maxConfidence;
    return a.degreesCw - b.degreesCw;
  });

  const winner = sorted[0];
  const runnerUp = sorted[1];
  if (!winner) return { action: 'skip', reason: 'unsupported' };

  if (winner.degreesCw === 0) {
    return { action: 'skip', reason: 'already_upright' };
  }

  const margin = anyFaces ? FACE_MARGIN : CLIP_MARGIN;
  if (runnerUp && winner.score - runnerUp.score < margin) {
    return { action: 'skip', reason: 'ambiguous' };
  }

  if (winner.score <= 0) {
    return { action: 'skip', reason: 'ambiguous' };
  }

  return {
    action: 'rotate',
    degreesCw: winner.degreesCw as 90 | 180 | 270,
    method: winner.method,
    confidence: winner.maxConfidence,
  };
}

/** Detect quarter-turn correction needed on a decoded image (raw / display pixels). */
export async function detectUprightRotation(
  decoded: DecodedImage,
  ai: AiSettings,
): Promise<OrientationResult> {
  const settings = normalizeAiSettings(ai);

  let anyFaces = false;
  if (settings.faceTier !== 'cloud') {
    for (const degreesCw of CANDIDATE_DEGREES) {
      const rotated = await rotateDecoded(decoded, degreesCw);
      const face = await scoreFacesOnDecoded(rotated, ai);
      if (face.count > 0) {
        anyFaces = true;
        break;
      }
    }
  }

  const scores: RotationScore[] = [];
  for (const degreesCw of CANDIDATE_DEGREES) {
    scores.push(await scoreRotation(decoded, degreesCw, ai, anyFaces));
  }

  return pickWinner(scores, anyFaces);
}
