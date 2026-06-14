import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { EditorPanelId } from '../shared/layoutPrefs';
import { updateLayoutPrefs } from '../shared/layoutPrefs';
import ResizeHandle from './ResizeHandle';

export interface StackPanelDef {
  id: EditorPanelId;
  title: string;
  actions?: ReactNode;
  minHeight?: number;
  content: ReactNode;
}

interface Props {
  panels: StackPanelDef[];
  order: EditorPanelId[];
  heights: Partial<Record<EditorPanelId, number>>;
  onOrderChange: (order: EditorPanelId[]) => void;
  onHeightsChange: (heights: Partial<Record<EditorPanelId, number>>) => void;
}

export default function ResizablePanelStack({
  panels,
  order,
  heights,
  onOrderChange,
  onHeightsChange,
}: Props) {
  const [dragId, setDragId] = useState<EditorPanelId | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: EditorPanelId; after: boolean } | null>(null);
  const resizeRef = useRef<{ id: EditorPanelId; startY: number; startH: number } | null>(null);
  const heightsRef = useRef(heights);
  const panelsRef = useRef(panels);
  heightsRef.current = heights;
  panelsRef.current = panels;

  const panelMap = new Map(panels.map((p) => [p.id, p]));

  const reorder = useCallback(
    (from: EditorPanelId, to: EditorPanelId, after: boolean) => {
      if (from === to) return;
      const next = order.filter((id) => id !== from);
      const targetIndex = next.indexOf(to);
      if (targetIndex === -1) return;
      next.splice(after ? targetIndex + 1 : targetIndex, 0, from);
      onOrderChange(next);
      updateLayoutPrefs({ editorPanelOrder: next });
    },
    [order, onOrderChange],
  );

  const onDragStart = (id: EditorPanelId, e: React.DragEvent) => {
    setDragId(id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
  };

  const onDragOver = (id: EditorPanelId, e: React.DragEvent) => {
    e.preventDefault();
    if (!dragId || dragId === id) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    setDropTarget({ id, after });
  };

  const onDrop = (id: EditorPanelId, e: React.DragEvent) => {
    e.preventDefault();
    const from = e.dataTransfer.getData('text/plain') as EditorPanelId;
    if (!from || from === id) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    reorder(from, id, after);
    setDragId(null);
    setDropTarget(null);
  };

  const onDragEnd = () => {
    setDragId(null);
    setDropTarget(null);
  };

  const startResize = (id: EditorPanelId, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const slot = (e.currentTarget as HTMLElement).closest('.resizable-panel-slot') as HTMLElement | null;
    const current = heights[id] ?? slot?.getBoundingClientRect().height ?? 160;
    resizeRef.current = { id, startY: e.clientY, startH: current };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const state = resizeRef.current;
      if (!state) return;
      const def = panelsRef.current.find((p) => p.id === state.id);
      const minH = def?.minHeight ?? 80;
      const nextH = Math.min(600, Math.max(minH, state.startH + (e.clientY - state.startY)));
      const next = { ...heightsRef.current, [state.id]: nextH };
      heightsRef.current = next;
      onHeightsChange(next);
    };
    const onUp = () => {
      if (!resizeRef.current) return;
      updateLayoutPrefs({ editorPanelHeights: heightsRef.current });
      resizeRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [onHeightsChange]);

  return (
    <div className="resizable-panel-stack">
      {order.map((id) => {
        const panel = panelMap.get(id);
        if (!panel) return null;
        const height = heights[id];
        const isDropBefore = dropTarget?.id === id && !dropTarget.after;
        const isDropAfter = dropTarget?.id === id && dropTarget.after;
        const isDragging = dragId === id;

        return (
          <div
            key={id}
            className={[
              'editor-panel',
              'resizable-panel-slot',
              isDragging ? 'is-dragging' : '',
              isDropBefore ? 'drop-before' : '',
              isDropAfter ? 'drop-after' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={height ? { flex: `0 0 ${height}px`, minHeight: panel.minHeight ?? 80 } : undefined}
            onDragOver={(e) => onDragOver(id, e)}
            onDrop={(e) => onDrop(id, e)}
          >
            <div className="editor-panel-header">
              <button
                type="button"
                className="panel-drag-handle"
                draggable
                title="Drag to reorder"
                aria-label={`Move ${panel.title} panel`}
                onDragStart={(e) => onDragStart(id, e)}
                onDragEnd={onDragEnd}
              >
                ⠿
              </button>
              <span className="panel-title">{panel.title}</span>
              {panel.actions && <span className="editor-panel-actions">{panel.actions}</span>}
            </div>
            <div className="resizable-panel-body">{panel.content}</div>
            <ResizeHandle
              axis="vertical"
              edge="end"
              label={`Resize ${panel.title} panel`}
              onPointerDown={(e) => startResize(id, e)}
            />
          </div>
        );
      })}
    </div>
  );
}
