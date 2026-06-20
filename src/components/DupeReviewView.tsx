import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  deleteActionLabel,
  deleteConfirmMessage,
} from '../deleteCopy';
import { formatBytes, formatDate } from '../format';
import { useResize } from '../hooks/useResize';
import { useViewport } from '../hooks/useViewport';
import { confirmAsync, toastError } from '../lib/globalFeedback';
import { thumbUrl } from '../mediaUrls';
import { isCompactLayout, supportsRecycleBin } from '../platform';
import { loadLayoutPrefs, PREVIEW_PANEL_MAX_WIDTH, PREVIEW_PANEL_MIN_WIDTH, updateLayoutPrefs } from '../shared/layoutPrefs';
import type { DupeGroup, PhotoSummary, TrashResult } from '../shared/types';
import Lightbox, { type LightboxHandlers } from './Lightbox';
import PreviewPane, { type PreviewPaneHandlers } from './PreviewPane';
import PreviewSheet from './PreviewSheet';
import ResizeHandle from './ResizeHandle';
import ToolbarOverflowButton from './ui/ToolbarOverflowButton';
import { MenuItem } from './ui/Menu';

const CLICK_DELAY_MS = 250;

type KeepMode = 'largest' | 'oldest' | 'newest';

function bestToKeep(
  photoIds: string[],
  photosById: ReadonlyMap<string, PhotoSummary>,
  mode: KeepMode,
): string {
  const photos = photoIds
    .map((id) => photosById.get(id))
    .filter((p): p is PhotoSummary => !!p);
  if (photos.length === 0) return photoIds[0];
  const keep = photos.reduce((best, p) => {
    if (mode === 'largest') {
      if (p.size !== best.size) return p.size > best.size ? p : best;
      return p.mtimeMs < best.mtimeMs ? p : best;
    }
    if (mode === 'oldest') return p.mtimeMs < best.mtimeMs ? p : best;
    return p.mtimeMs > best.mtimeMs ? p : best;
  });
  return keep.id;
}

function groupMemberIds(
  group: DupeGroup,
  photosById: ReadonlyMap<string, PhotoSummary>,
): string[] {
  const visible = group.photoIds.filter((id) => photosById.has(id));
  return visible.length > 0 ? visible : group.photoIds;
}

function enforceMinimumKeepPerGroup(
  groups: DupeGroup[],
  selected: Set<string>,
  photosById: ReadonlyMap<string, PhotoSummary>,
  mode: KeepMode,
): Set<string> {
  const next = new Set(selected);
  let changed = true;
  while (changed) {
    changed = false;
    for (const group of groups) {
      const ids = groupMemberIds(group, photosById);
      if (ids.length === 0) continue;
      if (ids.every((id) => next.has(id))) {
        next.delete(bestToKeep(ids, photosById, mode));
        changed = true;
      }
    }
  }
  return next;
}

function autoSelect(
  groups: DupeGroup[],
  photosById: ReadonlyMap<string, PhotoSummary>,
  mode: KeepMode,
): Set<string> {
  const selected = new Set<string>();
  for (const group of groups) {
    const ids = groupMemberIds(group, photosById);
    const keepId = bestToKeep(ids, photosById, mode);
    for (const id of ids) {
      if (id !== keepId) selected.add(id);
    }
  }
  return enforceMinimumKeepPerGroup(groups, selected, photosById, mode);
}

function trashMarkedInGroup(
  group: DupeGroup,
  photosById: ReadonlyMap<string, PhotoSummary>,
  trashMarked: Set<string>,
): string[] {
  return groupMemberIds(group, photosById).filter((id) => trashMarked.has(id));
}

function photoIdsInGroups(groups: DupeGroup[]): Set<string> {
  const ids = new Set<string>();
  for (const group of groups) {
    for (const id of group.photoIds) ids.add(id);
  }
  return ids;
}

function trashMarkedInScope(
  groups: DupeGroup[],
  photosById: ReadonlyMap<string, PhotoSummary>,
  trashMarked: Set<string>,
): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    for (const id of trashMarkedInGroup(group, photosById, trashMarked)) {
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
  }
  return ids;
}

function applyTrashedToDupeGroups(groups: DupeGroup[], trashedIds: string[]): DupeGroup[] {
  const trashed = new Set(trashedIds);
  return groups
    .map((group) => ({
      ...group,
      photoIds: group.photoIds.filter((id) => !trashed.has(id)),
    }))
    .filter((group) => group.photoIds.length >= 2);
}

