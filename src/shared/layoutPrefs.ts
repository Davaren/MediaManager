export type EditorPanelId = 'colors' | 'layers' | 'history';

export interface LayoutPrefs {
  sidebarWidth: number;
  previewWidth: number;
  previewPanelOpen: boolean;
  editorPanelsWidth: number;
  editorPanelOrder: EditorPanelId[];
  editorPanelHeights: Partial<Record<EditorPanelId, number>>;
}

const DEFAULTS: LayoutPrefs = {
  sidebarWidth: 264,
  previewWidth: 340,
  previewPanelOpen: false,
  editorPanelsWidth: 260,
  editorPanelOrder: ['colors', 'layers', 'history'],
  editorPanelHeights: { layers: 200, history: 160 },
};

const STORAGE_KEY = 'layoutPrefs';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitize(raw: unknown): LayoutPrefs {
  const data = raw && typeof raw === 'object' ? (raw as Partial<LayoutPrefs>) : {};
  const order = Array.isArray(data.editorPanelOrder)
    ? data.editorPanelOrder.filter((id): id is EditorPanelId =>
        id === 'colors' || id === 'layers' || id === 'history',
      )
    : [];
  const uniqueOrder = [...new Set(order.length ? order : DEFAULTS.editorPanelOrder)];
  for (const id of DEFAULTS.editorPanelOrder) {
    if (!uniqueOrder.includes(id)) uniqueOrder.push(id);
  }

  const heights: Partial<Record<EditorPanelId, number>> = {};
  if (data.editorPanelHeights && typeof data.editorPanelHeights === 'object') {
    for (const id of uniqueOrder) {
      const h = (data.editorPanelHeights as Record<string, unknown>)[id];
      if (typeof h === 'number' && Number.isFinite(h)) heights[id] = clamp(h, 80, 600);
    }
  }

  return {
    sidebarWidth: clamp(Number(data.sidebarWidth) || DEFAULTS.sidebarWidth, 200, 480),
    previewWidth: clamp(Number(data.previewWidth) || DEFAULTS.previewWidth, 260, Number.MAX_SAFE_INTEGER),
    previewPanelOpen: Boolean(data.previewPanelOpen),
    editorPanelsWidth: clamp(Number(data.editorPanelsWidth) || DEFAULTS.editorPanelsWidth, 200, 420),
    editorPanelOrder: uniqueOrder,
    editorPanelHeights: { ...DEFAULTS.editorPanelHeights, ...heights },
  };
}

export function loadLayoutPrefs(): LayoutPrefs {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return sanitize(JSON.parse(saved));
  } catch {
    /* ignore */
  }
  return { ...DEFAULTS, editorPanelOrder: [...DEFAULTS.editorPanelOrder], editorPanelHeights: { ...DEFAULTS.editorPanelHeights } };
}

export function saveLayoutPrefs(prefs: LayoutPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

export function updateLayoutPrefs(patch: Partial<LayoutPrefs>): LayoutPrefs {
  const next = sanitize({ ...loadLayoutPrefs(), ...patch });
  saveLayoutPrefs(next);
  return next;
}
