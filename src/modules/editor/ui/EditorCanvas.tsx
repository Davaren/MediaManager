import type { EditorSession } from './useEditorSession';
import EditorRulers from './EditorRulers';
import TextEditOverlay from './TextEditOverlay';

interface Props {
  session: EditorSession;
  showZoomBar?: boolean;
  showStatusBar?: boolean;
  touchHandles?: boolean;
}

export default function EditorCanvas({ session, showZoomBar = true, showStatusBar = false, touchHandles = false }: Props) {
  const {
    canvasRef,
    containerRef,
    vt,
    textSession,
    containerSize,
    primary,
    doc,
    activeTool,
    cursorDocPos,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleDoubleClick,
    handleWheel,
    setTextSession,
    confirmTextPlacement,
    zoomIn,
    zoomOut,
    fitToView,
    zoom100,
    showRulers,
    addGuide,
    moveGuide,
    removeGuide,
    touchPrimary,
  } = session;

  const withRulers = showRulers && !touchPrimary;

  return (
    <div className={`editor-canvas-stage${withRulers ? ' with-rulers' : ''}`}>
      {withRulers && doc && containerSize.w > 0 && (
        <EditorRulers
          vt={vt}
          containerW={containerSize.w}
          containerH={containerSize.h}
          docW={doc.width}
          docH={doc.height}
          cursorDocPos={cursorDocPos}
          addGuide={addGuide}
          moveGuide={moveGuide}
          removeGuide={removeGuide}
        />
      )}
      <div
        ref={containerRef}
        className="editor-canvas-wrap"
        onWheel={handleWheel}
      >
        <canvas
          ref={canvasRef}
          className="editor-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onDoubleClick={handleDoubleClick}
          onPointerLeave={(e) => {
            if (e.buttons !== 0) return;
            handlePointerUp(e);
          }}
        />
        {textSession && doc && containerSize.w > 0 && (
          <TextEditOverlay
            session={textSession}
            vt={vt}
            containerWidth={containerSize.w}
            containerHeight={containerSize.h}
            docWidth={doc.width}
            docHeight={doc.height}
            color={primary}
            onChange={setTextSession}
            onConfirm={confirmTextPlacement}
            onCancel={() => setTextSession(null)}
            touchHandles={touchHandles}
          />
        )}
        {showZoomBar && (
          <div className="editor-zoom-pill">
            <button type="button" className="editor-zoom-btn" onClick={zoomOut} aria-label="Zoom out">
              −
            </button>
            <span className="editor-zoom-label">{Math.round(vt.zoom * 100)}%</span>
            <button type="button" className="editor-zoom-btn" onClick={zoomIn} aria-label="Zoom in">
              +
            </button>
            <button type="button" className="editor-zoom-btn" onClick={fitToView}>
              Fit
            </button>
            <button type="button" className="editor-zoom-btn" onClick={zoom100}>
              100%
            </button>
          </div>
        )}
        {showStatusBar && doc && (
          <div className="editor-status-bar">
            <span>{doc.width} × {doc.height}</span>
            <span>{doc.activeLayer?.meta.name ?? '—'}</span>
            {cursorDocPos && <span>{cursorDocPos.x}, {cursorDocPos.y}</span>}
            <span>{Math.round(vt.zoom * 100)}%</span>
          </div>
        )}
        {activeTool === 'clone' && (
          <div className="editor-canvas-hint">
            {session.touchPrimary ? 'Long-press to set clone source' : 'Alt+click to set clone source'}
          </div>
        )}
        {session.guides.length > 0 && (
          <div className="editor-canvas-hint editor-canvas-hint--guides">
            Double-click guide to remove · Alt+drag to move
          </div>
        )}
      </div>
    </div>
  );
}
