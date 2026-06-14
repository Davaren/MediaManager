import type { ReactNode } from 'react';
import type { PhotoSummary } from '../shared/types';
import {
  buildPreviewActions,
  buildToolbarActions,
  type PhotoActionHandlers,
} from '../shared/photoActions';

export type PhotoActionBarSurface = 'preview' | 'lightbox';

interface Props {
  photo: PhotoSummary;
  isPlayable: boolean;
  surface: PhotoActionBarSurface;
  handlers: PhotoActionHandlers;
  similarLoading?: boolean;
  tagMode?: boolean;
  onToggleTag?: () => void;
  /** Extra buttons rendered after primary actions (e.g. Info, Close on lightbox). */
  trailing?: ReactNode;
}

function buttonClass(surface: PhotoActionBarSurface): string {
  return surface === 'preview' ? 'preview-action-btn' : 'button-secondary';
}

export default function PhotoActionBar({
  photo,
  isPlayable,
  surface,
  handlers,
  similarLoading,
  tagMode,
  onToggleTag,
  trailing,
}: Props) {
  const actions =
    surface === 'preview'
      ? buildPreviewActions({
          photo,
          isPlayable,
          similarLoading,
          handlers,
          tagMode,
          onToggleTag,
        })
      : buildToolbarActions({
          photo,
          isPlayable,
          similarLoading,
          handlers,
        });

  if (actions.length === 0 && !trailing) return null;

  const btnClass = buttonClass(surface);
  const activeClass = surface === 'preview' ? ' active' : '';

  return (
    <>
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          className={`${btnClass}${action.id === 'tag' && tagMode && surface === 'preview' ? activeClass : ''}`}
          disabled={action.disabled}
          title={action.shortcut}
          onClick={action.run}
        >
          {action.label}
        </button>
      ))}
      {trailing}
    </>
  );
}
