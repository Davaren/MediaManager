export type LibraryViewMode =
  | 'extra-large'
  | 'large'
  | 'medium'
  | 'small'
  | 'list'
  | 'details'
  | 'tiles';

export interface ViewModeOption {
  id: LibraryViewMode;
  label: string;
  /** Short label for the toolbar button when this mode is active */
  shortLabel: string;
}

export const VIEW_MODE_OPTIONS: ViewModeOption[] = [
  { id: 'extra-large', label: 'Extra large icons', shortLabel: 'Extra large' },
  { id: 'large', label: 'Large icons', shortLabel: 'Large icons' },
  { id: 'medium', label: 'Medium icons', shortLabel: 'Medium icons' },
  { id: 'small', label: 'Small icons', shortLabel: 'Small icons' },
  { id: 'list', label: 'List', shortLabel: 'List' },
  { id: 'details', label: 'Details', shortLabel: 'Details' },
  { id: 'tiles', label: 'Tiles', shortLabel: 'Tiles' },
];

export type ViewLayout = 'grid' | 'tiles' | 'list' | 'details';

export interface ViewConfig {
  layout: ViewLayout;
  cellW: number;
  cellH: number;
  gap: number;
  thumbSize?: number;
  headerH?: number;
  showHoverLabel: boolean;
}

const CONFIGS: Record<LibraryViewMode, ViewConfig> = {
  'extra-large': { layout: 'grid', cellW: 240, cellH: 240, gap: 12, showHoverLabel: true },
  large: { layout: 'grid', cellW: 176, cellH: 176, gap: 10, showHoverLabel: true },
  medium: { layout: 'grid', cellW: 120, cellH: 120, gap: 8, showHoverLabel: true },
  small: { layout: 'grid', cellW: 72, cellH: 72, gap: 6, showHoverLabel: false },
  tiles: { layout: 'tiles', cellW: 200, cellH: 228, gap: 10, showHoverLabel: false },
  list: { layout: 'list', cellW: 0, cellH: 32, gap: 0, thumbSize: 20, showHoverLabel: false },
  details: {
    layout: 'details',
    cellW: 0,
    cellH: 32,
    gap: 0,
    thumbSize: 16,
    headerH: 32,
    showHoverLabel: false,
  },
};

export function getViewConfig(mode: LibraryViewMode): ViewConfig {
  return CONFIGS[mode];
}

export const DEFAULT_VIEW_MODE: LibraryViewMode = 'large';

export function loadViewMode(): LibraryViewMode {
  try {
    const saved = localStorage.getItem('libraryViewMode');
    if (saved && saved in CONFIGS) return saved as LibraryViewMode;
  } catch {
    /* ignore */
  }
  return DEFAULT_VIEW_MODE;
}

export function saveViewMode(mode: LibraryViewMode): void {
  try {
    localStorage.setItem('libraryViewMode', mode);
  } catch {
    /* ignore */
  }
}
