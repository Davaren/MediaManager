import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  avatarCropBoxesEqual,
  defaultAvatarCropBox,
  moveSquareCrop,
  resizeSquareCrop,
  type SquareCropHandle,
} from '../shared/avatarCrop';
import type { FaceBox } from '../shared/types';
import { clientToNormalized, faceBoxOverlayStyle, getImageRect, isValidFaceBox } from '../faceBoxGeometry';
import { avatarCropPhotoSources } from '../mediaUrls';

interface Props {
  photoId: string;
  faceBox: FaceBox;
  initialCropBox?: FaceBox;
  personName: string;
  saving?: boolean;
  onApply: (cropBox: FaceBox) => void;
  onBack?: () => void;
  onCancel: () => void;
}

type GeometryEdit =
  | {
      kind: 'move';
      startBox: FaceBox;
      startX: number;
      startY: number;
    }
  | {
      kind: 'resize';
      handle: SquareCropHandle;
      startBox: FaceBox;
    };

const HANDLES: SquareCropHandle[] = ['nw', 'ne', 'sw', 'se'];

function renderCropPreview(
  canvas: HTMLCanvasElement | null,
  img: HTMLImageElement | null,
  cropBox: FaceBox,
  size = 72,
): void {
  if (!canvas || !img?.naturalWidth || !img?.naturalHeight) return;
  const px = {
    left: Math.round(cropBox.x * img.naturalWidth),
    top: Math.round(cropBox.y * img.naturalHeight),
    width: Math.max(1, Math.round(cropBox.w * img.naturalWidth)),
    height: Math.max(1, Math.round(cropBox.h * img.naturalHeight)),
  };
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, px.left, px.top, px.width, px.height, 0, 0, size, size);
}

