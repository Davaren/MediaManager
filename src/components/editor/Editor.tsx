import { EFFECT_CATALOG, type EffectParams, type EffectType } from '../../editor/filters/effects';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { editBaseUrl, mediaUrl } from '../../mediaUrls';
import type { PhotoRecord } from '../../shared/types';
import { isElectron } from '../../platform';
import { DEFAULT_PRIMARY, DEFAULT_SECONDARY, type Rgba } from '../../editor/color';
import {
  base64ToImage,
  canvasToBase64,
  compositeDocument,
  flattenDocument,
  loadImageFromUrl,
  screenToDoc,
  type ViewTransform,
} from '../../editor/compositor';
import { EditorDocument } from '../../editor/document';
import {
  createBlankDocument,
  createDocumentFromImage,
  isBlankEditorPhoto,
} from '../../editor/blankDocument';
import { HistoryManager } from '../../editor/history';
import { SelectionMask } from '../../editor/selection';
import { TOOLS, TOOL_GROUPS, TOOL_LABELS, placeTextOnDocument, type ToolId } from '../../editor/tools';
import type { ToolContext } from '../../editor/tools/types';
import ColorsPanel from './ColorsPanel';
import ExportDialog from './ExportDialog';
import HistoryPanel from './HistoryPanel';
import LayersPanel, { LayersPanelActions } from './LayersPanel';
import TextEditOverlay, { type TextEditSession } from './TextEditOverlay';
import ToolOptionsBar from './ToolOptionsBar';
import { Menu, MenuItem, MenuSeparator } from '../ui/Menu';
import ResizablePanelStack from '../ResizablePanelStack';
import ResizeHandle from '../ResizeHandle';
import { useResize } from '../../hooks/useResize';
import {
  loadLayoutPrefs,
  updateLayoutPrefs,
  type EditorPanelId,
} from '../../shared/layoutPrefs';

interface Props {
  photo: PhotoRecord;
  onClose: () => void;
  onSaved: () => void;
}

