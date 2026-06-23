import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { api } from '../../api';
import { confirmAsync } from '../../lib/globalFeedback';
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
import { createLayer, EditorDocument } from '../../editor/document';
import {
  createBlankDocument,
  createDocumentFromImage,
  isBlankEditorPhoto,
} from '../../editor/blankDocument';
import { isGeneratedEditorPhoto, isStandaloneEditorPhoto } from '../../editor/generatedEditorPhoto';
import { HistoryManager } from '../../editor/history';
import { SelectionMask } from '../../editor/selection';
import {
  TOOLS,
  clearPendingCropRect,
  getPendingCropRect,
  placeTextOnDocument,
  type ToolId,
} from '../../editor/tools';
import type { ToolContext } from '../../editor/tools/types';
import { applyAdjustment as runAdjustment, type AdjustmentParams, type AdjustmentType } from '../../editor/filters/adjustments';
import type { EffectParams, EffectType } from '../../editor/filters/effects';
import type { TextEditSession } from './TextEditOverlay';
import { applyEffectAsync, DEFAULT_TOOL_OPTIONS } from './editorSessionUtils';
import { loadLayoutPrefs, updateLayoutPrefs } from '../../shared/layoutPrefs';
import { randomId } from '../../shared/randomId';
import {
  drawDocumentGrid,
  drawGuides,
  pickGuideAt,
  snapDocCoord,
  type EditorGuide,
} from '../../editor/viewOverlay';

export interface UseEditorSessionOptions {
  photo: PhotoRecord;
  touchPrimary: boolean;
  onSaved: () => void;
  onClose: () => void;
}

export interface EditorSession {
  photo: PhotoRecord;
  documentName: string;
  setDocumentName: (name: string) => void;
  isStandaloneDoc: boolean;
  loading: boolean;
  error: string | null;
  docLoaded: boolean;
  doc: EditorDocument | null;
  history: HistoryManager;
  activeTool: ToolId;
  setActiveTool: (tool: ToolId) => void;
  toolOptions: Record<string, number | boolean | string>;
  setToolOptions: React.Dispatch<React.SetStateAction<Record<string, number | boolean | string>>>;
  primary: Rgba;
  setPrimary: (c: Rgba) => void;
  secondary: Rgba;
  setSecondary: (c: Rgba) => void;
  vt: ViewTransform;
  setVt: React.Dispatch<React.SetStateAction<ViewTransform>>;
  historyTick: number;
  layerTick: number;
  saving: boolean;
  dirty: boolean;
  showExport: boolean;
  setShowExport: (v: boolean) => void;
  textSession: TextEditSession | null;
  setTextSession: React.Dispatch<React.SetStateAction<TextEditSession | null>>;
  containerSize: { w: number; h: number };
  cursorDocPos: { x: number; y: number } | null;
  comparingOriginal: boolean;
  setComparingOriginal: (v: boolean) => void;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  fileInputRef: RefObject<HTMLInputElement | null>;
  bumpLayers: () => void;
  bumpHistory: () => void;
  commitHistory: (name: string) => void;
  undo: () => void;
  redo: () => void;
  save: () => Promise<void>;
  saveAsFile: (name: string) => Promise<void>;
  handleClose: () => Promise<void>;
  handleNewDocument: () => Promise<void>;
  handleOpenFile: () => void;
  handleFileSelected: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleSave: () => Promise<void>;
  handleSaveAs: () => Promise<void>;
  applyToActiveLayer: (fn: (data: ImageData) => ImageData, name: string) => void;
  applyAdjustment: (type: AdjustmentType, params: AdjustmentParams, label: string) => void;
  applyEffect: (type: EffectType, params: EffectParams, label: string) => Promise<void>;
  applyCrop: () => void;
  cropToSelection: () => void;
  rotate90: (cw: boolean) => void;
  flip: (horizontal: boolean) => void;
  resizeImage: (w: number, h: number) => void;
  resizeCanvas: (w: number, h: number) => void;
  flatten: () => void;
  fitToView: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoom100: () => void;
  confirmTextPlacement: () => void;
  handlePointerDown: (e: React.PointerEvent) => void;
  handlePointerMove: (e: React.PointerEvent) => void;
  handlePointerUp: (e: React.PointerEvent) => void;
  handleDoubleClick: (e: React.MouseEvent) => void;
  handleWheel: (e: React.WheelEvent) => void;
  jumpToHistory: (id: string) => void;
  selection: SelectionMask | null;
  touchPrimary: boolean;
  showGrid: boolean;
  setShowGrid: (v: boolean) => void;
  showRulers: boolean;
  setShowRulers: (v: boolean) => void;
  gridSize: number;
  setGridSize: (v: number) => void;
  snapToGrid: boolean;
  setSnapToGrid: (v: boolean) => void;
  guides: EditorGuide[];
  setGuides: React.Dispatch<React.SetStateAction<EditorGuide[]>>;
  addGuide: (axis: 'x' | 'y', position: number) => string;
  moveGuide: (id: string, position: number) => void;
  removeGuide: (id: string) => void;
  clearGuides: () => void;
  activeGuideId: string | null;
}

