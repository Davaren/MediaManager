import { describe, expect, it } from 'vitest';
import { faceBoxOverlayStyle, rotateFaceBox, rotateFaceBoxDegrees } from './faceBoxGeometry';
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

describe('faceBoxOverlayStyle', () => {
  it('positions overlays relative to the container, not a wider parent', () => {
    const body = document.createElement('div');
    const stage = document.createElement('div');
    const img = document.createElement('img');
    Object.defineProperty(img, 'naturalWidth', { value: 1000 });
    Object.defineProperty(img, 'naturalHeight', { value: 1000 });
    body.style.width = '600px';
    body.style.height = '400px';
    stage.style.width = '400px';
    stage.style.height = '400px';
    img.style.width = '400px';
    img.style.height = '400px';
    body.append(stage);
    stage.append(img);
    document.body.append(body);

    body.getBoundingClientRect = () => new DOMRect(0, 0, 600, 400);
    stage.getBoundingClientRect = () => new DOMRect(0, 0, 400, 400);
    img.getBoundingClientRect = () => new DOMRect(0, 0, 400, 400);

    const crop: FaceBox = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    const style = faceBoxOverlayStyle(crop, stage);

    expect(style.left).toBe('25%');
    expect(style.top).toBe('25%');
    expect(style.width).toBe('50%');
    expect(style.height).toBe('50%');

    body.remove();
  });
});
