import type { ToolId } from '../../editor/tools/types';

export type MobileEditorTab = 'select' | 'paint' | 'shape' | 'image' | 'more';

export const MOBILE_TAB_TOOLS: Record<Exclude<MobileEditorTab, 'image' | 'more'>, ToolId[]> = {
  select: ['rect-select', 'ellipse-select', 'lasso', 'magic-wand', 'move', 'move-pixels'],
  paint: ['pencil', 'brush', 'eraser', 'fill-paint', 'bucket', 'gradient', 'clone', 'recolor', 'picker'],
  shape: ['rect-shape', 'ellipse-shape', 'line-shape', 'freeform', 'text'],
};

export const MOBILE_TAB_LABELS: Record<MobileEditorTab, string> = {
  select: 'Select',
  paint: 'Paint',
  shape: 'Shape',
  image: 'Image',
  more: 'More',
};

/** Tools hidden on mobile — replaced by gestures. */
export const MOBILE_HIDDEN_TOOLS: ToolId[] = ['pan', 'zoom'];

export function tabForTool(tool: ToolId): MobileEditorTab {
  if (MOBILE_TAB_TOOLS.select.includes(tool)) return 'select';
  if (MOBILE_TAB_TOOLS.paint.includes(tool)) return 'paint';
  if (MOBILE_TAB_TOOLS.shape.includes(tool)) return 'shape';
  if (tool === 'crop') return 'image';
  return 'select';
}

export function allMobileReachableTools(): ToolId[] {
  return [
    ...MOBILE_TAB_TOOLS.select,
    ...MOBILE_TAB_TOOLS.paint,
    ...MOBILE_TAB_TOOLS.shape,
    'crop',
  ];
}
