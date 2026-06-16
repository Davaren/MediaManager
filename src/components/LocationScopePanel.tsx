import { useEffect, useRef, useState, type ReactNode } from 'react';
import { buildLocationTree } from '../locations';
import { locationDisplayName } from '../format';
import { useLocationCounts } from '../hooks/useLocationCounts';
import { useLongPress } from '../hooks/useLongPress';
import { useBackgroundTasks } from '../context/BackgroundTasks';
import { useViewport } from '../hooks/useViewport';
import { supportsAiAnalysis } from '../platform';
import { BROWSE_ALL, BROWSE_PEOPLE } from '../app/nav/descriptions';
import { NavIcon, locationNavIconId } from '../navigation/NavIcon';
import type { ManagedLocation } from '../shared/types';

function formatFileCount(count: number): string {
  return count.toLocaleString();
}

function locationDescription(loc: ManagedLocation): string {
  if (loc.kind === 'ios-backup') return 'iPhone backup';
  if (loc.kind === 'android-backup') return 'Android backup';
  return 'Mounted media folder';
}

export interface LocationScopePanelProps {
  locations: ManagedLocation[];
  locationFilter: string;
  locationDropActive: boolean;
  locationDropError: string | null;
  handleLocationDragEnter: (e: React.DragEvent) => void;
  handleLocationDragOver: (e: React.DragEvent) => void;
  handleLocationDragLeave: (e: React.DragEvent) => void;
  handleLocationDrop: (e: React.DragEvent) => void;
  addLocation: (path?: string) => void;
  renamingLocationId: string | null;
  renameDraft: string;
  setRenameDraft: (value: string) => void;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  locationClickTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  onLocationSelect: (loc: ManagedLocation) => void;
  onSelectAllLocations?: () => void;
  onPeopleSelect?: () => void;
  activeLeafId?: string | null;
  peopleReviewBadge?: number;
  handleLocationContextMenu: (e: React.MouseEvent, loc: ManagedLocation) => void;
  handleLocationLongPress?: (loc: ManagedLocation) => void;
  startLocationRename: (loc: ManagedLocation) => void;
  commitLocationRename: () => void;
  cancelLocationRename: () => void;
  isLocationActive: (loc: ManagedLocation) => boolean;
  compactLayout?: boolean;
  className?: string;
}

