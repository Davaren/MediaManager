import { getGlobalOrchestrationPublish } from '../orchestration/globalPublish';

export type EditorPanelId = 'colors' | 'layers' | 'history';

export type PreviewDetailsTab = 'summary' | 'edit';

/** @deprecated Migrated to previewDetailsExpanded / previewDetailsTab */
export interface PreviewSectionCollapsed {
  details?: boolean;
  ai?: boolean;
  metadata?: boolean;
}

export interface LayoutPrefs {
  sidebarWidth: number;
  previewWidth: number;
  likenessTuningWidth: number;
  debugPanelOpen: boolean;
  debugPanelWidth: number;
  previewPanelOpen: boolean;
  /** @deprecated Kept for migration only */
  previewSectionsCollapsed: PreviewSectionCollapsed;
  previewDetailsExpanded: boolean;
  previewDetailsTab: PreviewDetailsTab;
  lightboxShowFaceBoxes: boolean;
  editorPanelsWidth: number;
  editorPanelOrder: EditorPanelId[];
  editorPanelHeights: Partial<Record<EditorPanelId, number>>;
  editorRailExpanded?: boolean;
  editorShowGrid?: boolean;
  editorShowRulers?: boolean;
  editorGridSize?: number;
  editorSnapToGrid?: boolean;
}

export const PREVIEW_PANEL_MIN_WIDTH = 260;
export const PREVIEW_PANEL_MAX_WIDTH = 720;

export const DEBUG_PANEL_MIN_WIDTH = 280;
export const DEBUG_PANEL_MAX_WIDTH = 520;

const DEFAULTS: LayoutPrefs = {
  sidebarWidth: 264,
  previewWidth: 340,
  likenessTuningWidth: 320,
  debugPanelOpen: false,
  debugPanelWidth: 340,
  previewPanelOpen: false,
  previewSectionsCollapsed: { metadata: true },
  previewDetailsExpanded: false,
  previewDetailsTab: 'summary',
  lightboxShowFaceBoxes: true,
  editorPanelsWidth: 260,
  editorPanelOrder: ['colors', 'layers', 'history'],
  editorPanelHeights: { layers: 200, history: 160 },
  editorShowGrid: false,
  editorShowRulers: false,
  editorGridSize: 20,
  editorSnapToGrid: false,
};

const STORAGE_KEY = 'layoutPrefs';

export const PREVIEW_DETAILS_EVENT = 'mediamanager:preview-details';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitizePreviewDetailsTab(value: unknown): PreviewDetailsTab {
  if (value === 'ai' || value === 'edit') return 'edit';
  return 'summary';
}

function migratePreviewDetails(
  data: Partial<LayoutPrefs>,
  previewSectionsCollapsed: PreviewSectionCollapsed,
): { expanded: boolean; tab: PreviewDetailsTab } {
  if (data.previewDetailsExpanded !== undefined || data.previewDetailsTab !== undefined) {
    return {
      expanded: Boolean(data.previewDetailsExpanded),
      tab: sanitizePreviewDetailsTab(data.previewDetailsTab),
    };
  }
  if (!previewSectionsCollapsed.metadata) {
    return { expanded: true, tab: 'edit' };
  }
  if (!previewSectionsCollapsed.ai) {
    return { expanded: true, tab: 'edit' };
  }
  if (!previewSectionsCollapsed.details) {
    return { expanded: true, tab: 'summary' };
  }
  return { expanded: false, tab: 'summary' };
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

  const collapsedRaw =
    data.previewSectionsCollapsed && typeof data.previewSectionsCollapsed === 'object'
      ? (data.previewSectionsCollapsed as PreviewSectionCollapsed)
      : {};
  const previewSectionsCollapsed: PreviewSectionCollapsed = {
    details: Boolean(collapsedRaw.details),
    ai: Boolean(collapsedRaw.ai),
    metadata: collapsedRaw.metadata !== undefined ? Boolean(collapsedRaw.metadata) : true,
  };

  const previewDetails = migratePreviewDetails(data, previewSectionsCollapsed);

  return {
    sidebarWidth: clamp(Number(data.sidebarWidth) || DEFAULTS.sidebarWidth, 200, 480),
    previewWidth: clamp(
      Number(data.previewWidth) || DEFAULTS.previewWidth,
      PREVIEW_PANEL_MIN_WIDTH,
      PREVIEW_PANEL_MAX_WIDTH,
    ),
    likenessTuningWidth: clamp(
      Number(data.likenessTuningWidth) || DEFAULTS.likenessTuningWidth,
      260,
      480,
    ),
    debugPanelOpen: Boolean(data.debugPanelOpen),
    debugPanelWidth: clamp(
      Number(data.debugPanelWidth) || DEFAULTS.debugPanelWidth,
      DEBUG_PANEL_MIN_WIDTH,
      DEBUG_PANEL_MAX_WIDTH,
    ),
    previewPanelOpen: Boolean(data.previewPanelOpen),
    previewSectionsCollapsed,
    previewDetailsExpanded: previewDetails.expanded,
    previewDetailsTab: previewDetails.tab,
    lightboxShowFaceBoxes:
      data.lightboxShowFaceBoxes !== undefined ? Boolean(data.lightboxShowFaceBoxes) : DEFAULTS.lightboxShowFaceBoxes,
    editorPanelsWidth: clamp(Number(data.editorPanelsWidth) || DEFAULTS.editorPanelsWidth, 200, 420),
    editorPanelOrder: uniqueOrder,
    editorPanelHeights: { ...DEFAULTS.editorPanelHeights, ...heights },
    editorRailExpanded: Boolean(data.editorRailExpanded),
    editorShowGrid: data.editorShowGrid !== undefined ? Boolean(data.editorShowGrid) : DEFAULTS.editorShowGrid,
    editorShowRulers: data.editorShowRulers !== undefined ? Boolean(data.editorShowRulers) : DEFAULTS.editorShowRulers,
    editorGridSize: clamp(Number(data.editorGridSize) || DEFAULTS.editorGridSize!, 5, 200),
    editorSnapToGrid: Boolean(data.editorSnapToGrid),
  };
}

export function loadLayoutPrefs(): LayoutPrefs {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return sanitize(JSON.parse(saved));
  } catch {
    /* ignore */
  }
  return {
    ...DEFAULTS,
    editorPanelOrder: [...DEFAULTS.editorPanelOrder],
    editorPanelHeights: { ...DEFAULTS.editorPanelHeights },
    previewSectionsCollapsed: { ...DEFAULTS.previewSectionsCollapsed },
  };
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

export function requestPreviewDetails(tab: PreviewDetailsTab = 'summary'): void {
  updateLayoutPrefs({ previewDetailsExpanded: true, previewDetailsTab: tab });
  const publish = getGlobalOrchestrationPublish();
  if (publish) {
    publish('ui.previewDetailsRequested', { tab, expanded: true }, 'client.previewDetailsRequested');
    return;
  }
  window.dispatchEvent(
    new CustomEvent(PREVIEW_DETAILS_EVENT, { detail: { expanded: true, tab } }),
  );
}