const KEEP_MODES: KeepMode[] = ['largest', 'oldest', 'newest'];

type DupeResultTab = 'all' | 'exact' | 'similar';

function dupeTabLabel(tab: DupeResultTab): string {
  if (tab === 'exact') return 'Exact';
  if (tab === 'similar') return 'Similar';
  return 'All';
}

function groupsForTab(groups: DupeGroup[], tab: DupeResultTab): DupeGroup[] {
  if (tab === 'exact') return groups.filter((g) => g.type === 'exact');
  if (tab === 'similar') return groups.filter((g) => g.type === 'similar');
  return groups;
}

function reviewGroupSummary(tab: DupeResultTab, count: number): string {
  if (tab === 'exact') {
    return `${count} exact duplicate group${count === 1 ? '' : 's'}`;
  }
  if (tab === 'similar') {
    return `${count} similar group${count === 1 ? '' : 's'}`;
  }
  return `${count} duplicate group${count === 1 ? '' : 's'}`;
}

function applyKeepScopeLabel(tab: DupeResultTab): string {
  if (tab === 'all') return 'Apply to all, keeping:';
  return `Apply to ${dupeTabLabel(tab).toLowerCase()} tab, keeping:`;
}

function tabSelectionSummary(tab: DupeResultTab, count: number): string {
  const tabLabel = tab === 'all' ? '' : ` in ${dupeTabLabel(tab).toLowerCase()} tab`;
  return `${count} file${count === 1 ? '' : 's'} selected${tabLabel}`;
}

function keepModeLabel(mode: KeepMode): string {
  return mode[0].toUpperCase() + mode.slice(1);
}

function groupDeleteLabel(count: number): string {
  if (count > 0) return deleteActionLabel(count);
  return supportsRecycleBin() ? 'Move to Recycle Bin' : 'Delete permanently';
}

interface DupePhotoCellProps {
  photo: PhotoSummary;
  flatIndex: number;
  isTrashMarked: boolean;
  isFocused: boolean;
  onCellClick: (
    photo: PhotoSummary,
    flatIndex: number,
    e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  ) => void;
  onCellDoubleClick: (photoId: string) => void;
  onToggleTrash: (photoId: string) => void;
  onPreview: (photoId: string) => void;
}

const DupePhotoCell = memo(function DupePhotoCell({
  photo,
  flatIndex,
  isTrashMarked,
  isFocused,
  onCellClick,
  onCellDoubleClick,
  onToggleTrash,
  onPreview,
}: DupePhotoCellProps) {
  return (
    <div
      className={`dupe-photo${isFocused ? ' focused' : ''}${isTrashMarked ? ' trash-marked' : ''}`}
      role="button"
      tabIndex={0}
      onClick={(e) => onCellClick(photo, flatIndex, e)}
      onDoubleClick={() => onCellDoubleClick(photo.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onPreview(photo.id);
        else if (e.key === ' ') {
          e.preventDefault();
          onCellDoubleClick(photo.id);
        }
      }}
      title={photo.name}
    >
      <button
        type="button"
        className={`dupe-check${isTrashMarked ? ' checked' : ''}`}
        role="checkbox"
        aria-checked={isTrashMarked}
        aria-label={
          isTrashMarked ? `Keep ${photo.name}` : `Mark ${photo.name} for deletion`
        }
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          onToggleTrash(photo.id);
        }}
      >
        {isTrashMarked ? '✓' : ''}
      </button>

      <img src={thumbUrl(photo.id, photo.editUpdatedAt)} alt={photo.name} decoding="async" />

      {!isTrashMarked && <span className="keep-tag">KEEP</span>}

      <div className="meta">
        <div className="name">{photo.name}</div>
        <div className="sub">
          {formatBytes(photo.size)} · {formatDate(photo.mtimeMs)}
        </div>
      </div>
    </div>
  );
});

