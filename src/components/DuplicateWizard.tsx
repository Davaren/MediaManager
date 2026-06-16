import { useEffect, useMemo, useRef, useState } from 'react';

import { useBackgroundTasks } from '../context/BackgroundTasks';
import { usePhotoLookup } from '../hooks/usePhotoLookup';
import { useResumeBackgroundTask } from '../hooks/useResumeBackgroundTask';
import {
  deleteDoneMessage,
  deleteProgressLabel,
  deleteProgressTitle,
} from '../deleteCopy';
import { isBackupLocationKind } from '../backupPhotos';
import { locationDisplayName } from '../format';
import { formatProgressCount, formatTaskProgressLabel, progressPercent } from '../shared/progressLabel';
import DupeReviewView, { type TrashConfirmOptions } from './DupeReviewView';
import type { PreviewPaneHandlers } from './PreviewPane';
import WizardSteps from './ui/WizardSteps';

import {
  DEFAULT_SIMILAR_THRESHOLD,
  type DupeGroup,
  type DupeProgress,
  type ManagedLocation,
  type PhotoSummary,
  type TrashResult,
} from '../shared/types';

type Step = 'configure' | 'scanning' | 'review' | 'trashing' | 'done';

interface Props {
  locations: ManagedLocation[];
  onPhotosChanged: () => void;
  resumeTaskId?: string | null;
  onResumeConsumed?: () => void;
  onEdit?: (photo: PhotoSummary) => void;
  onShowSimilar?: (photo: PhotoSummary, opts?: { keepViewer?: boolean }) => void;
  similarLoading?: boolean;
  onAiAnalyze?: (photoIds: string[]) => void;
  onDownload?: (photoIds: string[]) => void;
  onViewInMessages?: PreviewPaneHandlers['onViewInMessages'];
}

const STEP_ORDER: Step[] = ['configure', 'scanning', 'review', 'trashing', 'done'];

