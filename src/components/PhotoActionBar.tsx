import { useCallback, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { PhotoSummary } from '../shared/types';
import {
  actionTitle,
  ACTION_GROUP_LABELS,
  buildPreviewActions,
  buildToolbarActions,
  groupPhotoActions,
  splitPreviewActions,
  type PhotoActionHandlers,
} from '../shared/photoActions';
import { Menu, MenuItem, MenuSeparator } from './ui/Menu';
import { ToolbarSeparator } from './ui/Toolbar';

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
  const [overflowOpen, setOverflowOpen] = useState(false);
  const overflowBtnRef = useRef<HTMLButtonElement>(null);

  const actions =
    surface === 'preview' || surface === 'preview-compact'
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
        });

  const groups = groupPhotoActions(actions);
  const { primary, overflow } = useMemo(() => splitPreviewActions(actions), [actions]);

  const closeOverflow = useCallback(() => setOverflowOpen(false), []);

  if (groups.length === 0 && !trailing) return null;

  const btnClass = buttonClass(surface);
  const activeClass = ' active';

  if (surface === 'preview-compact') {
    return (
      <div className="photo-action-bar photo-action-bar--compact">
        <div className="toolbar-group">
          {primary.map((action) => renderActionButton(action, btnClass, activeClass, surface, tagMode))}
        </div>
        {overflow.length > 0 && (
          <>
            <ToolbarSeparator />
            <button
              ref={overflowBtnRef}
              type="button"
              className="toolbar-group-btn"
              title="More actions"
              aria-label="More actions"
              aria-haspopup="menu"
              aria-expanded={overflowOpen}
              onClick={() => setOverflowOpen((v) => !v)}
            >
              ⋯
            </button>
            <Menu
              open={overflowOpen}
              onClose={closeOverflow}
              variant="dropdown"
              anchor={{ mode: 'anchored', triggerRef: overflowBtnRef, align: 'right' }}
              align="right"
              dismissOnScroll={false}
            >
              {overflow.map((action, index) => {
                const prev = overflow[index - 1];
                const showSep = prev && prev.group !== action.group;
                return (
                  <span key={action.id}>
                    {showSep && <MenuSeparator />}
                    <MenuItem
                      variant={action.variant === 'danger' ? 'danger' : 'default'}
                      onSelect={() => {
                        action.run();
                        closeOverflow();
                      }}
                      disabled={action.disabled}
                      shortcut={action.shortcut}
                    >
                      {action.label}
                    </MenuItem>
                  </span>
                );
              })}
            </Menu>
          </>
        )}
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
