import { useEffect, useMemo, useRef, useState } from 'react';

import { useBackgroundTasks } from '../context/BackgroundTasks';
import { useResumeBackgroundTask } from '../hooks/useResumeBackgroundTask';
import { isBackupLocationKind } from '../backupPhotos';
import { locationDisplayName } from '../format';
import { formatProgressCount, progressPercent } from '../shared/progressLabel';
import WizardSteps from './ui/WizardSteps';
import type { ImageStraightenProgress, ImageStraightenResult, ManagedLocation } from '../shared/types';

type Step = 'configure' | 'scanning' | 'done';

interface Props {
  locations: ManagedLocation[];
  onPhotosChanged: () => void;
  resumeTaskId?: string | null;
  onResumeConsumed?: () => void;
}

const STEP_ORDER: Step[] = ['configure', 'scanning', 'done'];

export default function StraightenWizard({
  locations,
  onPhotosChanged,
  resumeTaskId,
  onResumeConsumed,
}: Props) {
  const { startImageStraighten, getTask, findTask, cancelTask } = useBackgroundTasks();
  const scannableLocations = useMemo(
    () => locations.filter((l) => !isBackupLocationKind(l.kind)),
    [locations],
  );

  const [step, setStep] = useState<Step>('configure');
  const [scopeIds, setScopeIds] = useState<Set<string>>(
    () => new Set(scannableLocations.map((l) => l.id)),
  );
  const [straightenTaskId, setStraightenTaskId] = useState<string | null>(null);
  const [result, setResult] = useState<ImageStraightenResult | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const knownLocationIdsRef = useRef<Set<string> | null>(null);

  const straightenTask = straightenTaskId ? getTask(straightenTaskId) : undefined;

  const progress: ImageStraightenProgress | null =
    straightenTask?.status === 'running' && straightenTask.progress
      ? {
          phase:
            straightenTask.progress.label === 'Done'
              ? 'done'
              : straightenTask.progress.label === 'Straightening photos'
                ? 'straightening'
                : 'detecting',
          done: straightenTask.progress.done,
          total: straightenTask.progress.total,
          label: straightenTask.progress.label,
        }
      : straightenTask?.status === 'running'
        ? { phase: 'detecting', done: 0, total: 0, label: 'Straightening photos' }
        : null;

  const finish = (straightenResult: ImageStraightenResult) => {
    setResult(straightenResult);
    setStep('done');
    if (straightenResult.straightened > 0) onPhotosChanged();
  };

  useResumeBackgroundTask(
    'image-straighten',
    resumeTaskId,
    onResumeConsumed,
    (taskId) => {
      setStraightenTaskId(taskId);
      const task = getTask(taskId);
      if (task?.result) finish(task.result as ImageStraightenResult);
    },
    (taskId) => {
      setStraightenTaskId(taskId);
      setStep('scanning');
    },
  );

  useEffect(() => {
    if (!straightenTask) return;

    if (straightenTask.status === 'completed' && straightenTask.result) {
      finish(straightenTask.result as ImageStraightenResult);
    } else if (straightenTask.status === 'cancelled' || straightenTask.status === 'failed') {
      setStraightenTaskId(null);
      setStep('configure');
    }
  }, [straightenTask?.status, straightenTask?.result, straightenTask]);

  useEffect(() => {
    const currentIds = new Set(scannableLocations.map((l) => l.id));
    const knownIds = knownLocationIdsRef.current;
    if (knownIds === null) {
      knownLocationIdsRef.current = currentIds;
      return;
    }

    setScopeIds((prev) => {
      const next = new Set([...prev].filter((id) => currentIds.has(id)));
      for (const l of scannableLocations) {
        if (!knownIds.has(l.id)) next.add(l.id);
      }
      return next;
    });
    knownLocationIdsRef.current = currentIds;
  }, [scannableLocations]);

  const toggleScope = (id: string) => {
    setScopeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const startStraighten = () => {
    const id = startImageStraighten({ locationIds: [...scopeIds] });
    setStraightenTaskId(id);
    setStep('scanning');
  };

  const cancelStraighten = () => {
    if (straightenTaskId) cancelTask(straightenTaskId);
    setStraightenTaskId(null);
    setStep('configure');
  };

  const restart = () => {
    setResult(null);
    setShowDetails(false);
    setStep('configure');
  };

  const stepIndex = STEP_ORDER.indexOf(step);
  const steps = <WizardSteps stepCount={STEP_ORDER.length} activeIndex={stepIndex} />;

  if (step === 'configure') {
    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Auto straighten photos</h2>
          <p className="subtitle">
            Detects sideways or upside-down photos (using face detection or scene analysis) and
            rotates them upright. Face tags, thumbnails, and scene tags are refreshed automatically.
            Originals are kept as a <code>.bak</code> file next to each rotated photo.
          </p>

          <div className="field-group">
            <label className="title">Locations to scan</label>
            {scannableLocations.length === 0 && (
              <p className="subtitle">
                Add a folder location first from the sidebar. Phone backups are not included.
              </p>
            )}
            {scannableLocations.map((loc) => (
              <label key={loc.id} className="check-row">
                <input
                  type="checkbox"
                  checked={scopeIds.has(loc.id)}
                  onChange={() => toggleScope(loc.id)}
                />
                <span>{locationDisplayName(loc)}</span>
                <span className="path">{loc.path}</span>
              </label>
            ))}
          </div>

          <div className="wizard-actions">
            <button
              className="button-primary"
              disabled={scopeIds.size === 0 || !!findTask('image-straighten', 'running')}
              onClick={startStraighten}
            >
              Start straighten
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'scanning') {
    const pct = progressPercent(progress);
    const progressLabel = formatProgressCount(
      progress?.done ?? 0,
      progress?.total,
      'Starting straighten…',
    );

    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Straightening photos…</h2>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <p className="progress-label">{progressLabel}</p>
          <p className="subtitle" style={{ marginTop: 12 }}>
            You can switch to Library or another view — progress appears in the sidebar at the
            bottom left.
          </p>
          <div className="wizard-actions">
            <button className="button-secondary" onClick={cancelStraighten}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  const straightened = result?.straightened ?? 0;
  const skipped = result?.skipped ?? 0;
  const failed = result?.failed ?? 0;
  const issueItems =
    result?.items.filter((i) => i.status === 'straightened' || i.status === 'failed') ?? [];

  return (
    <div className="wizard">
      {steps}
      <div className="wizard-card">
        <h2>Straighten complete</h2>
        <p className="subtitle">
          {straightened === 0
            ? `No photos needed rotation${skipped > 0 ? ` (${skipped} skipped)` : ''}.`
            : `Straightened ${straightened} photo${straightened === 1 ? '' : 's'}${failed > 0 ? `; ${failed} failed` : ''}${skipped > 0 ? `; ${skipped} skipped` : ''}.`}
          {straightened > 0 && ' Original files were saved with a .bak extension.'}
        </p>

        {issueItems.length > 0 && (
          <div className="wizard-actions" style={{ marginTop: 8 }}>
            <button className="button-secondary" onClick={() => setShowDetails((v) => !v)}>
              {showDetails ? 'Hide details' : 'Show details'}
            </button>
          </div>
        )}

        {showDetails && issueItems.length > 0 && (
          <ul className="subtitle" style={{ marginTop: 12 }}>
            {issueItems.map((item) => (
              <li key={item.id}>
                {item.name}
                {item.status === 'straightened' &&
                  ` — rotated ${item.degreesCw}° (${item.method ?? 'auto'})`}
                {item.status === 'failed' && ` — failed (${item.reason ?? 'unknown'})`}
                {item.status === 'skipped' && item.reason && ` — skipped (${item.reason})`}
              </li>
            ))}
          </ul>
        )}

        <div className="wizard-actions">
          <button className="button-primary" onClick={restart}>
            Run again
          </button>
        </div>
      </div>
    </div>
  );
}
