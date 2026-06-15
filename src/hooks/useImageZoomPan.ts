import { useCallback, useRef, useState } from 'react';

const MIN_ZOOM = 1;
const MAX_ZOOM = 6;
const ZOOM_FACTOR = 1.15;
const DOUBLE_CLICK_ZOOM = 2.5;

export function useImageZoomPan() {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(
    null,
  );

  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const onWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * (e.deltaY < 0 ? ZOOM_FACTOR : 1 / ZOOM_FACTOR)));
      setZoom(next);
      if (next === 1) setPan({ x: 0, y: 0 });
    },
    [zoom],
  );

  const startDrag = useCallback(
    (clientX: number, clientY: number) => {
      if (zoom === 1) return;
      dragRef.current = { startX: clientX, startY: clientY, panX: pan.x, panY: pan.y };
    },
    [zoom, pan.x, pan.y],
  );

  const moveDrag = useCallback((clientX: number, clientY: number) => {
    const drag = dragRef.current;
    if (!drag) return;
    setPan({ x: drag.panX + (clientX - drag.startX), y: drag.panY + (clientY - drag.startY) });
  }, []);

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (zoom === 1) return;
      e.preventDefault();
      startDrag(e.clientX, e.clientY);
    },
    [zoom, startDrag],
  );

  const onMouseMove = useCallback(
    (e: React.MouseEvent) => {
      moveDrag(e.clientX, e.clientY);
    },
    [moveDrag],
  );

  const endDrag = useCallback(() => {
    dragRef.current = null;
  }, []);

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (zoom === 1 || e.touches.length !== 1) return;
      startDrag(e.touches[0].clientX, e.touches[0].clientY);
    },
    [zoom, startDrag],
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (!dragRef.current || e.touches.length !== 1) return;
      e.preventDefault();
      moveDrag(e.touches[0].clientX, e.touches[0].clientY);
    },
    [moveDrag],
  );

  const onDoubleClick = useCallback(() => {
    if (zoom > 1) resetView();
    else setZoom(DOUBLE_CLICK_ZOOM);
  }, [zoom, resetView]);

  const zoomIn = useCallback(() => {
    setZoom((z) => {
      const next = Math.min(MAX_ZOOM, z * ZOOM_FACTOR);
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const zoomOut = useCallback(() => {
    setZoom((z) => {
      const next = Math.max(MIN_ZOOM, z / ZOOM_FACTOR);
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const transformStyle =
    zoom !== 1 || pan.x !== 0 || pan.y !== 0
      ? { transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }
      : undefined;

  return {
    zoom,
    resetView,
    zoomIn,
    zoomOut,
    onWheel,
    onMouseDown,
    onMouseMove,
    onMouseUp: endDrag,
    onMouseLeave: endDrag,
    onTouchStart,
    onTouchMove,
    onTouchEnd: endDrag,
    onTouchCancel: endDrag,
    onDoubleClick,
    transformStyle,
    stageCursor: zoom > 1 ? 'grab' : 'zoom-in',
  };
}
