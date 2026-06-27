import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../api';
import { useOrchestrationPublish } from '../../../orchestration/OrchestrationProvider';
import { viewerOrchestrationRefs } from '../../../orchestration/viewerOrchestrationRefs';
import { usePeopleQuery } from '../../../hooks/useDataQueries';
import { confirmAsync, toastError } from '../../../lib/globalFeedback';
import { faceCropLoader } from '../../../media/faceCropLoader';
import FaceAssignDialog from './FaceAssignDialog';
import {
  boxFromPoints,
  boxesEqual,
  clientToNormalized,
  faceBoxOverlayStyle,
  getImageRect,
  MIN_FACE_BOX_SIZE,
  moveFaceBox,
  normalizeFaceBox,
  isValidFaceBox,
  resizeFaceBox,
  type ResizeHandle,
} from '../../../faceBoxGeometry';
import type { FaceBox, FaceRecord, PersonMatchCandidate, PhotoAnalysisDetail } from '../../../shared/types';

interface MatchPrefetch {
  faceId: string;
  loading: boolean;
  matches?: PersonMatchCandidate[];
}

interface Props {
  photoId: string;
  className?: string;
  onNamed?: () => void;
  tagMode?: boolean;
  onTagModeChange?: (active: boolean) => void;
  onCreatingChange?: (creating: boolean) => void;
  highlightFaceIds?: string[];
  /** When false, hide face boxes unless tag mode is active. Default true. */
  showBoxes?: boolean;
  /** Skip initial analysis load (preview panel debug bypass). */
  skipInitialLoad?: boolean;
}

interface DraftBox extends FaceBox {}

type GeometryEdit =
  | {
      kind: 'create';
      startX: number;
      startY: number;
    }
  | {
      kind: 'move';
      faceId: string;
      startBox: FaceBox;
      startX: number;
      startY: number;
    }
  | {
      kind: 'resize';
      faceId: string;
      handle: ResizeHandle;
      startBox: FaceBox;
    };

