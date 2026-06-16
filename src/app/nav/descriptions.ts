export type ToolId = 'edit' | 'duplicates' | 'organize' | 'repair' | 'straighten';

export const ROOT_NAV_ITEMS = [
  { id: 'people', label: 'People', description: 'People, analyze, and review tabs' },
  { id: 'browse', label: 'Browse', description: 'All media and mounted locations' },
  { id: 'tools', label: 'Tools', description: 'Duplicate removal, organize, repair, straighten, and edit' },
  { id: 'settings', label: 'Settings', description: 'General and AI preferences' },
  { id: 'tasks', label: 'Tasks', description: 'Background tasks and progress' },
] as const;

export const TOOL_ITEMS: { id: ToolId; label: string; description: string }[] = [
  { id: 'duplicates', label: 'Duplicate removal', description: 'Find and remove duplicate photos' },
  { id: 'organize', label: 'Organize files', description: 'Move photos into dated folders' },
  { id: 'repair', label: 'Repair photos', description: 'Fix corrupted JPEG files' },
  { id: 'straighten', label: 'Straighten photos', description: 'Auto-detect and fix sideways photos' },
  { id: 'edit', label: 'Image editor', description: 'Pick a photo to edit' },
];

export const SETTINGS_ITEMS = [
  { id: 'general' as const, label: 'General', description: 'Theme, appearance, and cache' },
  { id: 'ai' as const, label: 'AI', description: 'Analysis and face recognition' },
];

export const BROWSE_PEOPLE = {
  id: 'people',
  label: 'People',
  description: 'People, analyze, and review tabs',
};

export const BROWSE_ALL = {
  id: 'all',
  label: 'All',
  description: 'Media from all mounted locations',
};

export function toolTitle(tool: ToolId): string {
  switch (tool) {
    case 'edit':
      return 'Image editor';
    case 'duplicates':
      return 'Duplicate removal';
    case 'organize':
      return 'Organize files';
    case 'repair':
      return 'Repair photos';
    case 'straighten':
      return 'Straighten photos';
  }
}
