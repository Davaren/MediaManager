import type { PhotoSummary } from '../../../shared/types';
import type { PhotoActionHandlers } from '../../../shared/photoActions';
import { Menu, MenuItem, MenuSeparator } from '../../../components/ui/Menu';

export interface PersonViewerContext {
  thumbnailFaceId?: string;
  /** Highlighted face ids for this person on the current photo. */
  personFaceIdsOnPhoto: string[];
  onSetAvatar: (faceId: string) => void;
  onChooseThumbnail: () => void;
}

export interface PersonPhotoViewerContextMenuState {
  x: number;
  y: number;
}

interface Props {
  state: PersonPhotoViewerContextMenuState;
  photo: PhotoSummary;
  personContext: PersonViewerContext;
  isPlayable: boolean;
  canAnalyze: boolean;
  onClose: () => void;
  onOpenFullscreen: () => void;
  onClosePreview: () => void;
  handlers: Pick<
    PhotoActionHandlers,
    'onEdit' | 'onShowSimilar' | 'onAiAnalyze' | 'onDownload' | 'onDelete' | 'onEditMetadata'
  >;
}

export default function PersonPhotoViewerContextMenu({
  state,
  photo,
  personContext,
  isPlayable,
  canAnalyze,
  onClose,
  onOpenFullscreen,
  onClosePreview,
  handlers,
}: Props) {
  const { x, y } = state;
  const { thumbnailFaceId, personFaceIdsOnPhoto, onSetAvatar, onChooseThumbnail } = personContext;

  const run = (action: () => void) => {
    action();
    onClose();
  };

  const singleFaceId =
    personFaceIdsOnPhoto.length === 1 ? personFaceIdsOnPhoto[0] : undefined;
  const isCurrentAvatar = singleFaceId !== undefined && singleFaceId === thumbnailFaceId;
  const showPersonActions = personFaceIdsOnPhoto.length > 0;

  const editActions = [
    handlers.onEditMetadata && {
      label: 'Edit metadata',
      run: () => handlers.onEditMetadata!(photo.id),
    },
    handlers.onEdit && {
      label: 'Edit photo',
      run: () => handlers.onEdit!(photo),
    },
    !isPlayable &&
      handlers.onShowSimilar && {
        label: 'Show similar',
        run: () => handlers.onShowSimilar!(photo),
      },
    canAnalyze &&
      handlers.onAiAnalyze && {
        label: 'Analyze',
        run: () => handlers.onAiAnalyze!(),
      },
  ].filter(Boolean) as Array<{ label: string; run: () => void }>;

  const organizeActions = [
    handlers.onDownload && {
      label: 'Download',
      run: () => handlers.onDownload!(),
    },
    handlers.onDelete && {
      label: 'Delete',
      run: () => handlers.onDelete!(),
      danger: true,
    },
  ].filter(Boolean) as Array<{ label: string; run: () => void; danger?: boolean }>;

  return (
    <Menu open onClose={onClose} variant="context" anchor={{ mode: 'fixed', x, y }}>
      {showPersonActions && (
        <>
          {singleFaceId ? (
            <MenuItem
              disabled={isCurrentAvatar}
              onSelect={() => run(() => onSetAvatar(singleFaceId))}
            >
              {isCurrentAvatar ? 'Current avatar' : 'Set as avatar'}
            </MenuItem>
          ) : (
            <MenuItem onSelect={() => run(onChooseThumbnail)}>Choose thumbnail…</MenuItem>
          )}
          <MenuSeparator />
        </>
      )}

      <MenuItem shortcut="F" onSelect={() => run(onOpenFullscreen)}>
        Open full screen
      </MenuItem>
      <MenuItem onSelect={() => run(onClosePreview)}>Close preview</MenuItem>

      {editActions.length > 0 && (
        <>
          <MenuSeparator />
          {editActions.map((action) => (
            <MenuItem key={action.label} onSelect={() => run(action.run)}>
              {action.label}
            </MenuItem>
          ))}
        </>
      )}

      {organizeActions.length > 0 && (
        <>
          <MenuSeparator />
          {organizeActions.map((action) => (
            <MenuItem
              key={action.label}
              variant={action.danger ? 'danger' : 'default'}
              onSelect={() => run(action.run)}
            >
              {action.label}
            </MenuItem>
          ))}
        </>
      )}
    </Menu>
  );
}
