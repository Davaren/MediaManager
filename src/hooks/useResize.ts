import { useCallback, useEffect, useRef, useState } from 'react';

interface Options {
  initial: number;
  min: number;
  max?: number;
  axis: 'horizontal' | 'vertical';
  /** When true, moving the pointer toward smaller coordinates increases size. */
  invert?: boolean;
  onCommit?: (value: number) => void;
}

export function useResize({ initial, min, max, axis, invert = false, onCommit }: Options) {
  const [size, setSize] = useState(initial);
  const dragging = useRef(false);
  const start = useRef({ pointer: 0, size: 0 });

  useEffect(() => {
    setSize(initial);
  }, [initial]);

  useEffect(() => {
    return () => {
      document.body.classList.remove('is-resizing');
      document.body.style.removeProperty('cursor');
    };
  }, []);

  const endDrag = useCallback(() => {
    if (!dragging.current) return;
    dragging.current = false;
    document.body.classList.remove('is-resizing');
    document.body.style.removeProperty('cursor');
    setSize((current) => {
      onCommit?.(current);
      return current;
    });
  }, [onCommit]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragging.current) return;
      const pointer = axis === 'horizontal' ? e.clientX : e.clientY;
      const delta = pointer - start.current.pointer;
      const signed = invert ? -delta : delta;
      setSize(clamp(start.current.size + signed, min, max ?? Number.MAX_SAFE_INTEGER));
    };
    const onUp = () => endDrag();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [axis, invert, min, max, endDrag]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragging.current = true;
      document.body.classList.add('is-resizing');
      document.body.style.cursor = axis === 'horizontal' ? 'col-resize' : 'row-resize';
      start.current = {
        pointer: axis === 'horizontal' ? e.clientX : e.clientY,
        size,
      };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    [axis, size],
  );

  return { size, setSize, onPointerDown };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
