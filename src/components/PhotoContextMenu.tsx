import { supportsOpenExternal, supportsRevealInExplorer } from '../platform';
import { isPlayableMedia } from '../shared/mediaKind';
import { primaryLivePhotoForDisplay } from '../shared/livePhotoView';
import type { PhoneMessageLink, PhotoSummary } from '../shared/types';
import {
  buildContextMenuActions,
  groupPhotoActions,
  type PhotoActionHandlers,
} from '../shared/photoActions';
import { useStraightenBackupAvailable } from '../hooks/useStraightenBackupAvailable';
import { Menu, MenuItem, MenuSeparator } from './ui/Menu';
import ActionSheet, { ActionSheetButton } from './ui/ActionSheet';

export interface PhotoContextMenuState {
  photo: PhotoSummary;
  flatIndex: number;
  x: number;
  y: number;
  /** Snapshot of selection scope when the menu opened. */
  scopedIds: string[];
  /** When true, render as bottom action sheet (touch long-press). */
  touch?: boolean;
}

interface Props {
  state: PhotoContextMenuState;
  selectedCount?: number;
  onClose: () => void;
  onOpen: (photoId: string) => void;
  onPreview?: (photoId: string) => void;
  onEditMetadata?: (photoId: string) => void;
  onEdit?: (photo: PhotoSummary) => void;
  onShowSimilar?: (photo: PhotoSummary) => void;
  onSendToFolder?: () => void;
  onAiAnalyze?: () => void;
  onDelete?: () => void;
  onSlideshow?: () => void;
  onRepair?: (photoId: string) => void;
  onStraighten?: () => void;
  onRestoreStraighten?: (photoId: string) => void;
  onViewInMessages?: (link: PhoneMessageLink) => void;
  onDownload?: () => void;
  downloadSelectionCount?: number;
  /** When true, labels the send action as copy instead of move. */
  copyOnly?: boolean;
  /** When > 1, shown in the menu label as the scoped selection count. */
  aiAnalyzeSelectionCount?: number;
  /** When > 1, shown in the menu label as the scoped selection count. */
  slideshowSelectionCount?: number;
  straightenSelectionCount?: number;
  tagMode?: boolean;
  onToggleTag?: () => void;
  /** Resolve bundle members — display actions target the primary still. */
  getPhoto?: (id: string) => PhotoSummary | undefined;
}

export default function PhotoContextMenu({
  state,
  selectedCount = 0,
  onClose,
  onOpen,
  onPreview,
  onEditMetadata,
  onEdit,
  onShowSimilar,
  onSendToFolder,
  onAiAnalyze,
  onDelete,
  onSlideshow,
  onRepair,
  onStraighten,
  onRestoreStraighten,
  onViewInMessages,
  onDownload,
  downloadSelectionCount,
  copyOnly,
  slideshowSelectionCount,
  aiAnalyzeSelectionCount,
  straightenSelectionCount,
  tagMode,
  onToggleTag,
  getPhoto,
}: Props) {
  const { photo, x, y, touch } = state;
  const displayPhoto = getPhoto ? primaryLivePhotoForDisplay(photo, getPhoto) ?? photo : photo;
  const isPlayable = isPlayableMedia(displayPhoto);
  const straightenBackupAvailable = useStraightenBackupAvailable(displayPhoto, !!onRestoreStraighten);

  const handlers: PhotoActionHandlers = {
    onOpen,
    onPreview,
    onEditMetadata,
    onEdit,
    onShowSimilar,
    onSlideshow,
    onViewInMessages,
    onAiAnalyze,
    onDownload,
    onSendToFolder,
    onDelete,
    onRepair,
    onStraighten,
    onRestoreStraighten:
      straightenBackupAvailable && onRestoreStraighten ? onRestoreStraighten : undefined,
  };

  const actions = buildContextMenuActions({
    photo: displayPhoto,
    isPlayable,
    selectedCount,
    copyOnly,
    downloadSelectionCount,
    aiAnalyzeSelectionCount,
    slideshowSelectionCount,
    straightenSelectionCount,
    tagMode,
    onToggleTag,
    handlers,
  });

  const groups = groupPhotoActions(actions);

  const run = (action: () => void) => {
    action();
    onClose();
  };

  if (touch) {
    return (
      <ActionSheet open title={displayPhoto.name} onClose={onClose}>
        {groups.map((group, groupIndex) => (
          <span key={group.map((a) => a.id).join('-')}>
            {groupIndex > 0 && <div className="action-sheet-separator" role="separator" />}
            {group.map((action) => (
              <ActionSheetButton
                key={action.id}
                variant={action.variant === 'danger' ? 'danger' : 'default'}
                onClick={() => {
                  if (action.disabled) return;
                  run(action.run);
                }}
              >
                {action.label}
                {action.shortcut ? ` (${action.shortcut})` : ''}
              </ActionSheetButton>
            ))}
          </span>
        ))}
      </ActionSheet>
    );
  }

  return (
    <Menu open onClose={onClose} variant="context" anchor={{ mode: 'fixed', x, y }}>
      {groups.map((group, groupIndex) => (
        <span key={group.map((a) => a.id).join('-')}>
          {groupIndex > 0 && <MenuSeparator />}
          {group.map((action) => (
            <MenuItem
              key={action.id}
              variant={action.variant === 'danger' ? 'danger' : 'default'}
              disabled={action.disabled}
              shortcut={action.shortcut}
              onSelect={() => run(action.run)}
            >
              {action.label}
            </MenuItem>
          ))}
        </span>
      ))}
    </Menu>
  );
}