export default function DuplicateWizard({
  locations,
  onPhotosChanged,
  resumeTaskId,
  onResumeConsumed,
  onEdit,
  onShowSimilar,
  similarLoading,
  onAiAnalyze,
  onDownload,
  onViewInMessages,
}: Props) {
  const { startDupeScan, startDupeTrash, getTask, findTask, cancelTask } = useBackgroundTasks();
  const scannableLocations = useMemo(
    () => locations.filter((l) => !isBackupLocationKind(l.kind)),
    [locations],
  );

  const [step, setStep] = useState<Step>('configure');
  const [scopeIds, setScopeIds] = useState<Set<string>>(
    () => new Set(scannableLocations.map((l) => l.id)),
  );
  const [includeSimilar, setIncludeSimilar] = useState(true);
  const [threshold, setThreshold] = useState(DEFAULT_SIMILAR_THRESHOLD);
  const [cleanup, setCleanup] = useState(true);
  const [scanTaskId, setScanTaskId] = useState<string | null>(null);
  const [trashTaskId, setTrashTaskId] = useState<string | null>(null);
  const [groups, setGroups] = useState<DupeGroup[]>([]);
  const [reviewKey, setReviewKey] = useState(0);
  const [pendingTrashCount, setPendingTrashCount] = useState(0);
  const [result, setResult] = useState<TrashResult | null>(null);
  const pendingTrashOptionsRef = useRef<TrashConfirmOptions | null>(null);

  const groupPhotoIds = useMemo(() => {
    const ids = new Set<string>();
    for (const group of groups) {
      for (const id of group.photoIds) ids.add(id);
    }
    return [...ids];
  }, [groups]);

  const { photosById: reviewPhotosById } = usePhotoLookup(groupPhotoIds);

  const scanTask = scanTaskId ? getTask(scanTaskId) : undefined;
  const trashTask = trashTaskId ? getTask(trashTaskId) : undefined;

  const progress: DupeProgress | null =
    scanTask?.status === 'running' && scanTask.progress
      ? {
          phase:
            scanTask.progress.label === 'Comparing photos'
              ? 'grouping'
              : scanTask.progress.label === 'Done'
                ? 'done'
                : 'hashing',
          done: scanTask.progress.done,
          total: scanTask.progress.total,
          workDone: scanTask.progress.workDone,
          workTotal: scanTask.progress.workTotal,
        }
      : scanTask?.status === 'running'
        ? { phase: 'hashing', done: 0, total: 0, workDone: 0, workTotal: 0 }
        : null;

  const beginReview = (found: DupeGroup[]) => {
    setGroups(found);
    setReviewKey((key) => key + 1);
    setStep('review');
    onPhotosChanged();
  };

  useResumeBackgroundTask(
    'dupe-scan',
    resumeTaskId,
    onResumeConsumed,
    (taskId) => {
      setScanTaskId(taskId);
      const task = getTask(taskId);
      if (task?.result) beginReview(task.result as DupeGroup[]);
    },
    (taskId) => {
      setScanTaskId(taskId);
      setStep('scanning');
    },
  );

  useEffect(() => {
    if (!scanTask) return;

    if (scanTask.status === 'completed' && scanTask.result) {
      beginReview(scanTask.result as DupeGroup[]);
    } else if (scanTask.status === 'cancelled' || scanTask.status === 'failed') {
      setScanTaskId(null);
      setStep('configure');
    }
  }, [scanTask?.status, scanTask?.result, scanTask]);

  useEffect(() => {
    if (!trashTask) return;

    if (trashTask.status === 'completed' && trashTask.result) {
      const trashResult = trashTask.result as TrashResult;
      const options = pendingTrashOptionsRef.current;
      pendingTrashOptionsRef.current = null;
      setTrashTaskId(null);

      if (options?.background) {
        options.onComplete?.(trashResult);
        onPhotosChanged();
      } else {
        setResult(trashResult);
        setStep('done');
        onPhotosChanged();
      }
    } else if (trashTask.status === 'failed') {
      pendingTrashOptionsRef.current = null;
      setTrashTaskId(null);
      if (step === 'trashing') {
        setStep('review');
      }
    }
  }, [trashTask?.status, trashTask?.result, trashTask, onPhotosChanged, step]);

  // Keep scope in sync if locations are added while on the configure step.
  useEffect(() => {
    setScopeIds((prev) => {
      const valid = new Set(scannableLocations.map((l) => l.id));
      const next = new Set([...prev].filter((id) => valid.has(id)));
      for (const l of scannableLocations) if (!prev.has(l.id) && next.size === prev.size) next.add(l.id);
      return next;
    });
  }, [scannableLocations]);

  const startScan = () => {
    const id = startDupeScan({
      locationIds: [...scopeIds],
      includeSimilar,
      threshold,
    });
    setScanTaskId(id);
    setStep('scanning');
  };

  const cancelScan = () => {
    if (scanTaskId) cancelTask(scanTaskId);
    setScanTaskId(null);
    setStep('configure');
  };

  const handleConfirmTrash = (ids: string[], options?: TrashConfirmOptions) => {
    setPendingTrashCount(ids.length);
    pendingTrashOptionsRef.current = options ?? null;
    const id = startDupeTrash(ids, {
      title: deleteProgressTitle(ids.length),
      cleanupEmptyDirs: options?.cleanupEmptyDirs ?? cleanup,
    });
    setTrashTaskId(id);
    if (!options?.background) {
      setStep('trashing');
    }
  };

  const restart = () => {
    setStep('configure');
    setGroups([]);
    setPendingTrashCount(0);
    setResult(null);
    setScanTaskId(null);
    setTrashTaskId(null);
  };

  const stepIndex = STEP_ORDER.indexOf(step === 'trashing' ? 'review' : step);
  const steps = (
    <WizardSteps
      stepCount={STEP_ORDER.filter((s) => s !== 'trashing').length}
      activeIndex={stepIndex}
    />
  );

  if (step === 'configure') {
    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Find duplicate photos</h2>
          <p className="subtitle">
            Scans your managed locations for byte-identical copies and, optionally, visually
            similar photos (resized or re-encoded versions). Scans run in the background — you can
            browse the library while they complete.
          </p>

          <div className="field-group">
            <label className="title">Locations to scan</label>
            {scannableLocations.length === 0 && (
              <p className="subtitle">Add a folder location first from the sidebar. Phone backups are not included in duplicate scans.</p>
            )}
            {scannableLocations.map((loc) => (
              <label key={loc.id} className="check-row">
                <input
                  type="checkbox"
                  checked={scopeIds.has(loc.id)}
                  onChange={(e) => {
                    const next = new Set(scopeIds);
                    if (e.target.checked) next.add(loc.id);
                    else next.delete(loc.id);
                    setScopeIds(next);
                  }}
                />
                <span>{locationDisplayName(loc)}</span>
                <span className="path">{loc.path}</span>
              </label>
            ))}
          </div>

          <div className="field-group">
            <label className="check-row" style={{ paddingLeft: 0 }}>
              <input
                type="checkbox"
                checked={includeSimilar}
                onChange={(e) => setIncludeSimilar(e.target.checked)}
              />
              <span>Also find visually similar photos</span>
            </label>
            {includeSimilar && (
              <div className="slider-row" style={{ marginTop: 8 }}>
                <span className="zoom-hint">Strict</span>
                <input
                  type="range"
                  min={0}
                  max={16}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                />
                <span className="zoom-hint">Loose ({threshold})</span>
              </div>
            )}
          </div>

          <div className="field-group">
            <label className="check-row" style={{ paddingLeft: 0 }}>
              <input
                type="checkbox"
                checked={cleanup}
                onChange={(e) => setCleanup(e.target.checked)}
              />
              <span>Remove folders left empty after deleting duplicates</span>
            </label>
          </div>

          <div className="wizard-actions">
            <button
              className="button-primary"
              disabled={scopeIds.size === 0 || !!findTask('dupe-scan', 'running')}
              onClick={startScan}
            >
              Start scan
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'scanning') {
    const pct = progressPercent(progress);

    const progressLabel = formatTaskProgressLabel(progress, 'Starting scan…');

    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Scanning for duplicates…</h2>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <p className="progress-label">{progressLabel}</p>
          <p className="subtitle" style={{ marginTop: 12 }}>
            You can switch to Library or another view — progress appears in the sidebar at the
            bottom left.
          </p>
          <div className="wizard-actions">
            <button className="button-secondary" onClick={cancelScan}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'trashing') {
    const total = trashTask?.progress?.total ?? pendingTrashCount;
    const done = trashTask?.progress?.done ?? 0;
    const pct = progressPercent({ done, total });

    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>{deleteProgressLabel()}…</h2>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <p className="progress-label">
            {formatProgressCount(done, total, 'Starting…')}
          </p>
          <p className="subtitle" style={{ marginTop: 12 }}>
            You can browse the library while this runs in the background.
          </p>
        </div>
      </div>
    );
  }

  if (step === 'review') {
    if (groups.length === 0) {
      return (
        <div className="wizard">
          {steps}
          <div className="wizard-card">
            <h2>No duplicates found</h2>
            <p className="subtitle">Your selected locations look clean.</p>
            <div className="wizard-actions">
              <button className="button-secondary" onClick={restart}>
                Scan again
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <DupeReviewView
        key={reviewKey}
        groups={groups}
        photosById={reviewPhotosById}
        trashDisabled={!!trashTaskId}
        cleanupEmptyDirs={cleanup}
        onEdit={onEdit}
        onShowSimilar={onShowSimilar}
        similarLoading={similarLoading}
        onAiAnalyze={onAiAnalyze}
        onDownload={onDownload}
        onViewInMessages={onViewInMessages}
        onRestart={restart}
        onConfirmTrash={handleConfirmTrash}
        onGroupsChange={setGroups}
        onMetadataSaved={onPhotosChanged}
      />
    );
  }

  return (
    <div className="wizard">
      {steps}
      <div className="wizard-card">
        <h2>Cleanup complete</h2>
        <p className="subtitle">
          {deleteDoneMessage(result?.trashed.length ?? 0)}
          {result && result.failed.length > 0 && ` ${result.failed.length} could not be moved.`}
        </p>
        {result && result.failed.length > 0 && (
          <ul className="subtitle">
            {result.failed.map((f) => (
              <li key={f.id}>{f.error}</li>
            ))}
          </ul>
        )}
        <div className="wizard-actions">
          <button className="button-primary" onClick={restart}>
            Run another scan
          </button>
        </div>
      </div>
    </div>
  );
}
