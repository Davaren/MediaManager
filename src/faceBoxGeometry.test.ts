import { describe, expect, it } from 'vitest';
import { rotateFaceBox, rotateFaceBoxDegrees } from './faceBoxGeometry';
import type { FaceBox } from './shared/types';

const box: FaceBox = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };

describe('rotateFaceBox', () => {
  it('rotates clockwise', () => {
    const rotated = rotateFaceBox(box, 'cw');
    expect(rotated.x).toBeCloseTo(0.2, 3);
    expect(rotated.y).toBeCloseTo(0.6, 3);
    expect(rotated.w).toBeCloseTo(0.4, 3);
    expect(rotated.h).toBeCloseTo(0.3, 3);
  });

  it('rotates counter-clockwise', () => {
    const rotated = rotateFaceBox(box, 'ccw');
    expect(rotated.x).toBeCloseTo(0.4, 3);
    expect(rotated.y).toBeCloseTo(0.1, 3);
    expect(rotated.w).toBeCloseTo(0.4, 3);
    expect(rotated.h).toBeCloseTo(0.3, 3);
  });

  it('returns to original after four clockwise turns', () => {
    let current = box;
    for (let i = 0; i < 4; i++) current = rotateFaceBox(current, 'cw');
    expect(current.x).toBeCloseTo(box.x, 3);
    expect(current.y).toBeCloseTo(box.y, 3);
    expect(current.w).toBeCloseTo(box.w, 3);
    expect(current.h).toBeCloseTo(box.h, 3);
  });

  it('rotates 180 degrees', () => {
    const rotated = rotateFaceBoxDegrees(box, 180);
    expect(rotated.x).toBeCloseTo(0.6, 3);
    expect(rotated.y).toBeCloseTo(0.4, 3);
    expect(rotated.w).toBeCloseTo(box.w, 3);
    expect(rotated.h).toBeCloseTo(box.h, 3);
  });

  it('rotates 270 degrees clockwise', () => {
    const rotated = rotateFaceBoxDegrees(box, 270);
    expect(rotated.x).toBeCloseTo(rotateFaceBox(box, 'ccw').x, 3);
    expect(rotated.y).toBeCloseTo(rotateFaceBox(box, 'ccw').y, 3);
    expect(rotated.w).toBeCloseTo(rotateFaceBox(box, 'ccw').w, 3);
    expect(rotated.h).toBeCloseTo(rotateFaceBox(box, 'ccw').h, 3);
  });
});