interface DupeGroupCardProps {
  group: DupeGroup;
  showTypeBadge?: boolean;
  photosById: ReadonlyMap<string, PhotoSummary>;
  flatIndexById: Map<string, number>;
  trashMarked: Set<string>;
  previewPhotoId: string | null;
  focusIds: Set<string>;
  trashDisabled: boolean;
  onDeleteGroup: (groupId: string) => void;
  onCellClick: DupePhotoCellProps['onCellClick'];
  onCellDoubleClick: DupePhotoCellProps['onCellDoubleClick'];
  onToggleTrash: DupePhotoCellProps['onToggleTrash'];
  onPreview: DupePhotoCellProps['onPreview'];
}

const DupeGroupCard = memo(function DupeGroupCard({
  group,
  showTypeBadge = true,
  photosById,
  flatIndexById,
  trashMarked,
  previewPhotoId,
  focusIds,
  trashDisabled,
  onDeleteGroup,
  onCellClick,
  onCellDoubleClick,
  onToggleTrash,
  onPreview,
}: DupeGroupCardProps) {
  const markedIds = useMemo(
    () => trashMarkedInGroup(group, photosById, trashMarked),
    [group, photosById, trashMarked],
  );

  return (
    <div className="dupe-group">
      <div className="dupe-group-header">
        {showTypeBadge && (
          <span className={`badge ${group.type}`}>
            {group.type === 'exact' ? 'Exact duplicates' : 'Visually similar'}
          </span>
        )}
        <span className="zoom-hint">{group.photoIds.length} files</span>
        <div className="dupe-group-actions">
          <button
            type="button"
            className="button-danger dupe-group-delete"
            disabled={markedIds.length === 0 || trashDisabled}
            onClick={() => onDeleteGroup(group.id)}
          >
            {groupDeleteLabel(markedIds.length)}
          </button>
        </div>
      </div>
      <div className="dupe-photos">
        {group.photoIds.map((photoId) => {
          const photo = photosById.get(photoId);
          if (!photo) return null;

          return (
            <DupePhotoCell
              key={photo.id}
              photo={photo}
              flatIndex={flatIndexById.get(photo.id) ?? 0}
              isTrashMarked={trashMarked.has(photo.id)}
              isFocused={previewPhotoId === photo.id || focusIds.has(photo.id)}
              onCellClick={onCellClick}
              onCellDoubleClick={onCellDoubleClick}
              onToggleTrash={onToggleTrash}
              onPreview={onPreview}
            />
          );
        })}
      </div>
    </div>
  );
});

interface DupeReviewFooterProps {
  tabMarkedIds: string[];
  photosById: ReadonlyMap<string, PhotoSummary>;
  tab: DupeResultTab;
  trashDisabled: boolean;
  onConfirmTrash: () => void;
}

const DupeReviewFooter = memo(function DupeReviewFooter({
  tabMarkedIds,
  photosById,
  tab,
  trashDisabled,
  onConfirmTrash,
}: DupeReviewFooterProps) {
  const selectedBytes = useMemo(() => {
    let total = 0;
    for (const id of tabMarkedIds) {
      total += photosById.get(id)?.size ?? 0;
    }
    return total;
  }, [tabMarkedIds, photosById]);

  return (
    <div className="review-footer">
      <span className="summary">
        <strong>{tabSelectionSummary(tab, tabMarkedIds.length)}</strong>
        {tabMarkedIds.length > 0 && (
          <>
            {' '}
            · <strong>{formatBytes(selectedBytes)}</strong> to free
          </>
        )}
      </span>
      <button
        className="button-danger"
        disabled={tabMarkedIds.length === 0 || trashDisabled}
        onClick={onConfirmTrash}
      >
        {deleteActionLabel(tabMarkedIds.length)}
      </button>
    </div>
  );
});

interface DupeReviewPreviewProps {
  previewPhoto: PhotoSummary;
  previewIndex: number;
  reviewPhotoIds: string[];
  previewWidth: number;
  onResizePointerDown: (e: React.PointerEvent) => void;
  onNavigate: (photoId: string) => void;
  onOpenFullscreen: (photoId: string) => void;
  onClose: () => void;
  previewHandlers: PreviewPaneHandlers;
  similarLoading?: boolean;
  compactLayout?: boolean;
  showResizeHandle?: boolean;
}

