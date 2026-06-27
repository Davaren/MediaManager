import { api } from '../api';
import { confirmAsync } from '../lib/globalFeedback';
import { supportsImageRepair, supportsImageStraighten, supportsOpenExternal, supportsRevealInExplorer } from '../platform';
import { isFaceAnalyzableMedia } from './mediaKind';
import { isRepairablePhoto } from './imageRepair';
import type { PhoneMessageLink, PhotoSummary } from './types';

function isAnalyzablePhoto(photo: PhotoSummary): boolean {
  return isFaceAnalyzableMedia(photo);
}

export type PhotoActionId =
  | 'open'
  | 'preview'
  | 'editMetadata'
  | 'tag'
  | 'edit'
  | 'similar'
  | 'slideshow'
  | 'viewInMessages'
  | 'aiAnalyze'
  | 'revert'
  | 'download'
  | 'sendToFolder'
  | 'repair'
  | 'straighten'
  | 'restoreStraighten'
  | 'clearNsfw'
  | 'delete'
  | 'reveal'
  | 'openExternal';

export type PhotoActionGroup = 'view' | 'edit' | 'enrich' | 'organize' | 'platform' | 'danger';

export interface PhotoActionHandlers {
  onOpen?: (photoId: string) => void;
  onPreview?: (photoId: string) => void;
  onEdit?: (photo: PhotoSummary) => void;
  onShowSimilar?: (photo: PhotoSummary) => void;
  onSlideshow?: () => void;
  onViewInMessages?: (link: PhoneMessageLink) => void;
  onDownload?: () => void;
  onSendToFolder?: () => void;
  onDelete?: () => void;
  onAiAnalyze?: () => void;
  onRevert?: (photoId: string) => void;
  onRepair?: (photoId: string) => void;
  onStraighten?: () => void;
  onRestoreStraighten?: (photoId: string) => void;
  onEditMetadata?: (photoId: string) => void;
}

export interface PhotoActionOptions {
  photo: PhotoSummary;
  isPlayable: boolean;
  selectedCount?: number;
  copyOnly?: boolean;
  similarLoading?: boolean;
  downloadSelectionCount?: number;
  aiAnalyzeSelectionCount?: number;
  slideshowSelectionCount?: number;
  straightenSelectionCount?: number;
  tagMode?: boolean;
  onToggleTag?: () => void;
  handlers: PhotoActionHandlers;
}

export interface ResolvedPhotoAction {
  id: PhotoActionId;
  label: string;
  group: PhotoActionGroup;
  variant?: 'default' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  shortcut?: string;
  run: () => void;
}

function countSuffix(count?: number) {
  return count !== undefined && count > 1 ? ` (${count})` : '';
}

export function sendToFolderLabel(copyOnly?: boolean, selectedCount = 1) {
  const base = copyOnly ? 'Copy to Folder' : 'Send to Folder';
  return selectedCount > 1 ? `${base} (${selectedCount})` : base;
}

