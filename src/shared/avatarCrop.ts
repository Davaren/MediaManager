import type { FaceBox } from './types';

/** Portrait crop multipliers — head and shoulders, not a tight face square. */
export const AVATAR_CROP_FACE_WIDTH_MULT = 2.4;
export const AVATAR_CROP_FACE_HEIGHT_MULT = 3.6;
export const AVATAR_CROP_CENTER_Y_OFFSET = 0.1;
export const AVATAR_CROP_TOP_OFFSET = 0.34;

export const MIN_AVATAR_CROP_PX = 32;

export interface AvatarCropPixels {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Pixel-space square portrait crop from a face box (matches legacy portraitCropPixels). */
export function defaultAvatarCropPixels(box: FaceBox, imgW: number, imgH: number): AvatarCropPixels {
  const faceW = box.w * imgW;
  const faceH = box.h * imgH;
  const faceCx = (box.x + box.w / 2) * imgW;
  const faceCy = (box.y + box.h / 2) * imgH;

  let cropW = faceW * AVATAR_CROP_FACE_WIDTH_MULT;
  let cropH = faceH * AVATAR_CROP_FACE_HEIGHT_MULT;

  if (cropW > cropH) {
    cropH = cropW;
  } else {
    cropW = cropH;
  }

  const centerY = faceCy + faceH * AVATAR_CROP_CENTER_Y_OFFSET;
  let left = faceCx - cropW / 2;
  let top = centerY - cropH * AVATAR_CROP_TOP_OFFSET;

  if (left < 0) left = 0;
  if (top < 0) top = 0;
  if (left + cropW > imgW) left = Math.max(0, imgW - cropW);
  if (top + cropH > imgH) top = Math.max(0, imgH - cropH);

  cropW = Math.min(cropW, imgW - left);
  cropH = Math.min(cropH, imgH - top);
  const side = Math.min(cropW, cropH);

  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.max(1, Math.round(side)),
    height: Math.max(1, Math.round(side)),
  };
}

export function avatarCropPixelsToFaceBox(
  left: number,
  top: number,
  width: number,
  height: number,
  imgW: number,
  imgH: number,
): FaceBox {
  return {
    x: left / imgW,
    y: top / imgH,
    w: width / imgW,
    h: height / imgH,
  };
}

export function avatarCropBoxToPixels(box: FaceBox, imgW: number, imgH: number): AvatarCropPixels {
  return {
    left: Math.round(box.x * imgW),
    top: Math.round(box.y * imgH),
    width: Math.max(1, Math.round(box.w * imgW)),
    height: Math.max(1, Math.round(box.h * imgH)),
  };
}

export function pixelSquareSize(box: FaceBox, imgW: number, imgH: number): number {
  const px = avatarCropBoxToPixels(box, imgW, imgH);
  return (px.width + px.height) / 2;
}

export function defaultAvatarCropBox(faceBox: FaceBox, imgW: number, imgH: number): FaceBox {
  const px = defaultAvatarCropPixels(faceBox, imgW, imgH);
  return avatarCropPixelsToFaceBox(px.left, px.top, px.width, px.height, imgW, imgH);
}

export function isValidAvatarCropBox(box: FaceBox, imgW: number, imgH: number): boolean {
  const { x, y, w, h } = box;
  if (![x, y, w, h].every((v) => typeof v === 'number' && Number.isFinite(v))) return false;
  if (x < 0 || y < 0 || x + w > 1.0001 || y + h > 1.0001) return false;
  const px = avatarCropBoxToPixels(box, imgW, imgH);
  if (px.width < MIN_AVATAR_CROP_PX || px.height < MIN_AVATAR_CROP_PX) return false;
  if (Math.abs(px.width - px.height) > 2) return false;
  return true;
}

export function normalizeSquareCropBox(box: FaceBox, imgW: number, imgH: number): FaceBox {
  const side = pixelSquareSize(box, imgW, imgH);
  const w = side / imgW;
  const h = side / imgH;
  return {
    x: Math.max(0, Math.min(1 - w, box.x)),
    y: Math.max(0, Math.min(1 - h, box.y)),
    w,
    h,
  };
}

export function moveSquareCrop(
  box: FaceBox,
  dx: number,
  dy: number,
  imgW: number,
  imgH: number,
): FaceBox {
  return normalizeSquareCropBox({ ...box, x: box.x + dx, y: box.y + dy }, imgW, imgH);
}

export type SquareCropHandle = 'nw' | 'ne' | 'sw' | 'se';

export function resizeSquareCrop(
  box: FaceBox,
  handle: SquareCropHandle,
  point: { x: number; y: number },
  imgW: number,
  imgH: number,
): FaceBox {
  const px = avatarCropBoxToPixels(box, imgW, imgH);
  let left = px.left;
  let top = px.top;
  let right = left + px.width;
  let bottom = top + px.height;

  const pX = point.x * imgW;
  const pY = point.y * imgH;

  if (handle.includes('n')) top = Math.min(pY, bottom - MIN_AVATAR_CROP_PX);
  if (handle.includes('s')) bottom = Math.max(top + MIN_AVATAR_CROP_PX, pY);
  if (handle.includes('w')) left = Math.min(pX, right - MIN_AVATAR_CROP_PX);
  if (handle.includes('e')) right = Math.max(left + MIN_AVATAR_CROP_PX, pX);

  let side = Math.max(right - left, bottom - top);

  if (handle === 'nw') {
    left = right - side;
    top = bottom - side;
  } else if (handle === 'ne') {
    right = left + side;
    top = bottom - side;
  } else if (handle === 'sw') {
    left = right - side;
    bottom = top + side;
  } else {
    right = left + side;
    bottom = top + side;
  }

  if (left < 0) {
    right -= left;
    left = 0;
  }
  if (top < 0) {
    bottom -= top;
    top = 0;
  }
  if (right > imgW) {
    left -= right - imgW;
    right = imgW;
  }
  if (bottom > imgH) {
    top -= bottom - imgH;
    bottom = imgH;
  }

  side = Math.min(right - left, bottom - top, imgW - left, imgH - top);
  side = Math.max(MIN_AVATAR_CROP_PX, side);

  if (handle === 'nw') {
    left = right - side;
    top = bottom - side;
  } else if (handle === 'ne') {
    right = left + side;
    top = bottom - side;
  } else if (handle === 'sw') {
    left = right - side;
    bottom = top + side;
  } else {
    right = left + side;
    bottom = top + side;
  }

  left = Math.max(0, left);
  top = Math.max(0, top);

  return avatarCropPixelsToFaceBox(left, top, side, side, imgW, imgH);
}

export function avatarCropBoxesEqual(a: FaceBox, b: FaceBox, epsilon = 0.001): boolean {
  return (
    Math.abs(a.x - b.x) < epsilon &&
    Math.abs(a.y - b.y) < epsilon &&
    Math.abs(a.w - b.w) < epsilon &&
    Math.abs(a.h - b.h) < epsilon
  );
}
