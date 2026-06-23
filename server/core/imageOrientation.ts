import sharp from 'sharp';
import type { AiSettings } from '../../src/shared/types';
import { normalizeAiSettings } from './ai/aiSettingsMigration';
import { faceApiDetectScoresFromDecoded } from './ai/faceApiBackend';
import type { DecodedImage } from './ai/imageDecode';
// Heavy native backends (onnxruntime via auraFaceBackend, transformers via
// sceneClassification) are imported lazily so they stay off the startup path.

export type StraightenDegrees = 0 | 90 | 180 | 270;
export type OrientationMethod = 'face' | 'clip';

export type OrientationResult =
  | { action: 'skip'; reason: 'already_upright' | 'ambiguous' | 'unsupported' }
  | { action: 'rotate'; degreesCw: 90 | 180 | 270; method: OrientationMethod; confidence: number };

const CANDIDATE_DEGREES: StraightenDegrees[] = [0, 90, 180, 270];
const CLIP_MARGIN = 0.2;
const FACE_MARGIN = 0.12;
const FACE_MIN_CONFIDENCE = 0.45;
const CLIP_MIN_CONFIDENCE = 0.35;
const RAW_HIGH_CONFIDENCE = 0.75;

export interface RotationScore {
  degreesCw: StraightenDegrees;
  score: number;
  method: OrientationMethod;
  maxConfidence: number;
  faceCount: number;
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
    const { auraFaceDetectScores } = await import('./ai/auraFaceBackend');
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
      faceCount: face.count,
    };
  }
  const { uprightScoreFromDecoded } = await import('./ai/sceneClassification');
  const clipScore = await uprightScoreFromDecoded(rotated);
  return {
    degreesCw,
    score: clipScore,
    method: 'clip',
    maxConfidence: clipScore,
    faceCount: 0,
  };
}

export function pickWinner(scores: RotationScore[], anyFaces: boolean): OrientationResult {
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

  if (anyFaces) {
    if (winner.maxConfidence < FACE_MIN_CONFIDENCE || winner.faceCount < 1) {
      return { action: 'skip', reason: 'ambiguous' };
    }
  } else if (winner.method === 'clip' && winner.maxConfidence < CLIP_MIN_CONFIDENCE) {
    return { action: 'skip', reason: 'ambiguous' };
  }

  return {
    action: 'rotate',
    degreesCw: winner.degreesCw as 90 | 180 | 270,
    method: winner.method,
    confidence: winner.maxConfidence,
  };
}

async function scoreAllRotations(
  decoded: DecodedImage,
  ai: AiSettings,
  anyFaces: boolean,
): Promise<RotationScore[]> {
  const scores: RotationScore[] = [];
  for (const degreesCw of CANDIDATE_DEGREES) {
    scores.push(await scoreRotation(decoded, degreesCw, ai, anyFaces));
  }
  return scores;
}

export interface DetectUprightRotationOptions {
  /** Auto-oriented decode for rejecting false positives on already-upright display pixels. */
  displayDecoded?: DecodedImage | null;
}

/** Detect quarter-turn correction needed on a decoded image (raw / display pixels). */
export async function detectUprightRotation(
  decoded: DecodedImage,
  ai: AiSettings,
  options: DetectUprightRotationOptions = {},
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

  const rawResult = pickWinner(await scoreAllRotations(decoded, ai, anyFaces), anyFaces);
  if (rawResult.action === 'skip') return rawResult;

  const displayDecoded = options.displayDecoded;
  if (displayDecoded) {
    const displayResult = pickWinner(
      await scoreAllRotations(displayDecoded, ai, anyFaces),
      anyFaces,
    );
    if (displayResult.action === 'skip' && displayResult.reason === 'already_upright') {
      if (rawResult.confidence < RAW_HIGH_CONFIDENCE) {
        return { action: 'skip', reason: 'ambiguous' };
      }
    }
  }

  return rawResult;
}
