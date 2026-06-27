import { useState } from 'react';
import { TOOL_LABELS } from '../engine/tools';
import type { ToolId } from '../engine/tools/types';
import type { AdjustmentType } from '../engine/filters/adjustments';
import type { EffectType } from '../engine/filters/effects';
import ActionSheet from '../../../components/ui/ActionSheet';
import ColorsPanel from './ColorsPanel';
import ExportDialog from './ExportDialog';
import HistoryPanel from './HistoryPanel';
import LayersPanel, { LayersPanelActions } from './LayersPanel';
import ToolOptionsBar from './ToolOptionsBar';
import EditorCanvas from './EditorCanvas';
import EditorViewControls from './EditorViewControls';
import AdjustmentDialog from './dialogs/AdjustmentDialog';
import EffectParamsDialog, { EffectsList } from './dialogs/EffectParamsDialog';
import ResizeDialog, { type ResizeMode } from './dialogs/ResizeDialog';
import { IconBack, IconEye, IconRedo, IconUndo, ToolIcon } from './icons/EditorIcons';
import {
  MOBILE_HIDDEN_TOOLS,
  MOBILE_TAB_LABELS,
  MOBILE_TAB_TOOLS,
  type MobileEditorTab,
} from './mobileToolGroups';
import type { EditorSession } from './useEditorSession';
import { api } from '../../../api';
import { confirmAsync } from '../../../lib/globalFeedback';

interface Props {
  session: EditorSession;
  onSaved: () => void;
}

