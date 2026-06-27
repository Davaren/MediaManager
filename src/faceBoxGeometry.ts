import type { FaceBox } from './shared/types';

export const MIN_FACE_BOX_SIZE = 0.02;

export function isValidFaceBox(box: FaceBox): boolean {
  const { x, y, w, h } = box;
  if (![x, y, w, h].every((v) => typeof v === 'number' && Number.isFinite(v))) return false;
  if (w < MIN_FACE_BOX_SIZE || h < MIN_FACE_BOX_SIZE) return false;
  if (x < 0 || y < 0 || x + w > 1.0001 || y + h > 1.0001) return false;
  if (w * h > 0.85) return false;
  return true;
}

function getOverlayRoot(container: HTMLElement | null): HTMLElement | null {
  if (!container) return null;
  return container.parentElement ?? container;
}

function getObjectFitContentRect(img: HTMLImageElement): DOMRect | null {
  const elementRect = img.getBoundingClientRect();
  if (elementRect.width <= 0 || elementRect.height <= 0) return null;

  const { naturalWidth, naturalHeight } = img;
  if (!naturalWidth || !naturalHeight) return elementRect;

  const objectFit = getComputedStyle(img).objectFit;
  if (objectFit !== 'contain' && objectFit !== 'scale-down') return elementRect;

  const scale = Math.min(elementRect.width / naturalWidth, elementRect.height / naturalHeight);
  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  return new DOMRect(
    elementRect.left + (elementRect.width - width) / 2,
    elementRect.top + (elementRect.height - height) / 2,
    width,
    height,
  );
}

export function getImageRect(container: HTMLElement | null): DOMRect | null {
  if (!container) return null;
  const directImg = container.querySelector('img');
  if (directImg instanceof HTMLImageElement) {
    return getObjectFitContentRect(directImg);
  }
  const root = getOverlayRoot(container);
  if (!root) return null;
  const img = root.querySelector('img');
  if (!(img instanceof HTMLImageElement)) return null;
  return getObjectFitContentRect(img);
}

export function clientToNormalized(
  clientX: number,
  clientY: number,
  rect: DOMRect,
): { x: number; y: number } {
  return {
    x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
  };
}

export function boxFromPoints(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
): FaceBox {
  return {
    x: Math.min(startX, endX),
    y: Math.min(startY, endY),
    w: Math.abs(endX - startX),
    h: Math.abs(endY - startY),
  };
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

export function moveFaceBox(box: FaceBox, dx: number, dy: number): FaceBox {
  return normalizeFaceBox({
    x: box.x + dx,
    y: box.y + dy,
    w: box.w,
    h: box.h,
  });
}

export type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se';

export function resizeFaceBox(box: FaceBox, handle: ResizeHandle, point: { x: number; y: number }): FaceBox {
  let { x, y, w, h } = box;
  const right = x + w;
  const bottom = y + h;

  if (handle.includes('n')) {
    y = Math.min(point.y, bottom - MIN_FACE_BOX_SIZE);
    h = bottom - y;
  }
  if (handle.includes('s')) {
    h = Math.max(MIN_FACE_BOX_SIZE, point.y - y);
  }
  if (handle.includes('w')) {
    x = Math.min(point.x, right - MIN_FACE_BOX_SIZE);
    w = right - x;
  }
  if (handle.includes('e')) {
    w = Math.max(MIN_FACE_BOX_SIZE, point.x - x);
  }

  return normalizeFaceBox({ x, y, w, h });
}

export function boxesEqual(a: FaceBox, b: FaceBox, epsilon = 0.001): boolean {
  return (
    Math.abs(a.x - b.x) < epsilon &&
    Math.abs(a.y - b.y) < epsilon &&
    Math.abs(a.w - b.w) < epsilon &&
    Math.abs(a.h - b.h) < epsilon
  );
}

export type RotateDirection = 'cw' | 'ccw';

/** Transform a normalized face box when the image is rotated 90° in place. */
export function rotateFaceBox(box: FaceBox, direction: RotateDirection): FaceBox {
  if (direction === 'cw') {
    return normalizeFaceBox({
      x: box.y,
      y: 1 - box.x - box.w,
      w: box.h,
      h: box.w,
    });
  }
  return normalizeFaceBox({
    x: 1 - box.y - box.h,
    y: box.x,
    w: box.h,
    h: box.w,
  });
}

/** Transform a normalized face box when the image is rotated in place by a right angle. */
export function rotateFaceBoxDegrees(box: FaceBox, degreesCw: 90 | 180 | 270): FaceBox {
  if (degreesCw === 90) return rotateFaceBox(box, 'cw');
  if (degreesCw === 270) return rotateFaceBox(box, 'ccw');
  return rotateFaceBox(rotateFaceBox(box, 'cw'), 'cw');
}

export interface OverlayBoxStyle {
  left: string;
  top: string;
  width: string;
  height: string;
}

/** Map image-normalized box coords to overlay percentages when the image is letterboxed. */
export function faceBoxOverlayStyle(box: FaceBox, container: HTMLElement | null): OverlayBoxStyle {
  if (!container) {
    return {
      left: `${box.x * 100}%`,
      top: `${box.y * 100}%`,
      width: `${box.w * 100}%`,
      height: `${box.h * 100}%`,
    };
  }

  const wrapRect = container.getBoundingClientRect();
  const imgRect = getImageRect(container);
  if (!wrapRect?.width || !wrapRect.height || !imgRect) {
    return {
      left: `${box.x * 100}%`,
      top: `${box.y * 100}%`,
      width: `${box.w * 100}%`,
      height: `${box.h * 100}%`,
    };
  }

  const offsetX = imgRect.left - wrapRect.left;
  const offsetY = imgRect.top - wrapRect.top;
  return {
    left: `${((offsetX + box.x * imgRect.width) / wrapRect.width) * 100}%`,
    top: `${((offsetY + box.y * imgRect.height) / wrapRect.height) * 100}%`,
    width: `${((box.w * imgRect.width) / wrapRect.width) * 100}%`,
    height: `${((box.h * imgRect.height) / wrapRect.height) * 100}%`,
  };
}
