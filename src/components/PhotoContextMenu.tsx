import { api } from '../api';
import { supportsOpenExternal, supportsRevealInExplorer } from '../platform';
import { isPlayableMedia } from '../shared/mediaKind';
import type { PhoneMessageLink, PhotoSummary } from '../shared/types';
import {
  buildContextMenuActions,
  groupContextMenuActions,
  type PhotoActionHandlers,
} from '../shared/photoActions';
import { Menu, MenuItem, MenuSeparator } from './ui/Menu';

export interface PhotoContextMenuState {
  photo: PhotoSummary;
  flatIndex: number;
  x: number;
  y: number;
  /** Snapshot of selection scope when the menu opened. */
  scopedIds: string[];
}

interface Props {
  state: PhotoContextMenuState;
  selectedCount?: number;
  onClose: () => void;
  onOpen: (photoId: string) => void;
  onPreview: (photoId: string) => void;
  onEditMetadata?: (photoId: string) => void;
  onEdit?: (photo: PhotoSummary) => void;
  onShowSimilar?: (photo: PhotoSummary) => void;
  onSendToFolder?: () => void;
  onAiAnalyze?: () => void;
  onDelete?: () => void;
  onSlideshow?: () => void;
  onRepair?: (photoId: string) => void;
  onViewInMessages?: (link: PhoneMessageLink) => void;
  onDownload?: () => void;
  downloadSelectionCount?: number;
  /** When true, labels the send action as copy instead of move. */
  copyOnly?: boolean;
  /** When > 1, shown in the menu label as the scoped selection count. */
  aiAnalyzeSelectionCount?: number;
  /** When > 1, shown in the menu label as the scoped selection count. */
  slideshowSelectionCount?: number;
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
  onViewInMessages,
  onDownload,
  downloadSelectionCount,
  copyOnly,
  slideshowSelectionCount,
  aiAnalyzeSelectionCount,
}: Props) {
  const { photo, x, y } = state;
  const isPlayable = isPlayableMedia(photo);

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
  };

  const actions = buildContextMenuActions({
    photo,
    isPlayable,
    selectedCount,
    copyOnly,
    downloadSelectionCount,
    aiAnalyzeSelectionCount,
    slideshowSelectionCount,
    handlers,
  });

  const groups = groupContextMenuActions(actions);

  const run = (action: () => void) => {
    action();
    onClose();
  };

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
