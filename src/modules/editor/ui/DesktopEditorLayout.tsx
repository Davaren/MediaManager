import { useRef, useState } from 'react';
import { TOOL_GROUPS, TOOL_LABELS } from '../engine/tools';
import type { AdjustmentType } from '../engine/filters/adjustments';
import type { EffectType } from '../engine/filters/effects';
import ColorsPanel from './ColorsPanel';
import ExportDialog from './ExportDialog';
import HistoryPanel from './HistoryPanel';
import LayersPanel, { LayersPanelActions } from './LayersPanel';
import ToolOptionsBar from './ToolOptionsBar';
import EditorCanvas from './EditorCanvas';
import EditorViewControls from './EditorViewControls';
import AdjustmentDialog from './dialogs/AdjustmentDialog';
import EffectParamsDialog from './dialogs/EffectParamsDialog';
import ResizeDialog, { type ResizeMode } from './dialogs/ResizeDialog';
import ShortcutHelpDialog from './dialogs/ShortcutHelpDialog';
import {
  IconBack,
  IconExport,
  IconMore,
  IconRedo,
  IconUndo,
  ToolIcon,
} from './icons/EditorIcons';
import { Menu, MenuItem, MenuSeparator } from '../../../components/ui/Menu';
import ResizablePanelStack from '../../../components/ResizablePanelStack';
import ResizeHandle from '../../../components/ResizeHandle';
import { useResize } from '../../../hooks/useResize';
import { loadLayoutPrefs, updateLayoutPrefs, type EditorPanelId } from '../../../shared/layoutPrefs';
import type { EditorSession } from './useEditorSession';
import { EffectsList } from './dialogs/EffectParamsDialog';

interface Props {
  session: EditorSession;
  onSaved: () => void;
}

