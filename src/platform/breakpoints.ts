/** Shared viewport breakpoints — keep CSS @media and JS in sync. */
export const BREAKPOINT_NARROW = 600;
export const BREAKPOINT_COMPACT = 900;
/** Grid tile sizing uses the compact breakpoint (was 768). */
export const BREAKPOINT_GRID_COMPACT = BREAKPOINT_COMPACT;

export type ViewportLayout = 'desktop' | 'compact' | 'narrow';

export function resolveViewportLayout(width: number): ViewportLayout {
  if (width <= BREAKPOINT_NARROW) return 'narrow';
  if (width <= BREAKPOINT_COMPACT) return 'compact';
  return 'desktop';
}

export function isCompactLayout(layout: ViewportLayout): boolean {
  return layout !== 'desktop';
}

/** Tablet and phone use drill-in stack navigation; desktop uses sidebar shell. */
export function usesStackNavigation(layout: ViewportLayout): boolean {
  return layout !== 'desktop';
}

export function isGridCompactWidth(width: number): boolean {
  return width <= BREAKPOINT_GRID_COMPACT;
}