export function buildContextMenuActions(opts: PhotoActionOptions): ResolvedPhotoAction[] {
  const {
    photo,
    isPlayable,
    selectedCount = 1,
    copyOnly,
    similarLoading,
    downloadSelectionCount,
    aiAnalyzeSelectionCount,
    slideshowSelectionCount,
    straightenSelectionCount,
    handlers,
  } = opts;

  const actions: ResolvedPhotoAction[] = [];

  if (handlers.onOpen) {
    actions.push({
      id: 'open',
      label: 'Open full screen',
      group: 'view',
      run: () => handlers.onOpen!(photo.id),
    });
  }
  if (handlers.onPreview) {
    actions.push({
      id: 'preview',
      label: 'Preview',
      group: 'view',
      run: () => handlers.onPreview!(photo.id),
    });
  }
  if (handlers.onEditMetadata) {
    actions.push({
      id: 'editMetadata',
      label: 'Edit metadata',
      group: 'edit',
      run: () => handlers.onEditMetadata!(photo.id),
    });
  } else if (handlers.onPreview) {
    actions.push({
      id: 'editMetadata',
      label: 'Edit metadata',
      group: 'edit',
      run: () => handlers.onPreview!(photo.id),
    });
  }
  if (!isPlayable && opts.onToggleTag) {
    actions.push({
      id: 'tag',
      label: opts.tagMode ? 'Cancel tag' : 'Tag person',
      group: 'edit',
      shortcut: 'T',
      run: opts.onToggleTag,
    });
  }
  if (!isPlayable && handlers.onEdit) {
    actions.push({
      id: 'edit',
      label: 'Edit',
      group: 'edit',
      run: () => handlers.onEdit!(photo),
    });
  }
  if (!isPlayable && handlers.onShowSimilar) {
    actions.push({
      id: 'similar',
      label: 'Show similar',
      group: 'edit',
      disabled: similarLoading,
      loading: similarLoading,
      run: () => handlers.onShowSimilar!(photo),
    });
  }
  if (handlers.onSlideshow) {
    actions.push({
      id: 'slideshow',
      label: `Slideshow${countSuffix(slideshowSelectionCount)}`,
      group: 'edit',
      run: handlers.onSlideshow,
    });
  }
  if (photo.backupSource === 'messages' && handlers.onViewInMessages) {
    actions.push({
      id: 'viewInMessages',
      label: 'View in Messages',
      group: 'enrich',
      run: () => {
        void api.getPhotoMessageLink(photo.id).then((link) => {
          if (link) handlers.onViewInMessages!(link);
        });
      },
    });
  }
  if (handlers.onAiAnalyze && isAnalyzablePhoto(photo)) {
    actions.push({
      id: 'aiAnalyze',
      label: `AI analyze${countSuffix(aiAnalyzeSelectionCount)}`,
      group: 'enrich',
      run: handlers.onAiAnalyze,
    });
  }
  if (photo.analysis?.isNsfw) {
    actions.push({
      id: 'clearNsfw',
      label: 'Clear NSFW flag',
      group: 'enrich',
      run: () => {
        void api.clearNsfwFlag({ photoIds: [photo.id] });
      },
    });
  }
  if (handlers.onDownload) {
    actions.push({
      id: 'download',
      label: `Download${countSuffix(downloadSelectionCount)}`,
      group: 'organize',
      run: handlers.onDownload,
    });
  }
  if (handlers.onSendToFolder) {
    actions.push({
      id: 'sendToFolder',
      label: sendToFolderLabel(copyOnly, selectedCount),
      group: 'organize',
      run: handlers.onSendToFolder,
    });
  }
  if (!isPlayable && photo.hasEdits) {
    actions.push({
      id: 'revert',
      label: 'Revert edits',
      group: 'organize',
      run: () => {
        void (async () => {
          const ok = await confirmAsync({
            message: 'Revert to the original? All edits will be lost.',
            destructive: true,
          });
          if (ok) void api.revertEdits(photo.id);
        })();
      },
    });
  }
  if (supportsImageRepair() && isRepairablePhoto(photo) && handlers.onRepair) {
    actions.push({
      id: 'repair',
      label: 'Repair photo',
      group: 'organize',
      run: () => handlers.onRepair!(photo.id),
    });
  }
  if (supportsImageStraighten() && isRepairablePhoto(photo) && handlers.onStraighten) {
    actions.push({
      id: 'straighten',
      label:
        straightenSelectionCount && straightenSelectionCount > 1
          ? `Auto straighten (${straightenSelectionCount})`
          : 'Auto straighten',
      group: 'organize',
      run: handlers.onStraighten,
    });
  }
  if (
    supportsImageStraighten() &&
    isRepairablePhoto(photo) &&
    handlers.onRestoreStraighten &&
    (selectedCount ?? 1) === 1
  ) {
    actions.push({
      id: 'restoreStraighten',
      label: 'Restore original (undo straighten)',
      group: 'organize',
      run: () => handlers.onRestoreStraighten!(photo.id),
    });
  }
  if (supportsRevealInExplorer()) {
    actions.push({
      id: 'reveal',
      label: 'Show in Explorer',
      group: 'platform',
      run: () => api.revealPhoto(photo.id),
    });
  }
  if (isPlayable && supportsOpenExternal()) {
    actions.push({
      id: 'openExternal',
      label: 'Open in default player',
      group: 'platform',
      run: () => api.openPhotoExternal(photo.id),
    });
  }
  if (handlers.onDelete) {
    actions.push({
      id: 'delete',
      label: `Delete${countSuffix(selectedCount)}`,
      group: 'danger',
      variant: 'danger',
      run: handlers.onDelete,
    });
  }

  return actions;
}