export default function FaceOverlay({
  photoId,
  className,
  onNamed,
  tagMode: tagModeProp,
  onTagModeChange,
  onCreatingChange,
  highlightFaceIds,
  showBoxes = true,
  skipInitialLoad = false,
}: Props) {
  const [detail, setDetail] = useState<PhotoAnalysisDetail | null>(null);
  const { data: allPeople = [] } = usePeopleQuery();
  const { publish } = useOrchestrationPublish();
  const [editingFace, setEditingFace] = useState<FaceRecord | null>(null);
  const [matchPrefetch, setMatchPrefetch] = useState<MatchPrefetch | null>(null);
  const [selectedFaceId, setSelectedFaceId] = useState<string | null>(null);
  const [internalTagMode, setInternalTagMode] = useState(false);
  const [draftBox, setDraftBox] = useState<DraftBox | null>(null);
  const [previewBoxes, setPreviewBoxes] = useState<Record<string, FaceBox>>({});
  const [creating, setCreating] = useState(false);
  const [savingGeometry, setSavingGeometry] = useState(false);
  const [layoutTick, setLayoutTick] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const geometryRef = useRef<GeometryEdit | null>(null);
  const previewBoxesRef = useRef<Record<string, FaceBox>>({});
  const finishCreateRef = useRef<(box: FaceBox) => Promise<void>>(async () => {});
  const finishGeometryRef = useRef<(faceId: string, next: FaceBox, original: FaceBox) => Promise<void>>(
    async () => {},
  );

  const highlightSet = useMemo(
    () => (highlightFaceIds?.length ? new Set(highlightFaceIds) : null),
    [highlightFaceIds],
  );
  const tagMode = tagModeProp ?? internalTagMode;
  const setTagMode = onTagModeChange ?? setInternalTagMode;
  const busy = creating || savingGeometry;

  const load = useCallback(async () => {
    const data = await api.getPhotoAnalysis(photoId);
    setDetail(data);
  }, [photoId]);

  useEffect(() => {
    if (skipInitialLoad) {
      setDetail(null);
      return;
    }
    void load();
  }, [load, skipInitialLoad]);

  const reloadAnalysis = useCallback(
    (targetPhotoId?: string) => {
      if (targetPhotoId != null && targetPhotoId !== photoId) return;
      void load();
    },
    [load, photoId],
  );

  useEffect(() => {
    viewerOrchestrationRefs.reloadFaceOverlay.current = reloadAnalysis;
    return () => {
      if (viewerOrchestrationRefs.reloadFaceOverlay.current === reloadAnalysis) {
        viewerOrchestrationRefs.reloadFaceOverlay.current = null;
      }
    };
  }, [reloadAnalysis]);

  const onTagModeChangeRef = useRef(onTagModeChange);
  onTagModeChangeRef.current = onTagModeChange;

  useEffect(() => {
    onTagModeChangeRef.current?.(false);
    setInternalTagMode(false);
    setDraftBox(null);
    setSelectedFaceId(null);
    setPreviewBoxes({});
    geometryRef.current = null;
  }, [photoId]);

  useEffect(() => {
    onCreatingChange?.(busy);
  }, [busy, onCreatingChange]);

  useEffect(() => {
    previewBoxesRef.current = previewBoxes;
  }, [previewBoxes]);

  useEffect(() => {
    const el = wrapRef.current;
    const root = el?.parentElement;
    if (!el || !root) return;
    const img = root.querySelector('img');
    if (!img) return;
    const bump = () => setLayoutTick((n) => n + 1);
    const observer = new ResizeObserver(bump);
    observer.observe(root);
    observer.observe(img);
    img.addEventListener('load', bump);
    return () => {
      observer.disconnect();
      img.removeEventListener('load', bump);
    };
  }, [photoId]);

  const peopleById = useMemo(() => new Map(allPeople.map((p) => [p.id, p])), [allPeople]);
  const faces = useMemo(
    () => (detail?.faces ?? []).filter((f) => isValidFaceBox(f.box)),
    [detail?.faces],
  );

  const displayBox = (face: FaceRecord): FaceBox => previewBoxes[face.id] ?? face.box;

  const prefetchFaceAssign = useCallback((face: FaceRecord) => {
    void faceCropLoader.request(face.id, 'critical').catch(() => undefined);
    if (face.personId) {
      setMatchPrefetch(null);
      return;
    }
    setMatchPrefetch({ faceId: face.id, loading: true });
    void api
      .getFaceMatchSuggestions(face.id)
      .then((matches) => setMatchPrefetch({ faceId: face.id, loading: false, matches }))
      .catch(() => setMatchPrefetch({ faceId: face.id, loading: false, matches: [] }));
  }, []);

  const openFaceAssign = useCallback(
    (face: FaceRecord) => {
      setSelectedFaceId(face.id);
      prefetchFaceAssign(face);
      setEditingFace(face);
    },
    [prefetchFaceAssign],
  );

  const handleAssigned = async () => {
    setEditingFace(null);
    setMatchPrefetch(null);
    publish(
      'catalog.peopleMutated',
      { photoId, reason: 'face-assigned', scope: 'people' },
      'client.peopleMutated',
    );
    await load();
    onNamed?.();
  };

  const pointFromClient = (clientX: number, clientY: number) => {
    const rect = getImageRect(wrapRef.current);
    if (!rect) return null;
    return clientToNormalized(clientX, clientY, rect);
  };

  const finishCreate = async (box: FaceBox) => {
    const normalized = normalizeFaceBox(box);
    if (normalized.w < MIN_FACE_BOX_SIZE || normalized.h < MIN_FACE_BOX_SIZE) {
      setDraftBox(null);
      return;
    }
    setCreating(true);
    try {
      const face = await api.createManualFace(photoId, normalized);
      await load();
      openFaceAssign(face);
      setTagMode(false);
    } catch (err) {
      toastError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
      setDraftBox(null);
    }
  };

  const finishGeometry = async (faceId: string, nextBox: FaceBox, originalBox: FaceBox) => {
    if (boxesEqual(originalBox, nextBox)) {
      setPreviewBoxes((prev) => {
        const next = { ...prev };
        delete next[faceId];
        return next;
      });
      return;
    }

    setSavingGeometry(true);
    try {
      await api.updateFaceBox(faceId, nextBox);
      await load();
      onNamed?.();
    } catch (err) {
      toastError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingGeometry(false);
      setPreviewBoxes((prev) => {
        const next = { ...prev };
        delete next[faceId];
        return next;
      });
    }
  };

  const deleteFace = async (faceId: string) => {
    const ok = await confirmAsync({
      message: 'Remove this face tag from the photo?',
      destructive: true,
    });
    if (!ok) return;
    setSavingGeometry(true);
    try {
      await api.deleteFace(faceId);
      if (selectedFaceId === faceId) setSelectedFaceId(null);
      if (editingFace?.id === faceId) setEditingFace(null);
      await load();
      onNamed?.();
    } catch (err) {
      toastError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingGeometry(false);
    }
  };

  finishCreateRef.current = finishCreate;
  finishGeometryRef.current = finishGeometry;

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const edit = geometryRef.current;
      if (!edit) return;
      const point = pointFromClient(e.clientX, e.clientY);
      if (!point) return;

      if (edit.kind === 'create') {
        setDraftBox(boxFromPoints(edit.startX, edit.startY, point.x, point.y));
        return;
      }

      if (edit.kind === 'move') {
        const dx = point.x - edit.startX;
        const dy = point.y - edit.startY;
        setPreviewBoxes((prev) => ({
          ...prev,
          [edit.faceId]: moveFaceBox(edit.startBox, dx, dy),
        }));
        return;
      }

      setPreviewBoxes((prev) => ({
        ...prev,
        [edit.faceId]: resizeFaceBox(edit.startBox, edit.handle, point),
      }));
    };

    const onPointerUp = async (e: PointerEvent) => {
      const edit = geometryRef.current;
      if (!edit) return;
      geometryRef.current = null;

      if (edit.kind === 'create') {
        const point = pointFromClient(e.clientX, e.clientY);
        if (!point) {
          setDraftBox(null);
          return;
        }
        const box = boxFromPoints(edit.startX, edit.startY, point.x, point.y);
        setDraftBox(null);
        await finishCreateRef.current(box);
        return;
      }

      const preview = previewBoxesRef.current[edit.faceId];
      if (preview) {
        await finishGeometryRef.current(edit.faceId, preview, edit.startBox);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [photoId]);

  const startCreate = (e: React.PointerEvent) => {
    if (!tagMode || busy || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const point = pointFromClient(e.clientX, e.clientY);
    if (!point) return;
    geometryRef.current = { kind: 'create', startX: point.x, startY: point.y };
    setDraftBox({ x: point.x, y: point.y, w: 0, h: 0 });
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const startMove = (face: FaceRecord, e: React.PointerEvent) => {
    if (tagMode || busy || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const point = pointFromClient(e.clientX, e.clientY);
    if (!point) return;
    setSelectedFaceId(face.id);
    geometryRef.current = {
      kind: 'move',
      faceId: face.id,
      startBox: displayBox(face),
      startX: point.x,
      startY: point.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const startResize = (face: FaceRecord, handle: ResizeHandle, e: React.PointerEvent) => {
    if (tagMode || busy || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedFaceId(face.id);
    geometryRef.current = {
      kind: 'resize',
      faceId: face.id,
      handle,
      startBox: displayBox(face),
    };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!selectedFaceId || tagMode || editingFace) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const target = e.target as HTMLElement;
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
        e.preventDefault();
        void deleteFace(selectedFaceId);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selectedFaceId, tagMode, editingFace]);

  const showTagToggle = tagModeProp === undefined;
  const boxesVisible = showBoxes || tagMode;

  return (
    <div
      ref={wrapRef}
      className={`face-overlay-wrap${tagMode ? ' face-overlay-wrap--tagging' : ''}${className ? ` ${className}` : ''}`}
      onPointerDown={tagMode ? startCreate : undefined}
    >
      {boxesVisible &&
        faces.map((face) => {
        const box = displayBox(face);
        const selected = selectedFaceId === face.id;
        const highlighted = highlightSet?.has(face.id) ?? false;
        const dimmed = highlightSet && !highlighted;
        const style = faceBoxOverlayStyle(box, wrapRef.current);
        void layoutTick;
        return (
          <div
            key={face.id}
            className={`face-box${selected ? ' face-box--selected' : ''}${highlighted ? ' face-box--highlight' : ''}${dimmed ? ' face-box--dimmed' : ''}`}
            style={style}
            onPointerDown={(e) => startMove(face, e)}
          >
            <button
              type="button"
              className={`face-box-label${face.personId ? ' named' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                openFaceAssign(face);
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {face.personId ? peopleById.get(face.personId)?.name ?? 'Name' : 'Name'}
            </button>
            {selected && !tagMode && (
              <>
                <button
                  type="button"
                  className="face-box-delete"
                  title="Remove face tag"
                  aria-label="Remove face tag"
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteFace(face.id);
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  ✕
                </button>
                {(['nw', 'ne', 'sw', 'se'] as ResizeHandle[]).map((handle) => (
                  <span
                    key={handle}
                    className={`face-box-handle face-box-handle--${handle}`}
                    onPointerDown={(e) => startResize(face, handle, e)}
                  />
                ))}
              </>
            )}
          </div>
        );
        })}

      {boxesVisible && draftBox && (
        <div
          className="face-box face-box--draft"
          style={faceBoxOverlayStyle(draftBox, wrapRef.current)}
        />
      )}

      {showTagToggle && (
        <button
          type="button"
          className={`face-tag-toggle${tagMode ? ' active' : ''}`}
          disabled={busy}
          onClick={(e) => {
            e.stopPropagation();
            setTagMode(!tagMode);
            setDraftBox(null);
            geometryRef.current = null;
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {creating ? 'Saving…' : tagMode ? 'Cancel tag' : 'Tag person'}
        </button>
      )}

      {tagMode && !busy && (
        <div className="face-tag-hint">Drag a box around a face</div>
      )}

      {boxesVisible && !tagMode && !busy && faces.length > 0 && (
        <div className="face-tag-hint face-tag-hint--edit">
          Drag a box to move · corners to resize · ✕ or Delete to remove
        </div>
      )}

      {editingFace && (
        <FaceAssignDialog
          faceIds={[editingFace.id]}
          representativeFaceId={editingFace.id}
          currentPersonId={editingFace.personId}
          reviewSkipped={editingFace.reviewSkipped}
          initialName={
            editingFace.personId ? peopleById.get(editingFace.personId)?.name ?? '' : ''
          }
          initialTopMatches={
            matchPrefetch?.faceId === editingFace.id && !matchPrefetch.loading
              ? matchPrefetch.matches
              : undefined
          }
          matchesPrefetchLoading={
            matchPrefetch?.faceId === editingFace.id ? matchPrefetch.loading : false
          }
          people={allPeople}
          onAssigned={() => void handleAssigned()}
          onClose={() => {
            setEditingFace(null);
            setMatchPrefetch(null);
          }}
        />
      )}
    </div>
  );
}