export function useEditorSession({
  photo,
  touchPrimary,
  onSaved,
  onClose,
}: UseEditorSessionOptions): EditorSession {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<EditorDocument | null>(null);
  const historyRef = useRef(new HistoryManager());
  const selectionRef = useRef<SelectionMask | null>(null);
  const rafRef = useRef<number>(0);
  const dirtyRef = useRef(false);
  const cloneSourceRef = useRef<{ x: number; y: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const panStart = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const originalSnapshotRef = useRef<ImageData | null>(null);
  const guideDragRef = useRef<string | null>(null);

  const initialViewPrefs = loadLayoutPrefs();
  const [showGrid, setShowGridState] = useState(initialViewPrefs.editorShowGrid ?? false);
  const [showRulers, setShowRulersState] = useState(initialViewPrefs.editorShowRulers ?? false);
  const [gridSize, setGridSizeState] = useState(initialViewPrefs.editorGridSize ?? 20);
  const [snapToGrid, setSnapToGridState] = useState(initialViewPrefs.editorSnapToGrid ?? false);
  const [guides, setGuides] = useState<EditorGuide[]>([]);
  const [activeGuideId, setActiveGuideId] = useState<string | null>(null);

  const setShowGrid = useCallback((v: boolean) => {
    setShowGridState(v);
    updateLayoutPrefs({ editorShowGrid: v });
  }, []);
  const setShowRulers = useCallback((v: boolean) => {
    setShowRulersState(v);
    updateLayoutPrefs({ editorShowRulers: v });
  }, []);
  const setGridSize = useCallback((v: number) => {
    setGridSizeState(v);
    updateLayoutPrefs({ editorGridSize: v });
  }, []);
  const setSnapToGrid = useCallback((v: boolean) => {
    setSnapToGridState(v);
    updateLayoutPrefs({ editorSnapToGrid: v });
  }, []);

  const addGuide = useCallback((axis: 'x' | 'y', position: number) => {
    const id = randomId();
    const snapped = snapDocCoord(position, gridSize, snapToGrid);
    setGuides((prev) => [...prev, { id, axis, position: snapped }]);
    return id;
  }, [gridSize, snapToGrid]);

  const moveGuide = useCallback((id: string, position: number) => {
    setGuides((prev) =>
      prev.map((g) => {
        if (g.id !== id) return g;
        const snapped = snapDocCoord(position, gridSize, snapToGrid);
        return { ...g, position: snapped };
      }),
    );
  }, [gridSize, snapToGrid]);

  const removeGuide = useCallback((id: string) => {
    setGuides((prev) => prev.filter((g) => g.id !== id));
    setActiveGuideId((cur) => (cur === id ? null : cur));
  }, []);

  const clearGuides = useCallback(() => {
    setGuides([]);
    setActiveGuideId(null);
  }, []);

  const [documentName, setDocumentName] = useState(photo.name);
  const [isStandaloneDoc, setIsStandaloneDoc] = useState(() => isStandaloneEditorPhoto(photo));
  const [loading, setLoading] = useState(true);
  const [docLoaded, setDocLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<ToolId>('brush');
  const [primary, setPrimary] = useState<Rgba>(DEFAULT_PRIMARY);
  const [secondary, setSecondary] = useState<Rgba>(DEFAULT_SECONDARY);
  const [toolOptions, setToolOptions] = useState(DEFAULT_TOOL_OPTIONS);
  const [vt, setVt] = useState<ViewTransform>({ zoom: 1, panX: 0, panY: 0 });
  const [historyTick, setHistoryTick] = useState(0);
  const [layerTick, setLayerTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [textSession, setTextSession] = useState<TextEditSession | null>(null);
  const [containerSize, setContainerSize] = useState({ w: 0, h: 0 });
  const [antsOffset, setAntsOffset] = useState(0);
  const [cursorDocPos, setCursorDocPos] = useState<{ x: number; y: number } | null>(null);
  const [comparingOriginal, setComparingOriginal] = useState(false);
  const [dirty, setDirty] = useState(false);

  const bumpLayers = useCallback(() => setLayerTick((n) => n + 1), []);
  const bumpHistory = useCallback(() => setHistoryTick((n) => n + 1), []);

  const markDirty = useCallback(() => {
    dirtyRef.current = true;
    setDirty(true);
  }, []);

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

    if (!offscreenRef.current || offscreenRef.current.width !== doc.width || offscreenRef.current.height !== doc.height) {
      offscreenRef.current = document.createElement('canvas');
      offscreenRef.current.width = doc.width;
      offscreenRef.current.height = doc.height;
    }
    const docCanvas = offscreenRef.current;
    const docCtx = docCanvas.getContext('2d')!;

    if (comparingOriginal && originalSnapshotRef.current) {
      docCtx.putImageData(originalSnapshotRef.current, 0, 0);
    } else {
      compositeDocument(doc, docCtx, doc.width, doc.height);
    }

    ctx.drawImage(docCanvas, 0, 0);
    if (!comparingOriginal) {
      if (showGrid) drawDocumentGrid(ctx, doc.width, doc.height, gridSize, vt.zoom);
      if (guides.length > 0) drawGuides(ctx, guides, doc.width, doc.height, vt.zoom, activeGuideId);
      const tool = TOOLS[activeTool];
      tool.drawOverlay?.(ctx, vt);
      selectionRef.current?.drawMarchingAnts(ctx);
    }
    ctx.restore();
  }, [activeTool, vt, layerTick, antsOffset, comparingOriginal, showGrid, gridSize, guides, activeGuideId]);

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
    if (activeTool !== 'crop') clearPendingCropRect();
  }, [activeTool]);

  const commitHistory = useCallback(
    (name: string) => {
      const doc = docRef.current;
      if (!doc) return;
      historyRef.current.push(name, doc.snapshot());
      markDirty();
      bumpHistory();
    },
    [bumpHistory, markDirty],
  );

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
      setDirty(false);
      setGuides([]);
      setActiveGuideId(null);
      setDocLoaded(true);
      setError(null);
      const layer = doc.activeLayer;
      if (layer) {
        originalSnapshotRef.current = layer.ctx.getImageData(0, 0, doc.width, doc.height);
      }
      fitDocumentToView(doc);
      bumpLayers();
      bumpHistory();
    },
    [bumpHistory, bumpLayers, fitDocumentToView],
  );

  const confirmDiscard = useCallback(async () => {
    if (!dirtyRef.current) return true;
    return confirmAsync({ message: 'Discard unsaved changes?' });
  }, []);

  const handleNewDocument = useCallback(async () => {
    if (!(await confirmDiscard())) return;
    applyDocument(createBlankDocument(), 'New');
    setDocumentName('Untitled');
    setIsStandaloneDoc(true);
  }, [applyDocument, confirmDiscard]);

  const handleOpenFile = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileSelected = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (!(await confirmDiscard())) return;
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
    [applyDocument, confirmDiscard],
  );

  const loadDocument = useCallback(async () => {
    setLoading(true);
    setDocLoaded(false);
    setError(null);
    setDocumentName(photo.name);
    setIsStandaloneDoc(isStandaloneEditorPhoto(photo));
    try {
      if (isBlankEditorPhoto(photo)) {
        applyDocument(createBlankDocument(), 'New');
        return;
      }
      if (isGeneratedEditorPhoto(photo)) {
        const img = await loadImageFromUrl(photo.path);
        applyDocument(createDocumentFromImage(img), photo.name);
        return;
      }
      const existing = await api.getEditProject(photo.id);
      let doc: EditorDocument;
      if (existing) {
        doc = new EditorDocument(existing.project.width, existing.project.height);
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
            if (b64) img = await base64ToImage(b64);
          } catch (e) {
            loadError = e instanceof Error ? e.message : String(e);
          }
          if (!img) {
            try {
              const media = await api.readMediaImage(photo.id);
              if (media) img = await base64ToImage(media.base64, media.contentType);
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
              : (loadError ?? 'Could not load image'),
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
      const layer = doc.activeLayer;
      if (layer) {
        originalSnapshotRef.current = layer.ctx.getImageData(0, 0, doc.width, doc.height);
      }
      setGuides([]);
      setActiveGuideId(null);
      fitDocumentToView(doc);
      bumpLayers();
      bumpHistory();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [photo.id, photo.name, applyDocument, fitDocumentToView, bumpLayers, bumpHistory]);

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
      setDirty(false);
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

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (touchPrimary && pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchRef.current = { dist, zoom: vt.zoom };
      return;
    }

    const doc = docRef.current;
    const rect = containerRef.current!.getBoundingClientRect();
    const { x, y } = screenToDoc(vt, e.clientX, e.clientY, rect, doc.width, doc.height);

    const hitGuide = pickGuideAt(guides, x, y, vt.zoom);
    if (hitGuide && (e.altKey || activeTool === 'move')) {
      guideDragRef.current = hitGuide.id;
      setActiveGuideId(hitGuide.id);
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    if (touchPrimary && activeTool === 'clone' && e.pointerType === 'touch') {
      longPressTimer.current = setTimeout(() => {
        cloneSourceRef.current = { x, y };
        longPressTimer.current = null;
      }, 500);
    }

    if (activeTool === 'pan' || (touchPrimary && pointersRef.current.size >= 2)) {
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

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!docRef.current) return;
    const doc = docRef.current;
    const containerRect = containerRef.current!.getBoundingClientRect();
    const { x, y } = screenToDoc(vt, e.clientX, e.clientY, containerRect, doc.width, doc.height);
    setCursorDocPos({ x: Math.round(x), y: Math.round(y) });

    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }

    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (touchPrimary && pointersRef.current.size === 2 && pinchRef.current) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const scale = dist / pinchRef.current.dist;
      setVt((v) => ({
        ...v,
        zoom: Math.min(32, Math.max(0.05, pinchRef.current!.zoom * scale)),
      }));
      return;
    }

    if ((activeTool === 'pan' || (touchPrimary && pointersRef.current.size >= 2)) && e.buttons !== 0) {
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

    const guideId = guideDragRef.current;
    if (guideId) {
      const g = guides.find((guide) => guide.id === guideId);
      if (g) {
        const pos = g.axis === 'x' ? x : y;
        moveGuide(guideId, pos);
      }
      return;
    }

    TOOLS[activeTool].onPointerMove?.(toolContext(), x, y, e.nativeEvent);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    const doc = docRef.current;
    if (!doc || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const { x, y } = screenToDoc(vt, e.clientX, e.clientY, rect, doc.width, doc.height);
    const hit = pickGuideAt(guides, x, y, vt.zoom);
    if (hit) removeGuide(hit.id);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    panStart.current = null;
    if (guideDragRef.current) {
      guideDragRef.current = null;
      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      return;
    }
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

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey) {
      e.preventDefault();
      setVt((v) => ({
        ...v,
        zoom: Math.min(32, Math.max(0.05, v.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))),
      }));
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
      setDirty(false);
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  const handleSave = useCallback(async () => {
    await save();
  }, [documentName, isStandaloneDoc, photo.id]);

  const handleSaveAs = useCallback(async () => {
    if (isStandaloneDoc) {
      const nextName = prompt('Save as:', documentName);
      if (!nextName?.trim()) return;
      const trimmed = nextName.trim();
      setDocumentName(trimmed);
      await saveAsFile(trimmed);
      return;
    }
    setShowExport(true);
  }, [documentName, isStandaloneDoc]);

  const handleClose = async () => {
    if (dirtyRef.current && !(await confirmAsync({ message: 'Discard unsaved changes?' }))) return;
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

  const applyAdjustment = (type: AdjustmentType, params: AdjustmentParams, label: string) => {
    applyToActiveLayer((d) => runAdjustment(d, type, params), label);
  };

  const applyEffect = async (type: EffectType, params: EffectParams, label: string) => {
    const doc = docRef.current;
    if (!doc) return;
    await applyEffectAsync(doc, applyToActiveLayer, type, params, label);
  };

  const applyCrop = () => {
    const doc = docRef.current;
    const rect = getPendingCropRect();
    if (!doc || !rect || rect.w < 2 || rect.h < 2) return;
    doc.crop(Math.round(rect.x), Math.round(rect.y), Math.round(rect.w), Math.round(rect.h));
    selectionRef.current = new SelectionMask(doc.width, doc.height);
    clearPendingCropRect();
    commitHistory('Crop');
    bumpLayers();
    fitDocumentToView(doc);
  };

  const cropToSelection = () => {
    const doc = docRef.current;
    if (!doc || selectionRef.current?.isEmpty()) return;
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
        fitDocumentToView(doc);
      }
  };

  const rotate90 = (cw: boolean) => {
    const doc = docRef.current;
    if (!doc) return;
    doc.rotate90(cw);
    selectionRef.current = new SelectionMask(doc.width, doc.height);
    commitHistory(cw ? 'Rotate 90° CW' : 'Rotate 90° CCW');
    bumpLayers();
    fitDocumentToView(doc);
  };

  const flip = (horizontal: boolean) => {
    const doc = docRef.current;
    if (!doc) return;
    doc.flip(horizontal);
    commitHistory(horizontal ? 'Flip horizontal' : 'Flip vertical');
    bumpLayers();
  };

  const resizeImage = (w: number, h: number) => {
    const doc = docRef.current;
    if (!doc) return;
    doc.resize(w, h);
    commitHistory('Resize');
    bumpLayers();
    fitDocumentToView(doc);
  };

  const resizeCanvas = (w: number, h: number) => {
    const doc = docRef.current;
    if (!doc) return;
    doc.resizeCanvas(w, h, Math.floor((w - doc.width) / 2), Math.floor((h - doc.height) / 2));
    selectionRef.current = new SelectionMask(w, h);
    commitHistory('Canvas size');
    bumpLayers();
    fitDocumentToView(doc);
  };

  const flatten = () => {
    const doc = docRef.current;
    if (!doc) return;
    doc.flatten();
    commitHistory('Flatten');
    bumpLayers();
  };

  const fitToView = () => {
    const doc = docRef.current;
    const c = containerRef.current;
    if (!c || !doc) return;
    const fit = Math.min((c.clientWidth - 40) / doc.width, (c.clientHeight - 40) / doc.height);
    setVt({ zoom: fit, panX: 0, panY: 0 });
  };

  const zoomIn = () => setVt((v) => ({ ...v, zoom: Math.min(32, v.zoom * 1.25) }));
  const zoomOut = () => setVt((v) => ({ ...v, zoom: Math.max(0.05, v.zoom / 1.25) }));
  const zoom100 = () => setVt({ zoom: 1, panX: 0, panY: 0 });

  const jumpToHistory = (id: string) => {
    const doc = docRef.current;
    const snap = historyRef.current.jumpTo(id);
    if (snap && doc) {
      doc.restore(snap);
      bumpLayers();
      bumpHistory();
    }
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
        void handleNewDocument();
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
      else if (e.key === 'c' && !e.ctrlKey) setActiveTool('crop');
      else if (e.key === "'" && !e.ctrlKey) setShowGrid(!showGrid);
      else if (e.key === 'r' && !e.ctrlKey && e.shiftKey) setShowRulers(!showRulers);
      else if (e.key === 'Escape') void handleClose();
      else if (e.key === '[') setToolOptions((o) => ({ ...o, brushSize: Math.max(1, Number(o.brushSize) - 2) }));
      else if (e.key === ']') setToolOptions((o) => ({ ...o, brushSize: Math.min(200, Number(o.brushSize) + 2) }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return {
    photo,
    documentName,
    setDocumentName,
    isStandaloneDoc,
    loading,
    error,
    docLoaded,
    doc: docRef.current,
    history: historyRef.current,
    activeTool,
    setActiveTool,
    toolOptions,
    setToolOptions,
    primary,
    setPrimary,
    secondary,
    setSecondary,
    vt,
    setVt,
    historyTick,
    layerTick,
    saving,
    dirty,
    showExport,
    setShowExport,
    textSession,
    setTextSession,
    containerSize,
    cursorDocPos,
    comparingOriginal,
    setComparingOriginal,
    canvasRef,
    containerRef,
    fileInputRef,
    bumpLayers,
    bumpHistory,
    commitHistory,
    undo,
    redo,
    save,
    saveAsFile,
    handleClose,
    handleNewDocument,
    handleOpenFile,
    handleFileSelected,
    handleSave,
    handleSaveAs,
    applyToActiveLayer,
    applyAdjustment,
    applyEffect,
    applyCrop,
    cropToSelection,
    rotate90,
    flip,
    resizeImage,
    resizeCanvas,
    flatten,
    fitToView,
    zoomIn,
    zoomOut,
    zoom100,
    confirmTextPlacement,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleDoubleClick,
    handleWheel,
    jumpToHistory,
    selection: selectionRef.current,
    touchPrimary,
    showGrid,
    setShowGrid,
    showRulers,
    setShowRulers,
    gridSize,
    setGridSize,
    snapToGrid,
    setSnapToGrid,
    guides,
    setGuides,
    addGuide,
    moveGuide,
    removeGuide,
    clearGuides,
    activeGuideId,
  };
}
