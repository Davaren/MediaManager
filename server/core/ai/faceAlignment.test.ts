import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALIGNED_FACE_SIZE,
  ARCFACE_REFERENCE_POINTS,
  alignFaceToNchw,
  estimateSimilarityTransform,
  mapAlignedToSource,
  type FaceLandmarks5,
} from './faceAlignment';
import type { DecodedImage } from './imageDecode';

describe('faceAlignment', () => {
  it('round-trips aligned pixels through inverse then forward', () => {
    const src: FaceLandmarks5 = [
      [120, 140],
      [200, 145],
      [160, 210],
      [130, 260],
      [190, 265],
    ];
    const forward = estimateSimilarityTransform(src, ARCFACE_REFERENCE_POINTS);
    for (const [rx, ry] of ARCFACE_REFERENCE_POINTS) {
      const [sx, sy] = mapAlignedToSource(rx, ry, forward);
      const fx = forward.a * sx - forward.b * sy + forward.tx;
      const fy = forward.b * sx + forward.a * sy + forward.ty;
      assert.ok(Math.abs(fx - rx) < 0.01, `x mismatch at ${rx},${ry}`);
      assert.ok(Math.abs(fy - ry) < 0.01, `y mismatch at ${rx},${ry}`);
    }
  });

  it('produces different crops for different landmark sets', () => {
    const width = 400;
    const height = 400;
    const data = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4;
        data[o] = x % 256;
        data[o + 1] = y % 256;
        data[o + 2] = (x + y) % 256;
        data[o + 3] = 255;
      }
    }
    const image: DecodedImage = { width, height, data };
    const left: FaceLandmarks5 = [
      [90, 120],
      [150, 125],
      [115, 170],
      [95, 210],
      [145, 215],
    ];
    const right: FaceLandmarks5 = [
      [250, 120],
      [310, 125],
      [275, 170],
      [255, 210],
      [305, 215],
    ];

    const leftCrop = alignFaceToNchw(image, left);
    const rightCrop = alignFaceToNchw(image, right);
    let same = 0;
    for (let i = 0; i < leftCrop.length; i++) {
      if (leftCrop[i] === rightCrop[i]) same++;
    }
    assert.ok(same < leftCrop.length * 0.95);
    assert.ok(leftCrop.some((v) => v !== leftCrop[0]!));
    assert.equal(leftCrop.length, 3 * ALIGNED_FACE_SIZE * ALIGNED_FACE_SIZE);
  });
});
