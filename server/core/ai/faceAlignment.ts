import { Canvas } from 'canvas';
import type { DecodedImage } from './imageDecode';

/** Standard ArcFace 5-point reference landmarks (112×112 crop). */
export const ARCFACE_REFERENCE_POINTS: [number, number][] = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];

export const ALIGNED_FACE_SIZE = 112;

export type FaceLandmarks5 = [number, number][];

/** Estimate similarity transform (scale + rotation + translation) via least squares. */
export function estimateSimilarityTransform(
  src: FaceLandmarks5,
  dst: [number, number][],
): { a: number; b: number; tx: number; ty: number } {
  if (src.length !== dst.length || src.length < 2) {
    return { a: 1, b: 0, tx: 0, ty: 0 };
  }
  let srcMeanX = 0;
  let srcMeanY = 0;
  let dstMeanX = 0;
  let dstMeanY = 0;
  const n = src.length;
  for (let i = 0; i < n; i++) {
    srcMeanX += src[i][0];
    srcMeanY += src[i][1];
    dstMeanX += dst[i][0];
    dstMeanY += dst[i][1];
  }
  srcMeanX /= n;
  srcMeanY /= n;
  dstMeanX /= n;
  dstMeanY /= n;

  let numA = 0;
  let numB = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const sx = src[i][0] - srcMeanX;
    const sy = src[i][1] - srcMeanY;
    const dx = dst[i][0] - dstMeanX;
    const dy = dst[i][1] - dstMeanY;
    numA += sx * dx + sy * dy;
    numB += sx * dy - sy * dx;
    den += sx * sx + sy * sy;
  }
  if (den === 0) return { a: 1, b: 0, tx: dstMeanX - srcMeanX, ty: dstMeanY - srcMeanY };
  const a = numA / den;
  const b = numB / den;
  const tx = dstMeanX - (a * srcMeanX - b * srcMeanY);
  const ty = dstMeanY - (b * srcMeanX + a * srcMeanY);
  return { a, b, tx, ty };
}

/** Map aligned 112×112 pixel coords back to source image space (inverse similarity). */
export function mapAlignedToSource(
  x: number,
  y: number,
  transform: { a: number; b: number; tx: number; ty: number },
): [number, number] {
  const { a, b, tx, ty } = transform;
  const det = a * a + b * b;
  if (det < 1e-12) return [x, y];
  const dx = x - tx;
  const dy = y - ty;
  return [(a * dx + b * dy) / det, (-b * dx + a * dy) / det];
}

/** Warp face to 112×112 using 5 landmarks; returns RGB float32 NCHW-ready buffer [3×112×112]. */
export function alignFaceToNchw(
  decoded: DecodedImage,
  landmarks: FaceLandmarks5,
): Float32Array {
  const transform = estimateSimilarityTransform(landmarks, ARCFACE_REFERENCE_POINTS);
  const size = ALIGNED_FACE_SIZE;
  const out = new Float32Array(3 * size * size);
  const { width, height, data } = decoded;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [srcX, srcY] = mapAlignedToSource(x, y, transform);
      const ix = Math.floor(srcX);
      const iy = Math.floor(srcY);
      let r = 0;
      let g = 0;
      let bl = 0;
      if (ix >= 0 && iy >= 0 && ix < width - 1 && iy < height - 1) {
        const fx = srcX - ix;
        const fy = srcY - iy;
        const idx = (iy * width + ix) * 4;
        const idxR = idx + width * 4;
        const idxD = idx + 4;
        const idxDR = idx + width * 4 + 4;
        for (let c = 0; c < 3; c++) {
          const v00 = data[idx + c];
          const v10 = data[idxD + c];
          const v01 = data[idxR + c];
          const v11 = data[idxDR + c];
          const v =
            v00 * (1 - fx) * (1 - fy) +
            v10 * fx * (1 - fy) +
            v01 * (1 - fx) * fy +
            v11 * fx * fy;
          if (c === 0) r = v;
          else if (c === 1) g = v;
          else bl = v;
        }
      }
      const offset = y * size + x;
      out[offset] = (r - 127.5) / 127.5;
      out[size * size + offset] = (g - 127.5) / 127.5;
      out[2 * size * size + offset] = (bl - 127.5) / 127.5;
    }
  }
  return out;
}

/** Crop a normalized box region from decoded image for fallback embedding. */
export function cropNormalizedBox(decoded: DecodedImage, box: { x: number; y: number; w: number; h: number }): Buffer {
  const pad = 0.08;
  const left = Math.max(0, Math.floor((box.x - box.w * pad) * decoded.width));
  const top = Math.max(0, Math.floor((box.y - box.h * pad) * decoded.height));
  const right = Math.min(decoded.width, Math.ceil((box.x + box.w + box.w * pad) * decoded.width));
  const bottom = Math.min(decoded.height, Math.ceil((box.y + box.h + box.h * pad) * decoded.height));
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);

  const canvas = new Canvas(width, height);
  const ctx = canvas.getContext('2d');
  const full = ctx.createImageData(decoded.width, decoded.height);
  full.data.set(decoded.data);
  const src = new Canvas(decoded.width, decoded.height);
  src.getContext('2d').putImageData(full, 0, 0);
  ctx.drawImage(src, left, top, width, height, 0, 0, width, height);
  return canvas.toBuffer('image/png');
}
