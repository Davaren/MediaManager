import { useMemo } from 'react';
import type { ReactNode } from 'react';
import type { PhotoSummary } from '../shared/types';
import { useAdaptiveToolbarOverflow } from '../hooks/useAdaptiveToolbarOverflow';
import {
  actionTitle,
  ACTION_GROUP_LABELS,
  buildPreviewActions,
  buildToolbarActions,
  groupPhotoActions,
  type PhotoActionHandlers,
  type ResolvedPhotoAction,
} from '../shared/photoActions';
import { MenuItem, MenuSeparator } from './ui/Menu';
import { ToolbarSeparator } from './ui/Toolbar';
import ToolbarOverflowButton from './ui/ToolbarOverflowButton';

export type PhotoActionBarSurface = 'preview' | 'preview-compact' | 'lightbox';

interface Props {
  photo: PhotoSummary;
  isPlayable: boolean;
  surface: PhotoActionBarSurface;
  handlers: PhotoActionHandlers;
  similarLoading?: boolean;
  tagMode?: boolean;
  onToggleTag?: () => void;
  copyOnly?: boolean;
  /** Extra buttons rendered after primary actions (e.g. Info, Close on lightbox). */
  trailing?: ReactNode;
}

function buttonClass(surface: PhotoActionBarSurface): string {
  return surface === 'preview' ? 'preview-action-btn' : 'toolbar-group-btn';
}

function renderActionButton(
  action: ReturnType<typeof buildPreviewActions>[number],
  btnClass: string,
  activeClass: string,
  surface: PhotoActionBarSurface,
  tagMode?: boolean,
) {
  return (
    <button
      key={action.id}
      type="button"
      className={`${btnClass}${action.variant === 'danger' ? ' photo-action-btn--danger' : ''}${action.id === 'tag' && tagMode ? activeClass : ''}`}
      disabled={action.disabled}
      title={actionTitle(action)}
      onClick={action.run}
    >
      {action.label}
    </button>
  );
}

function renderOverflowMenuItems(actions: ResolvedPhotoAction[]) {
  return actions.map((action, index) => {
    const prev = actions[index - 1];
    const showSep = prev && prev.group !== action.group;
    return (
      <span key={action.id}>
        {showSep && <MenuSeparator />}
        <MenuItem
          variant={action.variant === 'danger' ? 'danger' : 'default'}
          onSelect={action.run}
          disabled={action.disabled}
          shortcut={action.shortcut}
        >
          {action.label}
        </MenuItem>
      </span>
    );
  });
}

export default function PhotoActionBar({
  photo,
  isPlayable,
  surface,
  handlers,
  similarLoading,
  tagMode,
  onToggleTag,
  copyOnly,
  trailing,
}: Props) {
  const usePreviewActions =
    surface === 'preview' || surface === 'preview-compact' || surface === 'lightbox';
  const actions = (
    usePreviewActions
      ? buildPreviewActions({
          photo,
          isPlayable,
          similarLoading,
          handlers,
          tagMode,
          onToggleTag,
          copyOnly,
        })
      : buildToolbarActions({
          photo,
          isPlayable,
          similarLoading,
          handlers,
          copyOnly,
        })
  ).filter((action) => surface !== 'lightbox' || action.id !== 'aiAnalyze');

  const groups = groupPhotoActions(actions);
  const measureKey = useMemo(
    () => actions.map((a) => `${a.id}:${a.label}:${a.disabled ?? false}`).join('|'),
    [actions],
  );
  const { containerRef, measureRef, visibleCount } = useAdaptiveToolbarOverflow(
    surface === 'preview-compact' ? actions.length : 0,
    measureKey,
  );

  if (groups.length === 0 && !trailing) return null;

  const btnClass = buttonClass(surface);
  const activeClass = ' active';

  if (surface === 'preview-compact') {
    const visibleActions = actions.slice(0, visibleCount);
    const overflowActions = actions.slice(visibleCount);

    return (
      <div ref={containerRef} className="photo-action-bar photo-action-bar--compact">
        {visibleActions.length > 0 && (
          <div className="toolbar-group">
            {visibleActions.map((action) =>
              renderActionButton(action, btnClass, activeClass, surface, tagMode),
            )}
          </div>
        )}
        {overflowActions.length > 0 && (
          <>
            {visibleActions.length > 0 && <ToolbarSeparator />}
            <ToolbarOverflowButton label="More actions">{renderOverflowMenuItems(overflowActions)}</ToolbarOverflowButton>
          </>
        )}

        <div ref={measureRef} className="photo-action-bar-measure" aria-hidden>
          <div data-measure-count={0} />
          {actions.map((_, count) => (
            <div key={count} data-measure-count={count + 1}>
              <div className="toolbar-group">
                {actions.slice(0, count + 1).map((action) =>
                  renderActionButton(action, btnClass, activeClass, surface, tagMode),
                )}
              </div>
            </div>
          ))}
          <div data-measure-overflow-button>
            <button type="button" className="toolbar-group-btn" tabIndex={-1}>
              ⋯
            </button>
          </div>
          <div data-measure-overflow>
            <ToolbarSeparator />
            <button type="button" className="toolbar-group-btn" tabIndex={-1}>
              ⋯
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (surface === 'preview') {
    const dangerGroup = groups.find((g) => g[0]?.group === 'danger');
    const mainGroups = groups.filter((g) => g[0]?.group !== 'danger');

    return (
      <div className="photo-action-bar photo-action-bar--preview">
        {mainGroups.map((group) => {
          const label = ACTION_GROUP_LABELS[group[0].group];
          return (
            <div key={group.map((a) => a.id).join('-')} className="photo-action-bar-row">
              {label ? <span className="photo-action-bar-label">{label}</span> : <span />}
              <div className="photo-action-bar-buttons">
                {group.map((action) => renderActionButton(action, btnClass, activeClass, surface, tagMode))}
              </div>
            </div>
          );
        })}
        {dangerGroup && (
          <div className="photo-action-bar-row photo-action-bar-row--danger">
            <div className="photo-action-bar-buttons photo-action-bar-buttons--full">
              {dangerGroup.map((action) => renderActionButton(action, btnClass, activeClass, surface, tagMode))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="photo-action-bar">
      {groups.map((group, groupIndex) => (
        <span key={group.map((a) => a.id).join('-')} className="photo-action-bar-cluster">
          {groupIndex > 0 && <ToolbarSeparator />}
          <div className="toolbar-group">
            {group.map((action) => renderActionButton(action, btnClass, activeClass, surface, tagMode))}
          </div>
        </span>
      ))}
      {trailing}
    </div>
  );
}
