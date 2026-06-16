import { useCallback, useEffect, useRef } from 'react';
import { docToContainer, type ViewTransform } from '../../editor/compositor';
import type { Rgba } from '../../editor/color';
import type { SelectionRect } from '../../editor/selection';
import { fontSizeFromTextBoxHeight } from '../../editor/tools';

export interface TextEditSession {
  rect: SelectionRect;
  text: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
}

type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

const MIN_W = 24;
const MIN_H = 16;

function applyHandleDrag(
  handle: Handle,
  start: SelectionRect,
  dx: number,
  dy: number,
  docWidth: number,
  docHeight: number,
): SelectionRect {
  let { x, y, w, h } = start;

  if (handle === 'move') {
    x += dx;
    y += dy;
  } else {
    if (handle === 'e' || handle === 'ne' || handle === 'se') w += dx;
    if (handle === 'w' || handle === 'nw' || handle === 'sw') {
      const nextW = w - dx;
      if (nextW >= MIN_W) {
        x += dx;
        w = nextW;
      } else {
        x += w - MIN_W;
        w = MIN_W;
      }
    }
    if (handle === 's' || handle === 'sw' || handle === 'se') h += dy;
    if (handle === 'n' || handle === 'nw' || handle === 'ne') {
      const nextH = h - dy;
      if (nextH >= MIN_H) {
        y += dy;
        h = nextH;
      } else {
        y += h - MIN_H;
        h = MIN_H;
      }
    }
    w = Math.max(MIN_W, w);
    h = Math.max(MIN_H, h);
  }

  x = Math.max(0, Math.min(docWidth - MIN_W, x));
  y = Math.max(0, Math.min(docHeight - MIN_H, y));
  w = Math.max(MIN_W, Math.min(w, docWidth - x));
  h = Math.max(MIN_H, Math.min(h, docHeight - y));

  return { x, y, w, h };
}

function heightChanges(handle: Handle): boolean {
  return handle === 'n' || handle === 's' || handle === 'nw' || handle === 'ne' || handle === 'sw' || handle === 'se';
}

interface Props {
  session: TextEditSession;
  vt: ViewTransform;
  containerWidth: number;
  containerHeight: number;
  docWidth: number;
  docHeight: number;
  color: Rgba;
  onChange: (session: TextEditSession) => void;
  onConfirm: () => void;
  onCancel: () => void;
  touchHandles?: boolean;
}

const HANDLES: { id: Handle; className: string; title: string }[] = [
  { id: 'nw', className: 'editor-text-edit-handle-nw', title: 'Resize top-left' },
  { id: 'n', className: 'editor-text-edit-handle-n', title: 'Resize top' },
  { id: 'ne', className: 'editor-text-edit-handle-ne', title: 'Resize top-right' },
  { id: 'e', className: 'editor-text-edit-handle-e', title: 'Resize right' },
  { id: 'se', className: 'editor-text-edit-handle-se', title: 'Resize bottom-right' },
  { id: 's', className: 'editor-text-edit-handle-s', title: 'Resize bottom' },
  { id: 'sw', className: 'editor-text-edit-handle-sw', title: 'Resize bottom-left' },
  { id: 'w', className: 'editor-text-edit-handle-w', title: 'Resize left' },
];

export default function TextEditOverlay({
  session,
  vt,
  containerWidth,
  containerHeight,
  docWidth,
  docHeight,
  color,
  onChange,
  onConfirm,
  onCancel,
  touchHandles = false,
}: Props) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dragRef = useRef<{
    handle: Handle;
    startClientX: number;
    startClientY: number;
    startRect: SelectionRect;
    startFontSize: number;
  } | null>(null);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  const updateFromDrag = useCallback(
    (clientX: number, clientY: number) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = (clientX - drag.startClientX) / vt.zoom;
      const dy = (clientY - drag.startClientY) / vt.zoom;
      const rect = applyHandleDrag(drag.handle, drag.startRect, dx, dy, docWidth, docHeight);
      const next: TextEditSession = { ...session, rect };
      if (heightChanges(drag.handle) && rect.h !== drag.startRect.h) {
        next.fontSize = fontSizeFromTextBoxHeight(rect.h);
      }
      onChange(next);
    },
    [docWidth, docHeight, onChange, session, vt.zoom],
  );

  const onHandlePointerDown = (handle: Handle) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startRect: { ...session.rect },
      startFontSize: session.fontSize,
    };
  };

  const onHandlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    updateFromDrag(e.clientX, e.clientY);
  };

  const onHandlePointerUp = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    dragRef.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const pos = docToContainer(vt, session.rect.x, session.rect.y, containerWidth, containerHeight, docWidth, docHeight);
  const boxWidth = session.rect.w * vt.zoom;
  const boxHeight = session.rect.h * vt.zoom;
  const textColor = `rgba(${color.r},${color.g},${color.b},${color.a / 255})`;

  return (
    <div
      className={`editor-text-edit-overlay${touchHandles ? ' editor-text-edit-overlay--touch' : ''}`}
      style={{ left: pos.x, top: pos.y, width: boxWidth }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="editor-text-edit-frame"
        style={{ height: boxHeight }}
        onPointerMove={onHandlePointerMove}
        onPointerUp={onHandlePointerUp}
        onPointerCancel={onHandlePointerUp}
      >
        <div
          className="editor-text-edit-move-handle"
          title="Move"
          onPointerDown={onHandlePointerDown('move')}
        />
        {HANDLES.map(({ id, className, title }) => (
          <div
            key={id}
            className={`editor-text-edit-handle ${className}`}
            title={title}
            onPointerDown={onHandlePointerDown(id)}
          />
        ))}
        <textarea
          ref={textareaRef}
          className="editor-text-edit-input"
          value={session.text}
          placeholder="Type text…"
          style={{
            fontSize: Math.max(touchHandles ? 16 : 8, session.fontSize * vt.zoom),
            fontWeight: session.bold ? 'bold' : 'normal',
            fontStyle: session.italic ? 'italic' : 'normal',
            color: textColor,
          }}
          onChange={(e) => onChange({ ...session, text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              e.stopPropagation();
              onConfirm();
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onCancel();
            }
          }}
        />
      </div>
      <div className="editor-text-edit-toolbar">
        <label className="editor-text-edit-size">
          Size
          <input
            type="number"
            min={8}
            max={512}
            value={session.fontSize}
            onChange={(e) => onChange({ ...session, fontSize: Number(e.target.value) })}
          />
        </label>
        <button
          type="button"
          className={`editor-text-edit-toggle ${session.bold ? 'active' : ''}`}
          title="Bold"
          onClick={() => onChange({ ...session, bold: !session.bold })}
        >
          B
        </button>
        <button
          type="button"
          className={`editor-text-edit-toggle ${session.italic ? 'active' : ''}`}
          title="Italic"
          onClick={() => onChange({ ...session, italic: !session.italic })}
        >
          I
        </button>
        <span className="editor-text-edit-spacer" />
        <button type="button" className="button-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="button-primary" onClick={onConfirm}>
          Apply
        </button>
      </div>
    </div>
  );
};