export default function DesktopEditorLayout({ session, onSaved }: Props) {
  const overflowRef = useRef<HTMLButtonElement>(null);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [railExpanded, setRailExpanded] = useState(() => loadLayoutPrefs().editorRailExpanded ?? false);
  const [resizeDialog, setResizeDialog] = useState<ResizeMode | null>(null);
  const [adjustDialog, setAdjustDialog] = useState<AdjustmentType | null>(null);
  const [effectDialog, setEffectDialog] = useState<EffectType | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [effectsPickerOpen, setEffectsPickerOpen] = useState(false);
  const [layoutPrefs] = useState(() => loadLayoutPrefs());
  const [panelOrder, setPanelOrder] = useState<EditorPanelId[]>(layoutPrefs.editorPanelOrder);
  const [panelHeights, setPanelHeights] = useState(layoutPrefs.editorPanelHeights);

  const editorPanelsResize = useResize({
    initial: layoutPrefs.editorPanelsWidth,
    min: 200,
    max: 420,
    axis: 'horizontal',
    invert: true,
    onCommit: (editorPanelsWidth) => updateLayoutPrefs({ editorPanelsWidth }),
  });

  const {
    photo,
    documentName,
    dirty,
    isStandaloneDoc,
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
    handleNewDocument,
    handleOpenFile,
    handleSave,
    handleSaveAs,
    fileInputRef,
    handleFileSelected,
    applyAdjustment,
    applyEffect,
    applyCrop,
    cropToSelection,
    rotate90,
    flip,
    resizeImage,
    resizeCanvas,
    flatten,
    jumpToHistory,
    touchPrimary,
  } = session;

  if (!doc) return null;

  const toggleRail = () => {
    const next = !railExpanded;
    setRailExpanded(next);
    updateLayoutPrefs({ editorRailExpanded: next });
  };

  return (
    <>
      <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={(e) => void handleFileSelected(e)} />

      <header className="editor-header">
        <div className="editor-header-left">
          <button type="button" className="editor-header-btn" onClick={() => void handleClose()} aria-label="Back">
            <IconBack size={18} />
          </button>
          <span className="editor-title">
            {documentName}
            {dirty && <span className="editor-dirty-dot" title="Unsaved changes" />}
          </span>
        </div>

        <div className="editor-header-center">
          <button type="button" className="editor-header-btn" disabled={!history.canUndo} onClick={undo} aria-label="Undo">
            <IconUndo size={18} />
          </button>
          <button type="button" className="editor-header-btn" disabled={!history.canRedo} onClick={redo} aria-label="Redo">
            <IconRedo size={18} />
          </button>
        </div>

        <div className="editor-header-right">
          <button type="button" className="button-secondary" onClick={() => setShowExport(true)}>
            <IconExport size={16} />
            Export
          </button>
          <button type="button" className="button-primary" disabled={saving} onClick={() => void handleSave()}>
            {saving ? 'Saving…' : isStandaloneDoc ? 'Save As…' : 'Save'}
          </button>
          <div className="editor-menu-group">
            <button
              ref={overflowRef}
              type="button"
              className="editor-header-btn"
              aria-haspopup="menu"
              aria-expanded={overflowOpen}
              onClick={() => setOverflowOpen((v) => !v)}
              aria-label="More"
            >
              <IconMore size={18} />
            </button>
            <Menu
              open={overflowOpen}
              onClose={() => setOverflowOpen(false)}
              variant="dropdown"
              anchor={{ mode: 'anchored', triggerRef: overflowRef }}
              dismissOnScroll={false}
            >
              <MenuItem onSelect={() => void handleNewDocument()}>New</MenuItem>
              <MenuItem onSelect={handleOpenFile}>Open…</MenuItem>
              <MenuSeparator />
              <MenuItem disabled={saving} onSelect={() => void handleSave()}>Save</MenuItem>
              <MenuItem disabled={saving} onSelect={() => void handleSaveAs()}>Save As…</MenuItem>
              <MenuSeparator />
              <MenuItem onSelect={() => rotate90(true)}>Rotate 90° CW</MenuItem>
              <MenuItem onSelect={() => rotate90(false)}>Rotate 90° CCW</MenuItem>
              <MenuItem onSelect={() => flip(true)}>Flip Horizontal</MenuItem>
              <MenuItem onSelect={() => flip(false)}>Flip Vertical</MenuItem>
              <MenuItem onSelect={() => setResizeDialog('image')}>Resize…</MenuItem>
              <MenuItem onSelect={() => setResizeDialog('canvas')}>Canvas Size…</MenuItem>
              <MenuItem onSelect={cropToSelection}>Crop to Selection</MenuItem>
              <MenuItem onSelect={flatten}>Flatten</MenuItem>
              <MenuSeparator />
              <MenuItem onSelect={() => setAdjustDialog('auto-level')}>Auto Level</MenuItem>
              <MenuItem onSelect={() => setAdjustDialog('black-white')}>Black & White</MenuItem>
              <MenuItem onSelect={() => setAdjustDialog('sepia')}>Sepia</MenuItem>
              <MenuItem onSelect={() => setAdjustDialog('invert')}>Invert</MenuItem>
              <MenuItem onSelect={() => setAdjustDialog('brightness-contrast')}>Brightness/Contrast…</MenuItem>
              <MenuItem onSelect={() => setAdjustDialog('hue-saturation')}>Hue/Saturation…</MenuItem>
              <MenuItem onSelect={() => setAdjustDialog('levels')}>Levels…</MenuItem>
              <MenuItem onSelect={() => setAdjustDialog('curves')}>Curves</MenuItem>
              <MenuItem onSelect={() => setAdjustDialog('posterize')}>Posterize…</MenuItem>
              <MenuSeparator />
              <MenuItem onSelect={() => setShowShortcuts(true)}>Keyboard shortcuts</MenuItem>
              <MenuSeparator />
              <MenuItem onSelect={() => session.setShowGrid(!session.showGrid)}>
                {session.showGrid ? 'Hide grid' : 'Show grid'}
              </MenuItem>
              <MenuItem onSelect={() => session.setShowRulers(!session.showRulers)}>
                {session.showRulers ? 'Hide rulers' : 'Show rulers'}
              </MenuItem>
              <MenuItem onSelect={() => session.setSnapToGrid(!session.snapToGrid)}>
                {session.snapToGrid ? 'Disable snap' : 'Snap to grid'}
              </MenuItem>
              <MenuItem onSelect={() => session.clearGuides()} disabled={session.guides.length === 0}>
                Clear guides
              </MenuItem>
            </Menu>
          </div>
        </div>
      </header>

      <div className="editor-adjust-strip">
        {(
          [
            ['auto-level', 'Auto'],
            ['black-white', 'B&W'],
            ['sepia', 'Sepia'],
            ['invert', 'Invert'],
            ['brightness-contrast', 'B/C'],
            ['hue-saturation', 'H/S'],
          ] as const
        ).map(([type, label]) => (
          <button
            key={type}
            type="button"
            className="editor-adjust-chip"
            onClick={() => setAdjustDialog(type)}
          >
            {label}
          </button>
        ))}
        <button type="button" className="editor-adjust-chip" onClick={() => setEffectsPickerOpen(true)}>
          Effects…
        </button>
      </div>

      <EditorViewControls session={session} />

      <ToolOptionsBar
        tool={activeTool}
        options={toolOptions}
        onChange={setToolOptions}
        onApplyCrop={applyCrop}
        touchPrimary={touchPrimary}
      />

      <div className="editor-body">
        <div className={`editor-tools${railExpanded ? ' expanded' : ''}`} role="toolbar" aria-label="Tools">
          <button type="button" className="editor-rail-toggle" onClick={toggleRail} title={railExpanded ? 'Collapse' : 'Expand'}>
            {railExpanded ? '‹' : '›'}
          </button>
          {TOOL_GROUPS.map((g) => (
            <div key={g.label} className="editor-tool-group">
              <span className="editor-tool-group-label">{g.label}</span>
              {g.tools.map((id) => (
                <button
                  key={id}
                  className={`editor-tool-btn ${activeTool === id ? 'active' : ''}`}
                  title={TOOL_LABELS[id]}
                  aria-label={TOOL_LABELS[id]}
                  onClick={() => setActiveTool(id)}
                >
                  <ToolIcon tool={id} size={18} />
                  {railExpanded && <span className="editor-tool-label">{TOOL_LABELS[id]}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>

        <EditorCanvas session={session} showZoomBar showStatusBar />

        <div className="editor-panels" style={{ width: editorPanelsResize.size }}>
          <ResizablePanelStack
            order={panelOrder}
            heights={panelHeights}
            onOrderChange={setPanelOrder}
            onHeightsChange={setPanelHeights}
            panels={[
              {
                id: 'colors',
                title: 'Colors',
                content: (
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
                ),
              },
              {
                id: 'layers',
                title: 'Layers',
                minHeight: 120,
                actions: (
                  <LayersPanelActions
                    doc={doc}
                    onChange={() => {
                      bumpLayers();
                      commitHistory('Layer change');
                    }}
                  />
                ),
                content: (
                  <LayersPanel
                    doc={doc}
                    tick={layerTick}
                    onChange={() => {
                      bumpLayers();
                      commitHistory('Layer change');
                    }}
                  />
                ),
              },
              {
                id: 'history',
                title: 'History',
                minHeight: 100,
                content: (
                  <HistoryPanel items={history.items} tick={historyTick} onJump={jumpToHistory} />
                ),
              },
            ]}
          />
          <ResizeHandle
            axis="horizontal"
            edge="start"
            label="Resize panels column"
            onPointerDown={editorPanelsResize.onPointerDown}
          />
        </div>
      </div>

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

      <ShortcutHelpDialog open={showShortcuts} onClose={() => setShowShortcuts(false)} />

      {effectsPickerOpen && (
        <div className="editor-effects-picker-backdrop" onClick={() => setEffectsPickerOpen(false)} role="presentation">
          <div className="editor-effects-picker" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Effects">
            <div className="editor-effects-picker-header">
              <h2>Effects</h2>
              <button type="button" className="icon-button" onClick={() => setEffectsPickerOpen(false)} aria-label="Close">✕</button>
            </div>
            <EffectsList
              onSelect={(type) => {
                setEffectsPickerOpen(false);
                setEffectDialog(type);
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}
