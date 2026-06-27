import { useCallback, useEffect, useRef, useState } from 'react';
import { openAssistantOverlay } from '../../../navigation/assistantOverlayRef';
import {
  clampAssistantFabPosition,
  loadAssistantFabPosition,
  saveAssistantFabPosition,
  type AssistantFabPosition,
} from '../../../shared/assistantFabPrefs';

interface Props {
  hidden?: boolean;
}

const FAB_SIZE = 52;
const DRAG_THRESHOLD = 8;

function AssistantFabIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path
        d="M12 3l1.4 4.3H18l-3.6 2.6 1.4 4.3L12 11.6 8.2 14.2l1.4-4.3L6 7.3h4.6L12 3z"
        fill="currentColor"
        opacity="0.9"
      />
      <path
        d="M19 14.5a2.5 2.5 0 0 1 0 5H17v1.5a1 1 0 0 1-2 0V19.5h-1a2.5 2.5 0 0 1 0-5h1v-1.5a1 1 0 0 1 2 0v1.5h2z"
        fill="currentColor"
        opacity="0.75"
      />
    </svg>
  );
}

export default function AssistantFab({ hidden }: Props) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<AssistantFabPosition | null>(() => loadAssistantFabPosition());
  const [dragging, setDragging] = useState(false);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const clampPosition = useCallback((next: AssistantFabPosition) => {
    return clampAssistantFabPosition(next, FAB_SIZE);
  }, []);

  useEffect(() => {
    if (!position) return;
    const handleResize = () => {
      setPosition((current) => (current ? clampPosition(current) : current));
    };
    window.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
    };
  }, [position, clampPosition]);

  const beginDrag = useCallback(
    (clientX: number, clientY: number, pointerId: number) => {
      const button = buttonRef.current;
      if (!button) return;

      const rect = button.getBoundingClientRect();
      const origin = position ?? { x: rect.left, y: rect.top };

      dragRef.current = {
        pointerId,
        startX: clientX,
        startY: clientY,
        originX: origin.x,
        originY: origin.y,
        moved: false,
      };
    },
    [position],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    beginDrag(e.clientX, e.clientY, e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;

    drag.moved = true;
    if (!dragging) setDragging(true);

    const next = clampPosition({
      x: drag.originX + dx,
      y: drag.originY + dy,
    });
    setPosition(next);
  };

  const endDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    e.currentTarget.releasePointerCapture(e.pointerId);
    dragRef.current = null;
    setDragging(false);

    if (drag.moved) {
      const button = buttonRef.current;
      if (button) {
        const rect = button.getBoundingClientRect();
        const finalPosition = clampPosition({ x: rect.left, y: rect.top });
        setPosition(finalPosition);
        saveAssistantFabPosition(finalPosition);
      }
      return;
    }

    openAssistantOverlay();
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    dragRef.current = null;
    setDragging(false);
  };

  if (hidden) return null;

  const positioned = position !== null;
  const className = [
    'assistant-fab',
    positioned ? 'assistant-fab--positioned' : '',
    dragging ? 'assistant-fab--dragging' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      ref={buttonRef}
      type="button"
      className={className}
      style={positioned ? { left: position.x, top: position.y } : undefined}
      aria-label="Open Library Assistant (Ctrl+/)"
      aria-grabbed={dragging}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={handlePointerCancel}
    >
      <AssistantFabIcon />
    </button>
  );
}