export default function AvatarCropEditor({
  photoId,
  faceBox,
  initialCropBox,
  personName,
  saving = false,
  onApply,
  onBack,
  onCancel,
}: Props) {
  const [cropBox, setCropBox] = useState<FaceBox | null>(null);
  const [layoutTick, setLayoutTick] = useState(0);
  const [sourceIndex, setSourceIndex] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const geometryRef = useRef<GeometryEdit | null>(null);
  const cropBoxRef = useRef<FaceBox | null>(null);
  const imgSizeRef = useRef({ w: 0, h: 0 });

  const sourceUrls = useMemo(() => avatarCropPhotoSources(photoId), [photoId]);
  const imageSrc = sourceUrls[sourceIndex] ?? sourceUrls[0] ?? '';
  const faceBoxValid = isValidFaceBox(faceBox);

  useEffect(() => {
    setSourceIndex(0);
    setLoadFailed(false);
    setCropBox(null);
    cropBoxRef.current = null;
    imgSizeRef.current = { w: 0, h: 0 };
  }, [photoId]);

  const initCropFromImage = useCallback(() => {
    const img = imgRef.current;
    if (!img?.naturalWidth || !img?.naturalHeight || !faceBoxValid) return;
    imgSizeRef.current = { w: img.naturalWidth, h: img.naturalHeight };
    const next =
      initialCropBox ??
      defaultAvatarCropBox(faceBox, img.naturalWidth, img.naturalHeight);
    cropBoxRef.current = next;
    setCropBox(next);
    setLoadFailed(false);
  }, [faceBox, faceBoxValid, initialCropBox]);

  useEffect(() => {
    initCropFromImage();
  }, [initCropFromImage, imageSrc]);

  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete) initCropFromImage();
  }, [imageSrc, initCropFromImage]);

  useEffect(() => {
    if (!cropBox) return;
    renderCropPreview(previewRef.current, imgRef.current, cropBox);
  }, [cropBox, layoutTick]);

  useEffect(() => {
    cropBoxRef.current = cropBox;
  }, [cropBox]);

  useEffect(() => {
    const stage = wrapRef.current;
    const img = imgRef.current;
    if (!stage || !img) return;
    const bump = () => setLayoutTick((t) => t + 1);
    const observer = new ResizeObserver(bump);
    observer.observe(stage);
    observer.observe(img);
    window.addEventListener('resize', bump);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', bump);
    };
  }, [photoId, imageSrc]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const edit = geometryRef.current;
      const box = cropBoxRef.current;
      const { w: imgW, h: imgH } = imgSizeRef.current;
      if (!edit || !box || !imgW || !imgH) return;
      const rect = getImageRect(wrapRef.current);
      if (!rect) return;
      const point = clientToNormalized(e.clientX, e.clientY, rect);

      if (edit.kind === 'move') {
        const dx = point.x - edit.startX;
        const dy = point.y - edit.startY;
        setCropBox(moveSquareCrop(edit.startBox, dx, dy, imgW, imgH));
        return;
      }

      setCropBox(resizeSquareCrop(edit.startBox, edit.handle, point, imgW, imgH));
    };

    const onPointerUp = () => {
      geometryRef.current = null;
    };

    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerUp);
    return () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  const advanceSource = () => {
    if (sourceIndex + 1 < sourceUrls.length) {
      setCropBox(null);
      cropBoxRef.current = null;
      setSourceIndex((index) => index + 1);
      return;
    }
    setLoadFailed(true);
  };

  const startMove = (e: React.PointerEvent) => {
    if (saving || !cropBox) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = getImageRect(wrapRef.current);
    if (!rect) return;
    const point = clientToNormalized(e.clientX, e.clientY, rect);
    geometryRef.current = {
      kind: 'move',
      startBox: cropBox,
      startX: point.x,
      startY: point.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const startResize = (handle: SquareCropHandle, e: React.PointerEvent) => {
    if (saving || !cropBox) return;
    e.preventDefault();
    e.stopPropagation();
    geometryRef.current = {
      kind: 'resize',
      handle,
      startBox: cropBox,
    };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const resetCrop = () => {
    const { w, h } = imgSizeRef.current;
    if (!w || !h || !faceBoxValid) return;
    const next = defaultAvatarCropBox(faceBox, w, h);
    setCropBox(next);
  };

  const overlayStyle = cropBox ? faceBoxOverlayStyle(cropBox, wrapRef.current) : null;

  return (
    <div className="avatar-crop-editor">
      <p className="people-merge-hint">
        Drag to reposition or use corners to resize. The circle shows how the avatar will appear.
      </p>

      {!faceBoxValid && (
        <p className="face-assign-error" role="alert">
          Face bounds are invalid for this photo. Pick a different face thumbnail.
        </p>
      )}

      <div className="avatar-crop-editor-body">
        <div ref={wrapRef} className="avatar-crop-stage">
          {faceBoxValid && imageSrc ? (
            <img
              key={`${photoId}:${sourceIndex}`}
              ref={imgRef}
              className="avatar-crop-photo"
              src={imageSrc}
              alt=""
              draggable={false}
              onLoad={() => {
                initCropFromImage();
                setLayoutTick((t) => t + 1);
              }}
              onError={() => advanceSource()}
            />
          ) : null}
          {!cropBox && faceBoxValid && !loadFailed && (
            <p className="people-empty avatar-crop-loading">Loading photo…</p>
          )}
          {loadFailed && (
            <p className="face-assign-error avatar-crop-load-error" role="alert">
              Could not load this photo for cropping.
            </p>
          )}
          {overlayStyle && (
            <div
              className="avatar-crop-frame"
              style={overlayStyle}
              onPointerDown={startMove}
            >
              {HANDLES.map((handle) => (
                <span
                  key={handle}
                  className={`avatar-crop-handle avatar-crop-handle--${handle}`}
                  onPointerDown={(e) => startResize(handle, e)}
                />
              ))}
            </div>
          )}
        </div>

        <div className="avatar-crop-preview-panel">
          <span className="avatar-crop-preview-label">Preview</span>
          <canvas ref={previewRef} className="avatar-crop-preview-canvas" aria-hidden />
          <span className="avatar-crop-preview-name">{personName}</span>
        </div>
      </div>

      <div className="editor-dialog-actions avatar-crop-actions">
        {onBack && (
          <button type="button" className="button-secondary" disabled={saving} onClick={onBack}>
            Back
          </button>
        )}
        <button
          type="button"
          className="button-secondary"
          disabled={saving || !cropBox}
          onClick={resetCrop}
        >
          Reset framing
        </button>
        <button type="button" className="button-secondary" disabled={saving} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="button-primary"
          disabled={saving || !cropBox}
          onClick={() => cropBox && onApply(cropBox)}
        >
          {saving ? 'Saving…' : 'Apply'}
        </button>
      </div>
    </div>
  );
}

export function shouldReuseAvatarCrop(
  faceId: string,
  representativeFaceId: string | undefined,
  avatarCropBox: FaceBox | undefined,
): avatarCropBox is FaceBox {
  return faceId === representativeFaceId && !!avatarCropBox;
}

export { avatarCropBoxesEqual };