const DupeReviewPreview = memo(function DupeReviewPreview({
  previewPhoto,
  previewIndex,
  reviewPhotoIds,
  previewWidth,
  onResizePointerDown,
  onNavigate,
  onOpenFullscreen,
  onClose,
  previewHandlers,
  similarLoading,
  compactLayout = false,
  showResizeHandle = true,
}: DupeReviewPreviewProps) {
  const handlers = {
    ...previewHandlers,
    onNavigate,
    onOpenFullscreen: () => onOpenFullscreen(previewPhoto.id),
    onClose,
  };

  if (compactLayout) {
    return (
      <PreviewSheet
        photo={previewPhoto}
        index={previewIndex}
        total={reviewPhotoIds.length}
        photoIds={reviewPhotoIds}
        similarLoading={similarLoading}
        handlers={handlers}
      />
    );
  }

  return (
    <div className="preview-pane-wrap" style={{ width: previewWidth }}>
      {showResizeHandle && (
        <ResizeHandle
          axis="horizontal"
          edge="start"
          label="Resize preview panel"
          onPointerDown={onResizePointerDown}
        />
      )}
      <PreviewPane
        photo={previewPhoto}
        index={previewIndex}
        total={reviewPhotoIds.length}
        photoIds={reviewPhotoIds}
        similarLoading={similarLoading}
        handlers={handlers}
      />
    </div>
  );
});

export interface TrashConfirmOptions {
  background?: boolean;
  cleanupEmptyDirs?: boolean;
  onComplete?: (result: TrashResult) => void;
}

export interface DupeReviewViewProps {
  groups: DupeGroup[];
  photosById: ReadonlyMap<string, PhotoSummary>;
  trashDisabled?: boolean;
  cleanupEmptyDirs?: boolean;
  onEdit?: (photo: PhotoSummary) => void;
  onShowSimilar?: (photo: PhotoSummary, opts?: { keepViewer?: boolean }) => void;
  similarLoading?: boolean;
  onAiAnalyze?: (photoIds: string[]) => void;
  onDownload?: (photoIds: string[]) => void;
  onViewInMessages?: PreviewPaneHandlers['onViewInMessages'];
  onFacesChanged?: () => void;
  onRestart: () => void;
  onConfirmTrash: (ids: string[], options?: TrashConfirmOptions) => void;
  onGroupsChange: (groups: DupeGroup[]) => void;
  onMetadataSaved?: () => void;
  /** When set, lightbox opens via the app overlay instead of a nested viewer. */
  onOpenLightbox?: (photoId: string) => void;
}

