export type ToolId = 'edit' | 'repair' | 'straighten' | 'duplicates' | 'organize' | 'analyze' | 'embed-metadata' | 'phone-backup-export';

export const ROOT_NAV_ITEMS = [
  { id: 'browse', label: 'Browse', description: 'All media and mounted locations' },
  { id: 'people', label: 'People', description: 'People, analyze, and review tabs' },
  { id: 'tools', label: 'Tools', description: 'Image editor, repair, straighten, deduplicate, organize, and AI analysis' },
  { id: 'settings', label: 'Settings', description: 'General, AI, and dev debug (modular layout)' },
  { id: 'tasks', label: 'Tasks', description: 'Background tasks and progress' },
] as const;

export const TOOL_ITEMS: { id: ToolId; label: string; description: string }[] = [
  { id: 'edit', label: 'Image editor', description: 'Pick a photo to edit' },
  { id: 'repair', label: 'Repair photos', description: 'Fix corrupted JPEG files' },
  { id: 'straighten', label: 'Straighten photos', description: 'Auto-detect and fix sideways photos' },
  { id: 'duplicates', label: 'Duplicate removal', description: 'Find and remove duplicate photos' },
  { id: 'organize', label: 'Organize files', description: 'Move photos into dated folders' },
  { id: 'analyze', label: 'AI analysis', description: 'Detect faces, scenes, and captions' },
  { id: 'embed-metadata', label: 'Embed metadata', description: 'Write app metadata into original files' },
  { id: 'phone-backup-export', label: 'Export phone backups', description: 'Export or merge phone backups into a browsable folder' },
];

const SETTINGS_ITEMS_BASE = [
  { id: 'general' as const, label: 'General', description: 'Theme, library behavior, places, and storage' },
  { id: 'ai' as const, label: 'AI', description: 'Analysis and face recognition' },
] as const;

export const SETTINGS_ITEMS = [
  ...SETTINGS_ITEMS_BASE,
  ...(import.meta.env.DEV
    ? [{ id: 'debug' as const, label: 'Debug', description: 'Module layout, startup loads, orchestration (Ctrl+Shift+D)' }]
    : []),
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
    case 'repair':
      return 'Repair photos';
    case 'straighten':
      return 'Straighten photos';
    case 'duplicates':
      return 'Duplicate removal';
    case 'organize':
      return 'Organize files';
    case 'analyze':
      return 'AI analysis';
    case 'embed-metadata':
      return 'Embed metadata';
    case 'phone-backup-export':
      return 'Export phone backups';
  }
}
