import type { EditorSession } from './useEditorSession';

const GRID_SIZES = [10, 20, 50, 100];

interface Props {
  session: EditorSession;
  compact?: boolean;
}

export default function EditorViewControls({ session, compact = false }: Props) {
  const {
    showGrid,
    setShowGrid,
    showRulers,
    setShowRulers,
    gridSize,
    setGridSize,
    snapToGrid,
    setSnapToGrid,
    clearGuides,
    guides,
    touchPrimary,
  } = session;

  const cycleGridSize = () => {
    const idx = GRID_SIZES.indexOf(gridSize);
    setGridSize(GRID_SIZES[(idx + 1) % GRID_SIZES.length]);
  };

  if (compact) {
    return (
      <div className="editor-view-controls editor-view-controls--compact">
        <label className="editor-view-toggle">
          <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
          Grid
        </label>
        {!touchPrimary && (
          <label className="editor-view-toggle">
            <input type="checkbox" checked={showRulers} onChange={(e) => setShowRulers(e.target.checked)} />
            Rulers
          </label>
        )}
        <label className="editor-view-toggle">
          <input type="checkbox" checked={snapToGrid} onChange={(e) => setSnapToGrid(e.target.checked)} />
          Snap
        </label>
        <button type="button" className="button-secondary" onClick={cycleGridSize}>
          Grid {gridSize}px
        </button>
        {guides.length > 0 && (
          <button type="button" className="button-secondary" onClick={clearGuides}>
            Clear guides
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="editor-view-controls">
      <button
        type="button"
        className={`editor-view-chip${showGrid ? ' active' : ''}`}
        onClick={() => setShowGrid(!showGrid)}
        title="Toggle grid (')"
      >
        Grid
      </button>
      {!touchPrimary && (
        <button
          type="button"
          className={`editor-view-chip${showRulers ? ' active' : ''}`}
          onClick={() => setShowRulers(!showRulers)}
          title="Toggle rulers (Shift+R)"
        >
          Rulers
        </button>
      )}
      <button
        type="button"
        className={`editor-view-chip${snapToGrid ? ' active' : ''}`}
        onClick={() => setSnapToGrid(!snapToGrid)}
        title="Snap guides to grid"
      >
        Snap
      </button>
      <button type="button" className="editor-view-chip" onClick={cycleGridSize} title="Cycle grid spacing">
        {gridSize}px
      </button>
      {guides.length > 0 && (
        <button type="button" className="editor-view-chip" onClick={clearGuides}>
          Clear guides ({guides.length})
        </button>
      )}
    </div>
  );
}