export function buildToolbarActions(opts: PhotoActionOptions): ResolvedPhotoAction[] {
  const { photo, isPlayable, similarLoading, handlers } = opts;
  const actions: ResolvedPhotoAction[] = [];

  if (!isPlayable && handlers.onEdit) {
    actions.push({
      id: 'edit',
      label: 'Edit',
      group: 'edit',
      shortcut: 'E',
      run: () => handlers.onEdit!(photo),
    });
  }
  if (!isPlayable && handlers.onShowSimilar) {
    actions.push({
      id: 'similar',
      label: similarLoading ? 'Searching…' : 'Similar',
      group: 'edit',
      disabled: similarLoading,
      loading: similarLoading,
      shortcut: 'S',
      run: () => handlers.onShowSimilar!(photo),
    });
  }
  if (handlers.onAiAnalyze && isAnalyzablePhoto(photo)) {
    actions.push({
      id: 'aiAnalyze',
      label: 'AI analyze',
      group: 'enrich',
      shortcut: 'A',
      run: handlers.onAiAnalyze,
    });
  }
  if (handlers.onSendToFolder) {
    actions.push({
      id: 'sendToFolder',
      label: sendToFolderLabel(opts.copyOnly, opts.selectedCount ?? 1),
      group: 'organize',
      run: handlers.onSendToFolder,
    });
  }
  if (!isPlayable && (photo.hasEdits || handlers.onRevert)) {
    actions.push({
      id: 'revert',
      label: 'Revert',
      group: 'organize',
      run: () => {
        if (handlers.onRevert) {
          handlers.onRevert(photo.id);
        } else {
          void (async () => {
            const ok = await confirmAsync({
              message: 'Revert to the original? All edits will be lost.',
              destructive: true,
            });
            if (ok) void api.revertEdits(photo.id);
          })();
        }
      },
    });
  }
  if (photo.fromBackup && handlers.onDownload) {
    actions.push({
      id: 'download',
      label: 'Download',
      group: 'organize',
      run: handlers.onDownload,
    });
  }
  if (supportsImageRepair() && isRepairablePhoto(photo) && handlers.onRepair) {
    actions.push({
      id: 'repair',
      label: 'Repair',
      group: 'organize',
      run: () => handlers.onRepair!(photo.id),
    });
  }
  if (supportsImageStraighten() && isRepairablePhoto(photo) && handlers.onStraighten) {
    actions.push({
      id: 'straighten',
      label: 'Straighten',
      group: 'organize',
      run: handlers.onStraighten,
    });
  }
  if (supportsImageStraighten() && isRepairablePhoto(photo) && handlers.onRestoreStraighten) {
    actions.push({
      id: 'restoreStraighten',
      label: 'Restore original',
      group: 'organize',
      run: () => handlers.onRestoreStraighten!(photo.id),
    });
  }
  if (supportsRevealInExplorer()) {
    actions.push({
      id: 'reveal',
      label: 'Show in Explorer',
      group: 'platform',
      run: () => api.revealPhoto(photo.id),
    });
  }
  if (isPlayable && supportsOpenExternal()) {
    actions.push({
      id: 'openExternal',
      label: 'Open in player',
      group: 'platform',
      run: () => api.openPhotoExternal(photo.id),
    });
  }
  if (handlers.onDelete) {
    actions.push({
      id: 'delete',
      label: 'Delete',
      group: 'danger',
      variant: 'danger',
      run: handlers.onDelete,
    });
  }

  return actions;
}

export function buildPreviewActions(opts: PhotoActionOptions): ResolvedPhotoAction[] {
  const toolbar = buildToolbarActions(opts);
  if (!opts.isPlayable && opts.onToggleTag) {
    return [
      {
        id: 'tag',
        label: opts.tagMode ? 'Cancel tag' : 'Tag person',
        group: 'edit',
        shortcut: 'T',
        run: opts.onToggleTag,
      },
      ...toolbar,
    ];
  }
  return toolbar;
}

export const SELECTION_ACTION_ORDER = ['download', 'export', 'sendToFolder', 'delete', 'clear'] as const;

export function selectionActionLabel(
  id: (typeof SELECTION_ACTION_ORDER)[number],
  copyOnly?: boolean,
): string {
  switch (id) {
    case 'download':
      return 'Download';
    case 'export':
      return 'Export…';
    case 'sendToFolder':
      return copyOnly ? 'Copy to Folder' : 'Send to Folder';
    case 'delete':
      return 'Delete';
    case 'clear':
      return 'Clear';
  }
}

const ACTION_GROUP_ORDER: PhotoActionGroup[] = ['view', 'edit', 'enrich', 'organize', 'platform', 'danger'];

export const ACTION_GROUP_LABELS: Record<PhotoActionGroup, string | null> = {
  view: null,
  edit: 'Edit',
  enrich: 'AI',
  organize: 'Organize',
  platform: 'File',
  danger: null,
};

/** Group photo actions for rendering with separators. */
export function groupPhotoActions(actions: ResolvedPhotoAction[]): ResolvedPhotoAction[][] {
  const groups: ResolvedPhotoAction[][] = [];
  for (const group of ACTION_GROUP_ORDER) {
    const items = actions.filter((a) => a.group === group);
    if (items.length > 0) groups.push(items);
  }
  return groups;
}

function actionTitle(action: ResolvedPhotoAction): string | undefined {
  return action.shortcut ? `${action.label} (${action.shortcut})` : undefined;
}

export { actionTitle };