export default function Editor({ photo, onClose, onSaved }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<EditorDocument | null>(null);
  const historyRef = useRef(new HistoryManager());
  const selectionRef = useRef<SelectionMask | null>(null);
  const rafRef = useRef<number>(0);
  const dirtyRef = useRef(false);
  const cloneSourceRef = useRef<{ x: number; y: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [documentName, setDocumentName] = useState(photo.name);
  const [isStandaloneDoc, setIsStandaloneDoc] = useState(() => isBlankEditorPhoto(photo));
  const [loading, setLoading] = useState(true);
  const [docLoaded, setDocLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<ToolId>('brush');
  const [primary, setPrimary] = useState<Rgba>(DEFAULT_PRIMARY);
  const [secondary, setSecondary] = useState<Rgba>(DEFAULT_SECONDARY);
  const [toolOptions, setToolOptions] = useState<Record<string, number | boolean | string>>({
    brushSize: 12,
    brushHardness: 80,
    brushOpacity: 100,
    tolerance: 32,
    contiguous: true,
    selectionMode: 'replace',
    strokeWidth: 2,
    shapeFill: false,
    fontSize: 24,
    textContent: '',
    textBold: false,
    textItalic: false,
    gradientTransparent: false,
  });
  const [vt, setVt] = useState<ViewTransform>({ zoom: 1, panX: 0, panY: 0 });
  const [historyTick, setHistoryTick] = useState(0);
  const [layerTick, setLayerTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const [showExport, setShowExport] = useState(false);
  type EditorMenuId = 'file' | 'image' | 'adjust' | 'effects';
  const [activeMenu, setActiveMenu] = useState<EditorMenuId | null>(null);
  const fileMenuRef = useRef<HTMLButtonElement>(null);
  const imageMenuRef = useRef<HTMLButtonElement>(null);
  const adjustMenuRef = useRef<HTMLButtonElement>(null);
  const effectsMenuRef = useRef<HTMLButtonElement>(null);
  const [textSession, setTextSession] = useState<TextEditSession | null>(null);
  const [containerSize, setContainerSize] = useState({ w: 0, h: 0 });
  const [antsOffset, setAntsOffset] = useState(0);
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

  const bumpLayers = () => setLayerTick((n) => n + 1);
  const bumpHistory = () => setHistoryTick((n) => n + 1);

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    const doc = docRef.current;
    const container = containerRef.current;
    if (!canvas || !doc || !container) return;
    const rect = container.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#2a2a2a';
    ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.save();
    ctx.translate(rect.width / 2 + vt.panX, rect.height / 2 + vt.panY);
    ctx.scale(vt.zoom, vt.zoom);
    ctx.translate(-doc.width / 2, -doc.height / 2);
    const docCanvas = document.createElement('canvas');
    docCanvas.width = doc.width;
    docCanvas.height = doc.height;
    compositeDocument(doc, docCanvas.getContext('2d')!, doc.width, doc.height);
    ctx.drawImage(docCanvas, 0, 0);
    const tool = TOOLS[activeTool];
    tool.drawOverlay?.(ctx, vt);
    selectionRef.current?.drawMarchingAnts(ctx);
    ctx.restore();
  }, [activeTool, vt, layerTick, antsOffset]);

  useEffect(() => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(render);
  }, [render]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setAntsOffset((o) => (o + 1) % 8);
      if (selectionRef.current) selectionRef.current.dashOffset = (selectionRef.current.dashOffset + 1) % 8;
    }, 100);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setContainerSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading]);

  useEffect(() => {
    if (activeTool !== 'text') setTextSession(null);
  }, [activeTool]);

  const commitHistory = useCallback((name: string) => {
    const doc = docRef.current;
    if (!doc) return;
    historyRef.current.push(name, doc.snapshot());
    dirtyRef.current = true;
    bumpHistory();
  }, []);

  const fitDocumentToView = useCallback((doc: EditorDocument) => {
    const container = containerRef.current;
    if (!container) return;
    const fit = Math.min(
      (container.clientWidth - 40) / doc.width,
      (container.clientHeight - 40) / doc.height,
      1,
    );
    setVt({ zoom: fit, panX: 0, panY: 0 });
  }, []);

  const applyDocument = useCallback(
    (doc: EditorDocument, historyLabel: string) => {
      docRef.current = doc;
      selectionRef.current = new SelectionMask(doc.width, doc.height);
      historyRef.current.reset(historyLabel, doc.snapshot());
      dirtyRef.current = false;
      setDocLoaded(true);
      setError(null);
      fitDocumentToView(doc);
      bumpLayers();
      bumpHistory();
    },
    [fitDocumentToView],
  );

  const confirmDiscard = useCallback(
    () => !dirtyRef.current || window.confirm('Discard unsaved changes?'),
    [],
  );

  const closeMenus = useCallback(() => {
    setActiveMenu(null);
  }, []);

  const toggleMenu = useCallback((menu: EditorMenuId) => {
    setActiveMenu((current) => (current === menu ? null : menu));
  }, []);

  const handleNewDocument = useCallback(() => {
    if (!confirmDiscard()) return;
    applyDocument(createBlankDocument(), 'New');
    setDocumentName('Untitled');
    setIsStandaloneDoc(true);
    closeMenus();
  }, [applyDocument, closeMenus, confirmDiscard]);

  const handleOpenFile = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileSelected = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (!confirmDiscard()) return;
      closeMenus();
      setLoading(true);
      setDocLoaded(false);
      setError(null);
      try {
        const objectUrl = URL.createObjectURL(file);
        try {
          const img = await loadImageFromUrl(objectUrl);
          applyDocument(createDocumentFromImage(img), 'Open');
          setDocumentName(file.name.replace(/\.[^.]+$/, '') || 'Untitled');
          setIsStandaloneDoc(true);
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      } catch {
        setError('Could not open image file');
        setDocLoaded(false);
      } finally {
        setLoading(false);
      }
    },
    [applyDocument, closeMenus, confirmDiscard],
  );

  const loadDocument = useCallback(async () => {
    setLoading(true);
    setDocLoaded(false);
    setError(null);
    setDocumentName(photo.name);
    setIsStandaloneDoc(isBlankEditorPhoto(photo));
    try {
      if (isBlankEditorPhoto(photo)) {
        applyDocument(createBlankDocument(), 'New');
        return;
      }
      const existing = await api.getEditProject(photo.id);
      let doc: EditorDocument;
      if (existing) {
        doc = new EditorDocument(existing.project.width, existing.project.height);
        const { createLayer } = await import('../../editor/document');
        doc.layers = [];
        for (const layerMeta of existing.project.layers) {
          const payload = existing.layers.find((l) => l.id === layerMeta.id);
          const img = payload ? await base64ToImage(payload.pngBase64) : undefined;
          doc.layers.push(createLayer({ ...layerMeta }, existing.project.width, existing.project.height, img));
        }
        doc.activeLayerId = existing.project.activeLayerId;
        if (doc.layers.length === 0) throw new Error('Empty project');
      } else {
        let img: HTMLImageElement | null = null;
        let loadError: string | null = null;

        if (isElectron()) {
          try {
            const b64 = await api.readEditBaseImage(photo.id);
            if (b64) {
              img = await base64ToImage(b64);
            }
          } catch (e) {
            loadError = e instanceof Error ? e.message : String(e);
          }
          if (!img) {
            try {
              const media = await api.readMediaImage(photo.id);
              if (media) {
                img = await base64ToImage(media.base64, media.contentType);
              }
            } catch (e) {
              loadError = e instanceof Error ? e.message : String(e);
            }
          }
        }

        if (!img) {
          for (const url of [editBaseUrl(photo.id), mediaUrl(photo.id)]) {
            try {
              img = await loadImageFromUrl(url);
              break;
            } catch (e) {
              loadError = e instanceof Error ? e.message : String(e);
            }
          }
        }
        if (!img) {
          const missing =
            loadError?.includes('404') ||
            loadError?.includes('Not found') ||
            loadError?.includes('ENOENT');
          throw new Error(
            missing
              ? 'Original file is missing on disk. Rescan the location or restore the file, then try again.'
              : loadError ?? 'Could not load image',
          );
        }
        doc = new EditorDocument(img.naturalWidth, img.naturalHeight);
        doc.addLayer('Background', img);
      }
      docRef.current = doc;
      setDocLoaded(true);
      setIsStandaloneDoc(false);
      selectionRef.current = new SelectionMask(doc.width, doc.height);
      historyRef.current.reset('Open', doc.snapshot());
      fitDocumentToView(doc);
      bumpLayers();
      bumpHistory();
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : String(e);
      setError(errMsg);
    } finally {
      setLoading(false);
    }
  }, [photo.id, photo.name, applyDocument, fitDocumentToView]);

  useEffect(() => {
    void loadDocument();
  }, [loadDocument]);

  const saveAsFile = async (name: string) => {
    const doc = docRef.current;
    if (!doc) return;
    setSaving(true);
    try {
      const flat = flattenDocument(doc);
      const blob = await new Promise<Blob>((resolve, reject) => {
        flat.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode image'))), 'image/png');
      });
      const downloadName = /\.(png|jpe?g|webp)$/i.test(name) ? name : `${name}.png`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = downloadName;
      a.click();
      URL.revokeObjectURL(a.href);
      dirtyRef.current = false;
    } finally {
      setSaving(false);
    }
  };

  const toolContext = (): ToolContext => ({
    doc: docRef.current!,
    selection: selectionRef.current!,
    primary,
    secondary,
    options: toolOptions,
    cloneSource: cloneSourceRef.current,
    setCloneSource: (p) => {
      cloneSourceRef.current = p;
    },
    onPickColor: (c) => setPrimary(c),
    onRequestRender: () => {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(render);
    },
    commitHistory,
    onBeginTextEdit: (rect, fontSize) => {
      setTextSession({
        rect,
        text: '',
        fontSize,
        bold: toolOptions.textBold === true,
        italic: toolOptions.textItalic === true,
      });
    },
  });

  const confirmTextPlacement = () => {
    const session = textSession;
    const text = session?.text.trim();
    if (!text || !session || !docRef.current) {
      setTextSession(null);
      return;
    }
    placeTextOnDocument(toolContext(), session.rect.x, session.rect.y, text, {
      fontSize: session.fontSize,
      bold: session.bold,
      italic: session.italic,
    });
    setTextSession(null);
    bumpLayers();
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!docRef.current || !selectionRef.current) return;
    if (textSession) {
      setTextSession(null);
      return;
    }
    const doc = docRef.current;
    const rect = containerRef.current!.getBoundingClientRect();
    const { x, y } = screenToDoc(vt, e.clientX, e.clientY, rect, doc.width, doc.height);
    if (activeTool === 'pan') {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }
    if (activeTool === 'zoom') {
      setVt((v) => ({ ...v, zoom: Math.min(32, Math.max(0.05, v.zoom * (e.button === 2 ? 0.8 : 1.25))) }));
      return;
    }
    TOOLS[activeTool].onPointerDown?.(toolContext(), x, y, e.nativeEvent);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const panStart = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!docRef.current) return;
    const doc = docRef.current;
    if (activeTool === 'pan' && e.buttons === 1) {
      if (!panStart.current) {
        panStart.current = { x: e.clientX, y: e.clientY, panX: vt.panX, panY: vt.panY };
      } else {
        setVt((v) => ({
          ...v,
          panX: panStart.current!.panX + (e.clientX - panStart.current!.x),
          panY: panStart.current!.panY + (e.clientY - panStart.current!.y),
        }));
      }
      return;
    }
    const rect = containerRef.current!.getBoundingClientRect();
    const { x, y } = screenToDoc(vt, e.clientX, e.clientY, rect, doc.width, doc.height);
    TOOLS[activeTool].onPointerMove?.(toolContext(), x, y, e.nativeEvent);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    panStart.current = null;
    if (!docRef.current) return;
    const doc = docRef.current;
    const rect = containerRef.current!.getBoundingClientRect();
    const { x, y } = screenToDoc(vt, e.clientX, e.clientY, rect, doc.width, doc.height);
    TOOLS[activeTool].onPointerUp?.(toolContext(), x, y, e.nativeEvent);
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const undo = () => {
    const snap = historyRef.current.undo();
    if (snap && docRef.current) {
      docRef.current.restore(snap);
      bumpLayers();
      bumpHistory();
    }
  };

  const redo = () => {
    const snap = historyRef.current.redo();
    if (snap && docRef.current) {
      docRef.current.restore(snap);
      bumpLayers();
      bumpHistory();
    }
  };

  const save = async () => {
    const doc = docRef.current;
    if (!doc) return;
    if (isStandaloneDoc) {
      await saveAsFile(documentName);
      return;
    }
    setSaving(true);
    try {
      const flat = flattenDocument(doc);
      const renderBase64 = await canvasToBase64(flat);
      const layers = await Promise.all(
        doc.layers.map(async (l) => ({
          id: l.meta.id,
          pngBase64: await canvasToBase64(l.canvas),
        })),
      );
      await api.saveEditProject({
        project: {
          photoId: photo.id,
          width: doc.width,
          height: doc.height,
          layers: doc.layers.map((l) => ({ ...l.meta })),
          activeLayerId: doc.activeLayerId,
          updatedAt: Date.now(),
        },
        layers,
        renderBase64,
      });
      dirtyRef.current = false;
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  const handleSave = useCallback(async () => {
    closeMenus();
    await save();
  }, [closeMenus, documentName, isStandaloneDoc, photo.id]);

  const handleSaveAs = useCallback(async () => {
    closeMenus();
    if (isStandaloneDoc) {
      const nextName = prompt('Save as:', documentName);
      if (!nextName?.trim()) return;
      const trimmed = nextName.trim();
      setDocumentName(trimmed);
      await saveAsFile(trimmed);
      return;
    }
    setShowExport(true);
  }, [closeMenus, documentName, isStandaloneDoc]);

  const handleClose = () => {
    if (dirtyRef.current && !window.confirm('Discard unsaved changes?')) return;
    onClose();
  };

  const applyToActiveLayer = (fn: (data: ImageData) => ImageData, name: string) => {
    const doc = docRef.current;
    const layer = doc?.activeLayer;
    if (!doc || !layer) return;
    const data = layer.ctx.getImageData(0, 0, doc.width, doc.height);
    layer.ctx.putImageData(fn(data), 0, 0);
    commitHistory(name);
    bumpLayers();
  };

  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      return target.isContentEditable;
    };

    const onKey = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;

      if (e.key === 'Escape' && textSession) {
        e.preventDefault();
        setTextSession(null);
        return;
      }

      if (e.ctrlKey && e.key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.ctrlKey && e.key === 'y') {
        e.preventDefault();
        redo();
      } else if (e.ctrlKey && e.key === 'n') {
        e.preventDefault();
        handleNewDocument();
      } else if (e.ctrlKey && e.key === 'o') {
        e.preventDefault();
        handleOpenFile();
      } else if (e.ctrlKey && e.key === 's') {
        e.preventDefault();
        if (e.shiftKey) void handleSaveAs();
        else void save();
      } else if (e.key === 'b' || e.key === 'B') setActiveTool('brush');
      else if (e.key === 'e' || e.key === 'E') setActiveTool('eraser');
      else if (e.key === 's' && !e.ctrlKey) setActiveTool('rect-select');
      else if (e.key === 'm' || e.key === 'M') setActiveTool('move');
      else if (e.key === 'Escape') handleClose();
      else if (e.key === '[') setToolOptions((o) => ({ ...o, brushSize: Math.max(1, Number(o.brushSize) - 2) }));
      else if (e.key === ']') setToolOptions((o) => ({ ...o, brushSize: Math.min(200, Number(o.brushSize) + 2) }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (loading) {
    return (
      <div className="editor-overlay">
        <div className="editor-loading">Loading editor…</div>
      </div>
    );
  }

  if (error || !docLoaded || !docRef.current) {
    return (
      <div className="editor-overlay">
        <div className="editor-loading">{error ? `Failed to open: ${error}` : 'Failed to open image'}</div>
        <button className="button-secondary" onClick={onClose}>
          Close
        </button>
      </div>
    );
  }

  const doc = docRef.current;

  return (
    <div className="editor-overlay">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => void handleFileSelected(e)}
      />
      <div className="editor-menubar">
        <button className="editor-menu-btn" onClick={handleClose}>
          ← Back
        </button>
        <span className="editor-title">{documentName}</span>
        <div className="editor-menu-group">
          <button
            ref={fileMenuRef}
            className="editor-menu-btn"
            aria-haspopup="menu"
            aria-expanded={activeMenu === 'file'}
            onClick={() => toggleMenu('file')}
          >
            File ▾
          </button>
          <Menu
            open={activeMenu === 'file'}
            onClose={closeMenus}
            variant="dropdown"
            anchor={{ mode: 'anchored', triggerRef: fileMenuRef }}
            dismissOnScroll={false}
          >
            <MenuItem onSelect={() => { handleNewDocument(); }}>New</MenuItem>
            <MenuItem onSelect={handleOpenFile}>Open…</MenuItem>
            <MenuSeparator />
            <MenuItem disabled={saving} onSelect={() => void handleSave()}>Save</MenuItem>
            <MenuItem disabled={saving} onSelect={() => void handleSaveAs()}>Save As…</MenuItem>
          </Menu>
        </div>
        <div className="editor-menu-group">
          <button
            ref={imageMenuRef}
            className="editor-menu-btn"
            aria-haspopup="menu"
            aria-expanded={activeMenu === 'image'}
            onClick={() => toggleMenu('image')}
          >
            Image ▾
          </button>
          <Menu
            open={activeMenu === 'image'}
            onClose={closeMenus}
            variant="dropdown"
            anchor={{ mode: 'anchored', triggerRef: imageMenuRef }}
            dismissOnScroll={false}
          >
            <MenuItem
              onSelect={() => {
                doc.rotate90(true);
                commitHistory('Rotate 90° CW');
                bumpLayers();
              }}
            >
              Rotate 90° CW
            </MenuItem>
            <MenuItem
              onSelect={() => {
                doc.rotate90(false);
                commitHistory('Rotate 90° CCW');
                bumpLayers();
              }}
            >
              Rotate 90° CCW
            </MenuItem>
            <MenuItem
              onSelect={() => {
                doc.flip(true);
                commitHistory('Flip horizontal');
                bumpLayers();
              }}
            >
              Flip Horizontal
            </MenuItem>
            <MenuItem
              onSelect={() => {
                doc.flip(false);
                commitHistory('Flip vertical');
                bumpLayers();
              }}
            >
              Flip Vertical
            </MenuItem>
            <MenuItem
              onSelect={() => {
                const w = prompt('New width:', String(doc.width));
                const h = prompt('New height:', String(doc.height));
                if (w && h) {
                  doc.resize(Number(w), Number(h));
                  commitHistory('Resize');
                  bumpLayers();
                }
              }}
            >
              Resize…
            </MenuItem>
            <MenuItem
              onSelect={() => {
                const w = prompt('Canvas width:', String(doc.width));
                const h = prompt('Canvas height:', String(doc.height));
                if (w && h) {
                  const nw = Number(w);
                  const nh = Number(h);
                  doc.resizeCanvas(nw, nh, Math.floor((nw - doc.width) / 2), Math.floor((nh - doc.height) / 2));
                  selectionRef.current = new SelectionMask(nw, nh);
                  commitHistory('Canvas size');
                  bumpLayers();
                }
              }}
            >
              Canvas Size…
            </MenuItem>
            <MenuItem
              onSelect={() => {
                if (selectionRef.current?.isEmpty()) return;
                const mask = selectionRef.current!;
                let minX = doc.width;
                let minY = doc.height;
                let maxX = 0;
                let maxY = 0;
                const d = mask.ctx.getImageData(0, 0, doc.width, doc.height).data;
                for (let y = 0; y < doc.height; y++) {
                  for (let x = 0; x < doc.width; x++) {
                    if (d[(y * doc.width + x) * 4 + 3] > 0) {
                      minX = Math.min(minX, x);
                      minY = Math.min(minY, y);
                      maxX = Math.max(maxX, x);
                      maxY = Math.max(maxY, y);
                    }
                  }
                }
                if (maxX > minX) {
                  doc.crop(minX, minY, maxX - minX + 1, maxY - minY + 1);
                  selectionRef.current = new SelectionMask(doc.width, doc.height);
                  commitHistory('Crop to selection');
                  bumpLayers();
                }
              }}
            >
              Crop to Selection
            </MenuItem>
            <MenuItem
              onSelect={() => {
                doc.flatten();
                commitHistory('Flatten');
                bumpLayers();
              }}
            >
              Flatten
            </MenuItem>
          </Menu>
        </div>
        <div className="editor-menu-group">
          <button
            ref={adjustMenuRef}
            className="editor-menu-btn"
            aria-haspopup="menu"
            aria-expanded={activeMenu === 'adjust'}
            onClick={() => toggleMenu('adjust')}
          >
            Adjustments ▾
          </button>
          <Menu
            open={activeMenu === 'adjust'}
            onClose={closeMenus}
            variant="dropdown"
            anchor={{ mode: 'anchored', triggerRef: adjustMenuRef }}
            dismissOnScroll={false}
          >
            {(
              [
                ['auto-level', 'Auto Level'],
                ['black-white', 'Black & White'],
                ['sepia', 'Sepia'],
                ['invert', 'Invert Colors'],
              ] as const
            ).map(([type, label]) => (
              <MenuItem
                key={type}
                onSelect={() => {
                  import('../../editor/filters/adjustments').then(({ applyAdjustment }) => {
                    applyToActiveLayer((d) => applyAdjustment(d, type, {}), label);
                  });
                }}
              >
                {label}
              </MenuItem>
            ))}
            <MenuItem
              onSelect={() => {
                const b = Number(prompt('Brightness (-100 to 100):', '0') ?? 0);
                const c = Number(prompt('Contrast (-100 to 100):', '0') ?? 0);
                import('../../editor/filters/adjustments').then(({ applyAdjustment }) => {
                  applyToActiveLayer(
                    (d) => applyAdjustment(d, 'brightness-contrast', { brightness: b, contrast: c }),
                    'Brightness/Contrast',
                  );
                });
              }}
            >
              Brightness/Contrast…
            </MenuItem>
            <MenuItem
              onSelect={() => {
                const h = Number(prompt('Hue (-180 to 180):', '0') ?? 0);
                const s = Number(prompt('Saturation (-100 to 100):', '0') ?? 0);
                const l = Number(prompt('Lightness (-100 to 100):', '0') ?? 0);
                import('../../editor/filters/adjustments').then(({ applyAdjustment }) => {
                  applyToActiveLayer(
                    (d) => applyAdjustment(d, 'hue-saturation', { hue: h, saturation: s, lightness: l }),
                    'Hue/Saturation',
                  );
                });
              }}
            >
              Hue/Saturation…
            </MenuItem>
            <MenuItem
              onSelect={() => {
                const levels = Number(prompt('Posterize levels:', '8') ?? 8);
                import('../../editor/filters/adjustments').then(({ applyAdjustment }) => {
                  applyToActiveLayer(
                    (d) => applyAdjustment(d, 'posterize', { posterizeLevels: levels }),
                    'Posterize',
                  );
                });
              }}
            >
              Posterize…
            </MenuItem>
          </Menu>
        </div>
        <div className="editor-menu-group">
          <button
            ref={effectsMenuRef}
            className="editor-menu-btn"
            aria-haspopup="menu"
            aria-expanded={activeMenu === 'effects'}
            onClick={() => toggleMenu('effects')}
          >
            Effects ▾
          </button>
          <Menu
            open={activeMenu === 'effects'}
            onClose={closeMenus}
            variant="wide"
            anchor={{ mode: 'anchored', triggerRef: effectsMenuRef }}
            dismissOnScroll={false}
          >
            <EffectsMenu
              onApply={(type, params, label) => {
                void applyEffectAsync(doc, applyToActiveLayer, type, params, label);
              }}
            />
          </Menu>
        </div>
        <span className="spacer" />
        <button className="button-secondary" disabled={!historyRef.current.canUndo} onClick={undo}>
          Undo
        </button>
        <button className="button-secondary" disabled={!historyRef.current.canRedo} onClick={redo}>
          Redo
        </button>
        <button className="button-secondary" onClick={() => setShowExport(true)}>
          Export…
        </button>
        <button className="button-primary" disabled={saving} onClick={() => void save()}>
          {saving ? 'Saving…' : isStandaloneDoc ? 'Save As…' : 'Save'}
        </button>
      </div>

      <ToolOptionsBar tool={activeTool} options={toolOptions} onChange={setToolOptions} />

      <div className="editor-body">
        <div className="editor-tools" role="toolbar" aria-label="Tools">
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
                  {toolIcon(id)}
                </button>
              ))}
            </div>
          ))}
        </div>

        <div
          ref={containerRef}
          className="editor-canvas-wrap"
          onWheel={(e) => {
            if (e.ctrlKey) {
              e.preventDefault();
              setVt((v) => ({
                ...v,
                zoom: Math.min(32, Math.max(0.05, v.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))),
              }));
            }
          }}
        >
          <canvas
            ref={canvasRef}
            className="editor-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={(e) => {
              if (e.buttons !== 0) return;
              handlePointerUp(e);
            }}
          />
          {textSession && docRef.current && containerSize.w > 0 && (
            <TextEditOverlay
              session={textSession}
              vt={vt}
              containerWidth={containerSize.w}
              containerHeight={containerSize.h}
              docWidth={docRef.current.width}
              docHeight={docRef.current.height}
              color={primary}
              onChange={setTextSession}
              onConfirm={confirmTextPlacement}
              onCancel={() => setTextSession(null)}
            />
          )}
          <div className="editor-zoom-bar">
            <button onClick={() => setVt((v) => ({ ...v, zoom: Math.min(32, v.zoom * 1.25) }))}>+</button>
            <span>{Math.round(vt.zoom * 100)}%</span>
            <button onClick={() => setVt((v) => ({ ...v, zoom: Math.max(0.05, v.zoom / 1.25) }))}>−</button>
            <button
              onClick={() => {
                const c = containerRef.current;
                if (!c || !docRef.current) return;
                const fit = Math.min(
                  (c.clientWidth - 40) / docRef.current.width,
                  (c.clientHeight - 40) / docRef.current.height,
                );
                setVt({ zoom: fit, panX: 0, panY: 0 });
              }}
            >
              Fit
            </button>
            <button onClick={() => setVt({ zoom: 1, panX: 0, panY: 0 })}>100%</button>
          </div>
        </div>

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
                  <HistoryPanel
                    items={historyRef.current.items}
                    tick={historyTick}
                    onJump={(id) => {
                      const snap = historyRef.current.jumpTo(id);
                      if (snap) {
                        doc.restore(snap);
                        bumpLayers();
                        bumpHistory();
                      }
                    }}
                  />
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

      {showExport && docRef.current && (
        <ExportDialog
          photo={{ ...photo, name: documentName }}
          doc={docRef.current}
          standalone={isStandaloneDoc}
          onClose={() => setShowExport(false)}
          onExported={onSaved}
        />
      )}
    </div>
  );
}