export default function LocationScopePanel({
  locations,
  locationFilter,
  locationDropActive,
  locationDropError,
  handleLocationDragEnter,
  handleLocationDragOver,
  handleLocationDragLeave,
  handleLocationDrop,
  addLocation,
  renamingLocationId,
  renameDraft,
  setRenameDraft,
  renameInputRef,
  locationClickTimerRef,
  onLocationSelect,
  onSelectAllLocations,
  onPeopleSelect,
  activeLeafId,
  peopleReviewBadge = 0,
  handleLocationContextMenu,
  handleLocationLongPress,
  startLocationRename,
  commitLocationRename,
  cancelLocationRename,
  isLocationActive,
  compactLayout = false,
  className,
}: LocationScopePanelProps) {
  const { tasks, findTask } = useBackgroundTasks();
  const analysisRunning = findTask('ai-analysis', 'running') != null;
  const locationCounts = useLocationCounts();
  const { touchPrimary } = useViewport();
  const locationLongPressTargetRef = useRef<ManagedLocation | null>(null);
  const { longPressHandlers: locationLongPressHandlers } = useLongPress({
    onLongPress: () => {
      const loc = locationLongPressTargetRef.current;
      if (loc) handleLocationLongPress?.(loc);
    },
    disabled: !touchPrimary || !handleLocationLongPress,
  });

  const [collapsedBranchIds, setCollapsedBranchIds] = useState<Set<string>>(() => new Set());

  const toggleBranch = (id: string) => {
    setCollapsedBranchIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  useEffect(() => {
    const activeLoc = locations.find((loc) => isLocationActive(loc));
    if (!activeLoc?.parentId) return;
    setCollapsedBranchIds((prev) => {
      const next = new Set(prev);
      let parentId: string | undefined = activeLoc.parentId;
      while (parentId) {
        next.delete(parentId);
        parentId = locations.find((loc) => loc.id === parentId)?.parentId;
      }
      return next;
    });
  }, [locations, isLocationActive]);

  const renderLocationItem = (
    loc: ManagedLocation,
    isChild: boolean,
    leading?: ReactNode,
  ) => {
    const scanTask = [...tasks.values()].find(
      (task) => task.kind === 'source-scan' && task.status === 'running' && task.locationId === loc.id,
    );
    const isScanning = !!scanTask;
    const indexedCount = locationCounts?.byLocation[loc.id] ?? 0;
    const displayCount =
      isScanning && scanTask?.progress && scanTask.progress.done > 0
        ? scanTask.progress.done
        : indexedCount;

    return (
      <div
        key={loc.id}
        className={`location-scope-item${isChild ? ' is-child' : ''}`}
        title={loc.path}
      >
        {leading}
        <button
          type="button"
          className={`nav-menu-btn nav-menu-btn--location${isLocationActive(loc) ? ' active' : ''}`}
          onClick={() => onLocationSelect(loc)}
          onContextMenu={(e) => handleLocationContextMenu(e, loc)}
          {...(touchPrimary && handleLocationLongPress
            ? {
                onPointerDown: (e: React.PointerEvent) => {
                  locationLongPressTargetRef.current = loc;
                  locationLongPressHandlers.onPointerDown(e);
                },
                onPointerMove: locationLongPressHandlers.onPointerMove,
                onPointerUp: locationLongPressHandlers.onPointerUp,
                onPointerCancel: locationLongPressHandlers.onPointerCancel,
              }
            : {})}
        >
          <span className="nav-menu-icon" aria-hidden>
            <NavIcon id={locationNavIconId(loc)} />
          </span>
          {renamingLocationId === loc.id ? (
            <span className="nav-menu-text">
              <input
                ref={renameInputRef}
                className="location-name-input"
                value={renameDraft}
                aria-label="Location name"
                onChange={(e) => setRenameDraft(e.target.value)}
                onBlur={commitLocationRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitLocationRename();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelLocationRename();
                  }
                  e.stopPropagation();
                }}
                onClick={(e) => e.stopPropagation()}
              />
            </span>
          ) : (
            <span className="nav-menu-text">
              <span
                className="nav-menu-label"
                title="Double-click to rename"
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (locationClickTimerRef.current) {
                    clearTimeout(locationClickTimerRef.current);
                    locationClickTimerRef.current = null;
                  }
                  startLocationRename(loc);
                }}
              >
                {locationDisplayName(loc)}
                {loc.backupMeta?.locked ? ' (locked)' : ''}
                {isScanning && (
                  <span className="location-scanning" aria-label="Scanning">
                    {' '}
                    ⟳
                  </span>
                )}
              </span>
              <span className="nav-menu-desc">{locationDescription(loc)}</span>
            </span>
          )}
          {(displayCount > 0 || isScanning) && (
            <span
              className={`nav-menu-meta${isScanning ? ' is-scanning' : ''}`}
              title={
                isScanning
                  ? `${formatFileCount(displayCount)} files found so far`
                  : `${formatFileCount(displayCount)} indexed files`
              }
            >
              {formatFileCount(displayCount)}
            </span>
          )}
        </button>
      </div>
    );
  };

  const showPeople = supportsAiAnalysis();

  return (
    <div
      className={['location-scope-panel', className].filter(Boolean).join(' ')}
      {...(compactLayout
        ? {}
        : {
            onDragEnter: handleLocationDragEnter,
            onDragOver: handleLocationDragOver,
            onDragLeave: handleLocationDragLeave,
            onDrop: handleLocationDrop,
          })}
    >
      <div
        className={`location-scope-body${!compactLayout && locationDropActive ? ' location-drop-active' : ''}`}
      >
        <div className="location-list">
          {showPeople && (
            <button
              type="button"
              className={`nav-menu-btn${activeLeafId === 'people' ? ' active' : ''}`}
              onClick={() => onPeopleSelect?.()}
            >
              <span className="nav-menu-icon" aria-hidden>
                <NavIcon id="people" />
              </span>
              <span className="nav-menu-text">
                <span className="nav-menu-label">
                  {BROWSE_PEOPLE.label}
                  {analysisRunning && (
                    <span className="location-scanning" aria-label="Analysis running">
                      {' '}
                      ⟳
                    </span>
                  )}
                </span>
                <span className="nav-menu-desc">{BROWSE_PEOPLE.description}</span>
              </span>
              {peopleReviewBadge > 0 ? (
                <span className="nav-menu-badge" aria-label={`${peopleReviewBadge} pending`}>
                  {peopleReviewBadge}
                </span>
              ) : null}
            </button>
          )}
          <button
            type="button"
            className={`nav-menu-btn${activeLeafId === 'all' ? ' active' : ''}`}
            onClick={() => onSelectAllLocations?.()}
          >
            <span className="nav-menu-icon" aria-hidden>
              <NavIcon id="all-locations" />
            </span>
            <span className="nav-menu-text">
              <span className="nav-menu-label">All locations</span>
              <span className="nav-menu-desc">{BROWSE_ALL.description}</span>
            </span>
            {locationCounts != null && locationCounts.total > 0 && (
              <span className="nav-menu-meta">{formatFileCount(locationCounts.total)}</span>
            )}
          </button>
          {locations.length === 0 && (
            <div className="location-empty">
              {compactLayout
                ? 'No locations yet. Use Add folder below.'
                : 'No locations yet. Add a folder below, or drag one here.'}
            </div>
          )}
          {!compactLayout && locationDropActive && (
            <div className="location-drop-hint">Drop folder to add</div>
          )}
          {locationDropError && <div className="location-drop-error">{locationDropError}</div>}
          {buildLocationTree(locations).map(({ location: loc, children }) => {
            const hasChildren = children.length > 0;
            const branchExpanded = !collapsedBranchIds.has(loc.id);
            const branchLabel = locationDisplayName(loc);

            return (
              <div key={loc.id} className="location-tree-node">
                {renderLocationItem(
                  loc,
                  false,
                  hasChildren ? (
                    <button
                      type="button"
                      className="nav-collapse-toggle location-branch-toggle"
                      aria-expanded={branchExpanded}
                      aria-label={branchExpanded ? `Collapse ${branchLabel}` : `Expand ${branchLabel}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleBranch(loc.id);
                      }}
                    >
                      {branchExpanded ? '▾' : '▸'}
                    </button>
                  ) : undefined,
                )}
                {hasChildren && branchExpanded && (
                  <div className="location-children">
                    {children.map((child) => renderLocationItem(child, true))}
                  </div>
                )}
              </div>
            );
          })}
          <button type="button" className="nav-menu-btn nav-menu-btn--add" onClick={() => addLocation()}>
            <span className="nav-menu-icon" aria-hidden>
              <NavIcon id="add" />
            </span>
            <span className="nav-menu-text">
              <span className="nav-menu-label">Add folder</span>
              <span className="nav-menu-desc">Mount a folder or phone backup</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
