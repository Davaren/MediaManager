import { useCallback, useEffect, useRef } from 'react';
import { screenToDoc, type ViewTransform } from '../../editor/compositor';
import { drawRuler, RULER_SIZE, type EditorGuide } from '../../editor/viewOverlay';

interface Props {
  vt: ViewTransform;
  containerW: number;
  containerH: number;
  docW: number;
  docH: number;
  cursorDocPos: { x: number; y: number } | null;
  addGuide: (axis: 'x' | 'y', position: number) => string;
  moveGuide: (id: string, position: number) => void;
  removeGuide: (id: string) => void;
}

export default function EditorRulers({
  vt,
  containerW,
  containerH,
  docW,
  docH,
  cursorDocPos,
  addGuide,
  moveGuide,
  removeGuide,
}: Props) {
  const topRef = useRef<HTMLCanvasElement>(null);
  const leftRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ id: string; axis: 'x' | 'y' } | null>(null);

  const paint = useCallback(() => {
    const top = topRef.current;
    const left = leftRef.current;
    if (!top || !left || containerW <= 0) return;

    top.width = containerW;
    top.height = RULER_SIZE;
    left.width = RULER_SIZE;
    left.height = containerH;

    drawRuler(
      top.getContext('2d')!,
      'x',
      containerW,
      vt,
      containerW,
      containerH,
      docW,
      docH,
      cursorDocPos?.x ?? null,
    );
    drawRuler(
      left.getContext('2d')!,
      'y',
      containerH,
      vt,
      containerW,
      containerH,
      docW,
      docH,
      cursorDocPos?.y ?? null,
    );
  }, [vt, containerW, containerH, docW, docH, cursorDocPos]);

  useEffect(() => {
    paint();
  }, [paint]);

  const canvasWrap = () => topRef.current?.parentElement?.querySelector('.editor-canvas-wrap');

  const docFromRulerEvent = (axis: 'x' | 'y', clientX: number, clientY: number): number => {
    const wrap = canvasWrap();
    if (!wrap) return 0;
    const rect = wrap.getBoundingClientRect();
    const { x, y } = screenToDoc(vt, clientX, clientY, rect, docW, docH);
    const pos = axis === 'x' ? x : y;
    return Math.max(0, Math.min(axis === 'x' ? docW : docH, pos));
  };

  const onTopPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const pos = docFromRulerEvent('x', e.clientX, e.clientY);
    const id = addGuide('x', pos);
    dragRef.current = { id, axis: 'x' };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onLeftPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const pos = docFromRulerEvent('y', e.clientX, e.clientY);
    const id = addGuide('y', pos);
    dragRef.current = { id, axis: 'y' };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onRulerPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    moveGuide(drag.id, docFromRulerEvent(drag.axis, e.clientX, e.clientY));
  };

  const onRulerPointerUp = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const topRect = topRef.current?.getBoundingClientRect();
    const leftRect = leftRef.current?.getBoundingClientRect();
    if (
      (drag.axis === 'x' && topRect && e.clientY <= topRect.bottom) ||
      (drag.axis === 'y' && leftRect && e.clientX <= leftRect.right)
    ) {
      removeGuide(drag.id);
    } else {
      moveGuide(drag.id, docFromRulerEvent(drag.axis, e.clientX, e.clientY));
    }
    dragRef.current = null;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  return (
    <>
      <div className="editor-ruler-corner" aria-hidden />
      <canvas
        ref={topRef}
        className="editor-ruler editor-ruler-top"
        onPointerDown={onTopPointerDown}
        onPointerMove={onRulerPointerMove}
        onPointerUp={onRulerPointerUp}
        aria-label="Horizontal ruler — drag to add vertical guide"
      />
      <canvas
        ref={leftRef}
        className="editor-ruler editor-ruler-left"
        onPointerDown={onLeftPointerDown}
        onPointerMove={onRulerPointerMove}
        onPointerUp={onRulerPointerUp}
        aria-label="Vertical ruler — drag to add horizontal guide"
      />
    </>
  );
}

export { RULER_SIZE };