export default function DupeReviewView({
  groups,
  photosById,
  trashDisabled = false,
  cleanupEmptyDirs = true,
  onEdit = () => {},
  onShowSimilar,
  similarLoading,
  onAiAnalyze,
  onDownload,
  onViewInMessages,
  onFacesChanged,
  onRestart,
  onConfirmTrash,
  onGroupsChange,
  onMetadataSaved,
  onOpenLightbox,
}: DupeReviewViewProps) {
  const { layout: viewportLayout } = useViewport();
  const compactLayout = isCompactLayout(viewportLayout);
  const showResizeHandle = viewportLayout === 'desktop';
  const initialPreviewWidth = useMemo(() => loadLayoutPrefs().previewWidth, []);
  const previewResize = useResize({
    initial: initialPreviewWidth,
    min: PREVIEW_PANEL_MIN_WIDTH,
    max: PREVIEW_PANEL_MAX_WIDTH,
    axis: 'horizontal',
    invert: true,
    onCommit: (previewWidth) => updateLayoutPrefs({ previewWidth }),
  });
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [trashMarked, setTrashMarked] = useState(() => autoSelect(groups, photosById, 'largest'));
  const [keepMode, setKeepMode] = useState<KeepMode>('largest');
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);
  const [focusIds, setFocusIds] = useState<Set<string>>(new Set());
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const [lightboxPhotoId, setLightboxPhotoId] = useState<string | null>(null);

  const openReviewLightbox = useCallback(
    (photoId: string) => {
      if (onOpenLightbox) onOpenLightbox(photoId);
      else setLightboxPhotoId(photoId);
    },
    [onOpenLightbox],
  );

  useEffect(
    () => () => {
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
    },
    [],
  );

  const exactCount = useMemo(() => groups.filter((g) => g.type === 'exact').length, [groups]);
  const similarCount = useMemo(() => groups.filter((g) => g.type === 'similar').length, [groups]);

  const availableTabs = useMemo(() => {
    const tabs: DupeResultTab[] = [];
    if (exactCount > 0) tabs.push('exact');
    if (similarCount > 0) tabs.push('similar');
    if (tabs.length > 1) tabs.unshift('all');
    return tabs;
  }, [exactCount, similarCount]);

  const [activeTab, setActiveTab] = useState<DupeResultTab>(() =>
    exactCount > 0 ? 'exact' : similarCount > 0 ? 'similar' : 'all',
  );

  useEffect(() => {
    if (availableTabs.includes(activeTab)) return;
    setActiveTab(availableTabs[0] ?? 'all');
  }, [activeTab, availableTabs]);

  const visibleGroups = useMemo(
    () => groupsForTab(groups, activeTab),
    [groups, activeTab],
  );

  const scopedPhotoIds = useMemo(() => photoIdsInGroups(visibleGroups), [visibleGroups]);

  const tabMarkedIds = useMemo(
    () => trashMarkedInScope(visibleGroups, photosById, trashMarked),
    [visibleGroups, photosById, trashMarked],
  );

  const reviewPhotoIds = useMemo(() => {
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const group of visibleGroups) {
      for (const id of group.photoIds) {
        if (photosById.has(id) && !seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
    }
    return ids;
  }, [visibleGroups, photosById]);

  const flatIndexById = useMemo(() => {
    const map = new Map<string, number>();
    reviewPhotoIds.forEach((id, index) => map.set(id, index));
    return map;
  }, [reviewPhotoIds]);

  const previewPhoto = previewPhotoId ? photosById.get(previewPhotoId) : undefined;
  const previewIndex = previewPhotoId ? reviewPhotoIds.indexOf(previewPhotoId) : -1;

  useEffect(() => {
    if (previewPhotoId && !photosById.has(previewPhotoId)) setPreviewPhotoId(null);
    if (lightboxPhotoId && !photosById.has(lightboxPhotoId)) setLightboxPhotoId(null);
  }, [previewPhotoId, lightboxPhotoId, photosById]);

  useEffect(() => {
    setFocusIds((prev) => {
      const next = new Set([...prev].filter((id) => photosById.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [photosById]);

  const handlePhotoSelect = useCallback(
    (
      photo: PhotoSummary,
      flatIndex: number,
      modifiers: { ctrl: boolean; shift: boolean; replace?: boolean },
    ) => {
      if (modifiers.replace) {
        setFocusIds(new Set([photo.id]));
        setSelectionAnchorId(photo.id);
        return;
      }

      if (modifiers.shift && selectionAnchorId) {
        const anchorIdx = reviewPhotoIds.indexOf(selectionAnchorId);
        if (anchorIdx >= 0) {
          const start = Math.min(anchorIdx, flatIndex);
          const end = Math.max(anchorIdx, flatIndex);
          setFocusIds(new Set(reviewPhotoIds.slice(start, end + 1)));
        } else {
          setFocusIds(new Set([photo.id]));
        }
        setSelectionAnchorId(photo.id);
        return;
      }

      if (modifiers.ctrl) {
        setFocusIds((prev) => {
          const next = new Set(prev);
          if (next.has(photo.id)) next.delete(photo.id);
          else next.add(photo.id);
          return next;
        });
        setSelectionAnchorId(photo.id);
        return;
      }

      setFocusIds(new Set([photo.id]));
      setSelectionAnchorId(photo.id);
    },
    [reviewPhotoIds, selectionAnchorId],
  );

  const handleCellClick = useCallback(
    (
      photo: PhotoSummary,
      flatIndex: number,
      e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
    ) => {
      const ctrl = e.ctrlKey || e.metaKey;
      const shift = e.shiftKey;

      if (ctrl || shift) {
        handlePhotoSelect(photo, flatIndex, { ctrl, shift });
        setPreviewPhotoId(photo.id);
        return;
      }

      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
      clickTimerRef.current = setTimeout(() => {
        handlePhotoSelect(photo, flatIndex, { ctrl: false, shift: false });
        setPreviewPhotoId(photo.id);
        clickTimerRef.current = null;
      }, CLICK_DELAY_MS);
    },
    [handlePhotoSelect],
  );

  const handleCellDoubleClick = useCallback((photoId: string) => {
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    setPreviewPhotoId(photoId);
    openReviewLightbox(photoId);
  }, [openReviewLightbox]);

  const handlePreview = useCallback((photoId: string) => {
    setPreviewPhotoId(photoId);
  }, []);

  const toggleTrashMark = useCallback((id: string) => {
    setTrashMarked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const applyKeepMode = useCallback(
    (mode: KeepMode) => {
      setKeepMode(mode);
      const tabSelection = autoSelect(visibleGroups, photosById, mode);
      setTrashMarked((prev) => {
        const next = new Set([...prev].filter((id) => !scopedPhotoIds.has(id)));
        for (const id of tabSelection) next.add(id);
        return next;
      });
    },
    [visibleGroups, photosById, scopedPhotoIds],
  );

  const clearTabSelection = useCallback(() => {
    setTrashMarked((prev) => new Set([...prev].filter((id) => !scopedPhotoIds.has(id))));
  }, [scopedPhotoIds]);

  const clearTrashMarked = useCallback((ids: string[]) => {
    setTrashMarked((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
  }, []);

  const finishTrash = useCallback(
    (result: TrashResult) => {
      clearTrashMarked(result.trashed);
      onGroupsChange(applyTrashedToDupeGroups(groups, result.trashed));
      if (previewPhotoId && result.trashed.includes(previewPhotoId)) {
        setPreviewPhotoId(null);
      }
      if (result.failed.length > 0) {
        toastError(`${result.failed.length} file(s) could not be moved.`);
      }
    },
    [groups, onGroupsChange, clearTrashMarked, previewPhotoId],
  );

  const handleDeleteGroup = useCallback(
    async (groupId: string) => {
      const group = groups.find((g) => g.id === groupId);
      if (!group) return;

      const ids = trashMarkedInGroup(group, photosById, trashMarked);
      if (ids.length === 0) return;

      let selectedBytes = 0;
      for (const id of ids) {
        selectedBytes += photosById.get(id)?.size ?? 0;
      }

      const ok = await confirmAsync({
        message: deleteConfirmMessage(ids.length, formatBytes(selectedBytes)),
        destructive: true,
      });
      if (!ok) return;

      onConfirmTrash(ids, {
        background: true,
        cleanupEmptyDirs,
        onComplete: (result) => finishTrash(result),
      });
    },
    [groups, photosById, trashMarked, cleanupEmptyDirs, onConfirmTrash, finishTrash],
  );

  const handleConfirmTrash = useCallback(async () => {
    const ids = tabMarkedIds;
    if (ids.length === 0) return;

    let selectedBytes = 0;
    for (const id of ids) {
      selectedBytes += photosById.get(id)?.size ?? 0;
    }

    const ok = await confirmAsync({
      message: deleteConfirmMessage(ids.length, formatBytes(selectedBytes)),
      destructive: true,
    });
    if (!ok) return;

    onConfirmTrash(ids, {
      background: true,
      cleanupEmptyDirs,
      onComplete: (result) => finishTrash(result),
    });
  }, [tabMarkedIds, photosById, cleanupEmptyDirs, onConfirmTrash, finishTrash]);

  const handlePreviewNavigate = useCallback((id: string) => {
    setPreviewPhotoId(id);
  }, []);

  const handlePreviewClose = useCallback(() => {
    setPreviewPhotoId(null);
  }, []);

  const handleOpenFullscreen = useCallback((photoId: string) => {
    openReviewLightbox(photoId);
  }, [openReviewLightbox]);

  const handleLightboxNavigate = useCallback((id: string) => {
    openReviewLightbox(id);
    setPreviewPhotoId(id);
  }, [openReviewLightbox]);

  const handleLightboxClose = useCallback(() => {
    setLightboxPhotoId(null);
  }, []);

  return (
    <>
      <div className="review">
        <div className="review-toolbar" role="toolbar" aria-label="Duplicate review controls">
          <span>{reviewGroupSummary(activeTab, visibleGroups.length)}</span>
          <span className="spacer" style={{ flex: 1 }} />
          {compactLayout ? (
            <>
              <span className="zoom-hint">{applyKeepScopeLabel(activeTab)}</span>
              <ToolbarOverflowButton label="Review actions" align="right">
                {KEEP_MODES.map((mode) => (
                  <MenuItem
                    key={mode}
                    role="menuitemradio"
                    checked={keepMode === mode}
                    active={keepMode === mode}
                    onSelect={() => applyKeepMode(mode)}
                  >
                    {keepModeLabel(mode)}
                  </MenuItem>
                ))}
                <MenuItem onSelect={clearTabSelection}>Clear tab selection</MenuItem>
                <MenuItem onSelect={onRestart}>Start over</MenuItem>
              </ToolbarOverflowButton>
            </>
          ) : (
            <>
              <span className="zoom-hint">{applyKeepScopeLabel(activeTab)}</span>
              {KEEP_MODES.map((mode) => (
                <button
                  key={mode}
                  className={keepMode === mode ? 'button-primary' : 'button-secondary'}
                  onClick={() => applyKeepMode(mode)}
                >
                  {keepModeLabel(mode)}
                </button>
              ))}
              <button className="button-secondary" onClick={clearTabSelection}>
                Clear tab selection
              </button>
              <button className="button-secondary" onClick={onRestart}>
                Start over
              </button>
            </>
          )}
        </div>

        {availableTabs.length > 1 && (
          <div className="dupe-tabs" role="tablist" aria-label="Duplicate result type">
            {availableTabs.map((tab) => {
              const count =
                tab === 'all'
                  ? groups.length
                  : tab === 'exact'
                    ? exactCount
                    : similarCount;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab}
                  className={`dupe-tab${activeTab === tab ? ' active' : ''}`}
                  onClick={() => setActiveTab(tab)}
                >
                  {dupeTabLabel(tab)}
                  <span className="dupe-tab-count">{count}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className={`review-body library-body${compactLayout ? ' review-body--compact' : ''}`}>
          <div className="review-groups">
            {visibleGroups.length === 0 ? (
              <div className="dupe-tab-empty">
                <p>No {activeTab === 'all' ? '' : `${dupeTabLabel(activeTab).toLowerCase()} `}groups in this tab.</p>
              </div>
            ) : (
              visibleGroups.map((group) => (
                <DupeGroupCard
                  key={group.id}
                  group={group}
                  showTypeBadge={activeTab === 'all'}
                  photosById={photosById}
                  flatIndexById={flatIndexById}
                  trashMarked={trashMarked}
                  previewPhotoId={previewPhotoId}
                  focusIds={focusIds}
                  trashDisabled={trashDisabled}
                  onDeleteGroup={handleDeleteGroup}
                  onCellClick={handleCellClick}
                  onCellDoubleClick={handleCellDoubleClick}
                  onToggleTrash={toggleTrashMark}
                  onPreview={handlePreview}
                />
              ))
            )}
          </div>

          {previewPhoto && previewIndex >= 0 && (
            <DupeReviewPreview
              previewPhoto={previewPhoto}
              previewIndex={previewIndex}
              reviewPhotoIds={reviewPhotoIds}
              previewWidth={previewResize.size}
              onResizePointerDown={previewResize.onPointerDown}
              onNavigate={handlePreviewNavigate}
              onOpenFullscreen={handleOpenFullscreen}
              onClose={handlePreviewClose}
              similarLoading={similarLoading}
              compactLayout={compactLayout}
              showResizeHandle={showResizeHandle}
              previewHandlers={{
                onNavigate: handlePreviewNavigate,
                onOpenFullscreen: () => handleOpenFullscreen(previewPhoto.id),
                onClose: handlePreviewClose,
                onEdit,
                onShowSimilar,
                onMetadataSaved,
                onAiAnalyze: onAiAnalyze ? (id) => onAiAnalyze([id]) : undefined,
                onDownload,
                onViewInMessages,
                onFacesChanged,
              }}
            />
          )}
        </div>

        <DupeReviewFooter
          tabMarkedIds={tabMarkedIds}
          photosById={photosById}
          tab={activeTab}
          trashDisabled={trashDisabled}
          onConfirmTrash={handleConfirmTrash}
        />
      </div>

      {!onOpenLightbox && lightboxPhotoId && (
        <Lightbox
          photoIds={reviewPhotoIds}
          photoId={lightboxPhotoId}
          photosById={photosById}
          similarLoading={similarLoading}
          handlers={{
            onNavigate: handleLightboxNavigate,
            onClose: handleLightboxClose,
            onEdit,
            onShowSimilar,
            onMetadataSaved,
            onAiAnalyze: onAiAnalyze ? (id) => onAiAnalyze([id]) : undefined,
            onDownload,
            onViewInMessages,
            onFacesChanged,
          } satisfies LightboxHandlers}
        />
      )}
    </>
  );
}