export default function MobileEditorLayout({ session, onSaved }: Props) {
  const [activeTab, setActiveTab] = useState<MobileEditorTab>('paint');
  const [colorsOpen, setColorsOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [effectsOpen, setEffectsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [resizeDialog, setResizeDialog] = useState<ResizeMode | null>(null);
  const [adjustDialog, setAdjustDialog] = useState<AdjustmentType | null>(null);
  const [effectDialog, setEffectDialog] = useState<EffectType | null>(null);

  const {
    photo,
    documentName,
    saving,
    activeTool,
    setActiveTool,
    toolOptions,
    setToolOptions,
    primary,
    setPrimary,
    secondary,
    setSecondary,
    history,
    historyTick,
    layerTick,
    showExport,
    setShowExport,
    doc,
    bumpLayers,
    commitHistory,
    undo,
    redo,
    handleClose,
    handleSave,
    applyAdjustment,
    applyEffect,
    applyCrop,
    rotate90,
    flip,
    resizeImage,
    resizeCanvas,
    flatten,
    jumpToHistory,
    comparingOriginal,
    setComparingOriginal,
    isStandaloneDoc,
    touchPrimary,
  } = session;

  if (!doc) return null;

  const tabTools = activeTab === 'select' || activeTab === 'paint' || activeTab === 'shape'
    ? MOBILE_TAB_TOOLS[activeTab].filter((t) => !MOBILE_HIDDEN_TOOLS.includes(t))
    : [];

  const selectTool = (id: ToolId) => {
    setActiveTool(id);
    if (id === 'picker') setColorsOpen(true);
  };

  const handleRevert = async () => {
    if (isStandaloneDoc) return;
    if (!(await confirmAsync({ message: 'Revert all edits? Original file will be shown.', destructive: true }))) return;
    await api.revertEdits(photo.id);
    onSaved();
    void handleClose();
  };

  return (
    <>
      <header className="mobile-editor-header">
        <button type="button" className="editor-header-btn" onClick={() => void handleClose()} aria-label="Back">
          <IconBack size={20} />
        </button>
        <span className="mobile-editor-title">{documentName}</span>
        <div className="mobile-editor-header-actions">
          <button
            type="button"
            className="editor-header-btn"
            disabled={!history.canUndo}
            onClick={undo}
            aria-label="Undo"
          >
            <IconUndo size={18} />
          </button>
          <button
            type="button"
            className="editor-header-btn"
            disabled={!history.canRedo}
            onClick={redo}
            aria-label="Redo"
          >
            <IconRedo size={18} />
          </button>
          <button
            type="button"
            className={`editor-header-btn${comparingOriginal ? ' active' : ''}`}
            aria-label="Compare original"
            onPointerDown={() => setComparingOriginal(true)}
            onPointerUp={() => setComparingOriginal(false)}
            onPointerLeave={() => setComparingOriginal(false)}
            onPointerCancel={() => setComparingOriginal(false)}
          >
            <IconEye size={18} />
          </button>
          <button type="button" className="button-primary" disabled={saving} onClick={() => void handleSave()}>
            {saving ? '…' : 'Save'}
          </button>
        </div>
      </header>

      <div className="mobile-editor-stage">
        <EditorCanvas session={session} showZoomBar={false} touchHandles />
      </div>

      <ToolOptionsBar
        tool={activeTool}
        options={toolOptions}
        onChange={setToolOptions}
        variant="mobile"
        onApplyCrop={applyCrop}
        touchPrimary={touchPrimary}
      />

      <EditorViewControls session={session} compact />

      {(activeTab === 'select' || activeTab === 'paint' || activeTab === 'shape') && (
        <div className="mobile-editor-tool-strip" role="toolbar">
          {activeTab === 'paint' && (
            <button
              type="button"
              className="mobile-editor-color-chip"
              style={{ background: `rgba(${primary.r},${primary.g},${primary.b},${primary.a / 255})` }}
              onClick={() => setColorsOpen(true)}
              aria-label="Colors"
            />
          )}
          {tabTools.map((id) => (
            <button
              key={id}
              type="button"
              className={`mobile-editor-tool-btn${activeTool === id ? ' active' : ''}`}
              title={TOOL_LABELS[id]}
              onClick={() => selectTool(id)}
            >
              <ToolIcon tool={id} size={22} />
            </button>
          ))}
        </div>
      )}

      {activeTab === 'image' && (
        <div className="mobile-editor-image-actions">
          <button type="button" className="button-secondary" onClick={() => rotate90(true)}>Rotate CW</button>
          <button type="button" className="button-secondary" onClick={() => rotate90(false)}>Rotate CCW</button>
          <button type="button" className="button-secondary" onClick={() => flip(true)}>Flip H</button>
          <button type="button" className="button-secondary" onClick={() => flip(false)}>Flip V</button>
          <button type="button" className="button-secondary" onClick={() => { setActiveTool('crop'); }}>Crop</button>
          <button type="button" className="button-secondary" onClick={() => setResizeDialog('image')}>Resize</button>
          <button type="button" className="button-secondary" onClick={() => setAdjustDialog('brightness-contrast')}>Adjust</button>
          <button type="button" className="button-secondary" onClick={flatten}>Flatten</button>
        </div>
      )}

      <nav className="mobile-editor-tabs" aria-label="Editor sections">
        {(Object.keys(MOBILE_TAB_LABELS) as MobileEditorTab[]).map((tab) => (
          <button
            key={tab}
            type="button"
            className={`mobile-editor-tab${activeTab === tab ? ' active' : ''}`}
            onClick={() => {
              setActiveTab(tab);
              if (tab === 'more') setMoreOpen(true);
            }}
          >
            {MOBILE_TAB_LABELS[tab]}
          </button>
        ))}
      </nav>

      <ActionSheet open={colorsOpen} onClose={() => setColorsOpen(false)} title="Colors">
        <ColorsPanel
          primary={primary}
          secondary={secondary}
          onPrimaryChange={setPrimary}
          onSecondaryChange={setSecondary}
          onSwap={() => {
            setPrimary(secondary);
            setSecondary(primary);
          }}
        />
      </ActionSheet>

      <ActionSheet open={layersOpen} onClose={() => setLayersOpen(false)} title="Layers">
        <LayersPanelActions
          doc={doc}
          onChange={() => {
            bumpLayers();
            commitHistory('Layer change');
          }}
        />
        <LayersPanel
          doc={doc}
          tick={layerTick}
          onChange={() => {
            bumpLayers();
            commitHistory('Layer change');
          }}
        />
      </ActionSheet>

      <ActionSheet open={historyOpen} onClose={() => setHistoryOpen(false)} title="History">
        <HistoryPanel items={history.items} tick={historyTick} onJump={jumpToHistory} />
      </ActionSheet>

      <ActionSheet open={effectsOpen} onClose={() => setEffectsOpen(false)} title="Effects">
        <EffectsList onSelect={(type) => { setEffectsOpen(false); setEffectDialog(type); }} />
      </ActionSheet>

      <ActionSheet open={moreOpen} onClose={() => setMoreOpen(false)} title="More">
        <div className="mobile-editor-more-list">
          <button type="button" onClick={() => { setMoreOpen(false); setLayersOpen(true); }}>Layers</button>
          <button type="button" onClick={() => { setMoreOpen(false); setHistoryOpen(true); }}>History</button>
          <button type="button" onClick={() => { setMoreOpen(false); setEffectsOpen(true); }}>Effects</button>
          <button type="button" onClick={() => { setMoreOpen(false); setAdjustDialog('auto-level'); }}>Auto Level</button>
          <button type="button" onClick={() => { setMoreOpen(false); setAdjustDialog('levels'); }}>Levels</button>
          <button type="button" onClick={() => { setMoreOpen(false); setShowExport(true); }}>Export</button>
          <button type="button" onClick={() => { setMoreOpen(false); session.setShowGrid(!session.showGrid); }}>
            {session.showGrid ? 'Hide grid' : 'Show grid'}
          </button>
          <button type="button" onClick={() => { setMoreOpen(false); session.setSnapToGrid(!session.snapToGrid); }}>
            {session.snapToGrid ? 'Disable snap' : 'Snap to grid'}
          </button>
          {session.guides.length > 0 && (
            <button type="button" onClick={() => { setMoreOpen(false); session.clearGuides(); }}>Clear guides</button>
          )}
          {!isStandaloneDoc && (
            <button type="button" className="danger" onClick={() => void handleRevert()}>Revert edits</button>
          )}
        </div>
      </ActionSheet>

      {showExport && (
        <ExportDialog
          photo={{ ...photo, name: documentName }}
          doc={doc}
          standalone={isStandaloneDoc}
          onClose={() => setShowExport(false)}
          onExported={onSaved}
        />
      )}

      {resizeDialog && (
        <ResizeDialog
          open
          mode={resizeDialog}
          width={doc.width}
          height={doc.height}
          onClose={() => setResizeDialog(null)}
          onApply={(w, h) => (resizeDialog === 'image' ? resizeImage(w, h) : resizeCanvas(w, h))}
        />
      )}

      {adjustDialog && (
        <AdjustmentDialog
          open
          type={adjustDialog}
          onClose={() => setAdjustDialog(null)}
          onApply={applyAdjustment}
        />
      )}

      {effectDialog && (
        <EffectParamsDialog
          open
          effectType={effectDialog}
          onClose={() => setEffectDialog(null)}
          onApply={(type, params, label) => void applyEffect(type, params, label)}
        />
      )}
    </>
  );
}