function EffectsMenu({
  onApply,
}: {
  onApply: (type: EffectType, params: EffectParams, label: string) => void;
}) {
  const categories = [...new Set(EFFECT_CATALOG.map((e) => e.category))];
  return (
    <>
      {categories.map((cat) => (
        <div key={cat} className="editor-dropdown-section">
          <span>{cat}</span>
          {EFFECT_CATALOG.filter((e) => e.category === cat).map((e) => (
            <MenuItem key={e.type} onSelect={() => onApply(e.type, { ...e.defaults }, e.label)}>
              {e.label}
            </MenuItem>
          ))}
        </div>
      ))}
    </>
  );
}

async function applyEffectAsync(
  doc: EditorDocument,
  applyToActiveLayer: (fn: (data: ImageData) => ImageData, name: string) => void,
  type: EffectType,
  params: EffectParams,
  label: string,
) {
  const layer = doc.activeLayer;
  if (!layer) return;
  const data = layer.ctx.getImageData(0, 0, doc.width, doc.height);
  try {
    const worker = new Worker(new URL('../../editor/effectsWorker.ts', import.meta.url), { type: 'module' });
    const result = await new Promise<ImageData>((resolve, reject) => {
      const id = crypto.randomUUID();
      const buffer = data.data.buffer.slice(0);
      worker.onmessage = (e: MessageEvent) => {
        if (e.data.id === id) {
          resolve(new ImageData(new Uint8ClampedArray(e.data.buffer), e.data.width, e.data.height));
          worker.terminate();
        }
      };
      worker.onerror = reject;
      worker.postMessage({ id, type, params, buffer, width: data.width, height: data.height }, [buffer]);
    });
    applyToActiveLayer(() => result, label);
  } catch {
    const { applyEffect } = await import('../../editor/filters/effects');
    applyToActiveLayer((d) => applyEffect(d, type, params), label);
  }
}

function toolIcon(id: ToolId): string {
  const icons: Partial<Record<ToolId, string>> = {
    'rect-select': '▭',
    'ellipse-select': '◯',
    lasso: '⌇',
    'magic-wand': '🪄',
    move: '✥',
    'move-pixels': '↔',
    pencil: '✎',
    brush: '🖌',
    eraser: '◻',
    bucket: '🪣',
    'fill-paint': '🖍',
    gradient: '◐',
    clone: '⎘',
    recolor: '🎨',
    picker: '💧',
    text: 'T',
    'rect-shape': '▢',
    'ellipse-shape': '○',
    'line-shape': '╱',
    freeform: '〰',
    pan: '✋',
    zoom: '🔍',
  };
  return icons[id] ?? '?';
}
