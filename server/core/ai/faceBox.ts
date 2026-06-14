import type { FaceBox } from '../../../src/shared/types';

export const MIN_FACE_BOX_SIZE = 0.01;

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
