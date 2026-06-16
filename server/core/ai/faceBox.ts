import type { FaceBox } from '../../../src/shared/types';
import { dedupeOverlappingFaces } from './faceOverlap';

export const MIN_FACE_BOX_SIZE = 0.01;
export const MAX_FACES_PER_PHOTO = 32;
const MAX_FACE_BOX_AREA = 0.85;

export function isValidFaceBox(box: FaceBox): boolean {
  const { x, y, w, h } = box;
  if (![x, y, w, h].every((v) => typeof v === 'number' && Number.isFinite(v))) return false;
  if (w < MIN_FACE_BOX_SIZE || h < MIN_FACE_BOX_SIZE) return false;
  if (x < 0 || y < 0 || x + w > 1.0001 || y + h > 1.0001) return false;
  if (w * h > MAX_FACE_BOX_AREA) return false;
  return true;
}

export function sanitizeFaceDetections<T extends { box: FaceBox; confidence: number }>(
  detections: T[],
  maxFaces = MAX_FACES_PER_PHOTO,
): T[] {
  const valid = detections.filter((d) => isValidFaceBox(d.box));
  const deduped = dedupeOverlappingFaces(valid);
  return deduped.slice(0, maxFaces);
}

export function normalizeFaceBox(box: FaceBox): FaceBox {
  const w = Math.min(1, Math.max(MIN_FACE_BOX_SIZE, box.w));
  const h = Math.min(1, Math.max(MIN_FACE_BOX_SIZE, box.h));
  return {
    x: Math.max(0, Math.min(1 - w, box.x)),
    y: Math.max(0, Math.min(1 - h, box.y)),
    w,
    h,
  };
}
