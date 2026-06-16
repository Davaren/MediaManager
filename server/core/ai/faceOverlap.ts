import type { FaceBox, FaceRecord } from '../../../src/shared/types';

/** Intersection-over-union for normalized face boxes. */
export function faceBoxIoU(a: FaceBox, b: FaceBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/** True when any pair of boxes exceeds the IoU threshold. */
export function hasOverlappingFaceBoxes(
  faces: Pick<FaceRecord, 'box'>[],
  iouThreshold = 0.4,
): boolean {
  if (faces.length < 2) return false;
  for (let i = 0; i < faces.length; i++) {
    for (let j = i + 1; j < faces.length; j++) {
      if (faceBoxIoU(faces[i].box, faces[j].box) > iouThreshold) return true;
    }
  }
  return false;
}

/** Keep highest-confidence face per overlap cluster (NMS-style). */
export function dedupeOverlappingFaces<T extends Pick<FaceRecord, 'box' | 'confidence'>>(
  faces: T[],
  iouThreshold = 0.4,
): T[] {
  if (faces.length < 2) return faces;
  const sorted = [...faces].sort((a, b) => b.confidence - a.confidence);
  const kept: T[] = [];
  for (const face of sorted) {
    if (kept.every((k) => faceBoxIoU(face.box, k.box) <= iouThreshold)) {
      kept.push(face);
    }
  }
  return kept;
}
