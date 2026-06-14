import { useEffect, useMemo, useRef, useState } from 'react';

import { useBackgroundTasks } from '../context/BackgroundTasks';
import { isBackupLocationKind } from '../backupPhotos';
import { locationDisplayName } from '../format';
import { formatProgressCount, progressPercent } from '../shared/progressLabel';
import WizardSteps from './ui/WizardSteps';
import type { ImageRepairProgress, ImageRepairResult, ManagedLocation } from '../shared/types';

type Step = 'configure' | 'scanning' | 'done';

interface Props {
  locations: ManagedLocation[];
  onPhotosChanged: () => void;
  resumeTaskId?: string | null;
  onResumeConsumed?: () => void;
}

const STEP_ORDER: Step[] = ['configure', 'scanning', 'done'];

export default function ImageRepairWizard({
  locations,
  onPhotosChanged,
  resumeTaskId,
  onResumeConsumed,
}: Props) {
  const { startImageRepair, getTask, findTask, cancelTask } = useBackgroundTasks();
  const scannableLocations = useMemo(
    () => locations.filter((l) => !isBackupLocationKind(l.kind)),
    [locations],
  );

  const [step, setStep] = useState<Step>('configure');
  const [scopeIds, setScopeIds] = useState<Set<string>>(
    () => new Set(scannableLocations.map((l) => l.id)),
  );
  const [repairTaskId, setRepairTaskId] = useState<string | null>(null);
  const [result, setResult] = useState<ImageRepairResult | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const knownLocationIdsRef = useRef<Set<string> | null>(null);

  const repairTask = repairTaskId ? getTask(repairTaskId) : undefined;

  const progress: ImageRepairProgress | null =
    repairTask?.status === 'running' && repairTask.progress
      ? {
          phase:
            repairTask.progress.label === 'Repairing photos'
              ? 'repairing'
              : repairTask.progress.label === 'Done'
                ? 'done'
                : 'checking',
          done: repairTask.progress.done,
          total: repairTask.progress.total,
          label: repairTask.progress.label,
        }
      : repairTask?.status === 'running'
        ? { phase: 'checking', done: 0, total: 0, label: 'Checking photos' }
        : null;

  const finish = (repairResult: ImageRepairResult) => {
    setResult(repairResult);
    setStep('done');
    if (repairResult.repaired > 0) onPhotosChanged();
  };

  useEffect(() => {
    const id = resumeTaskId ?? findTask('image-repair', 'running')?.id;
    if (!id) return;
    setRepairTaskId(id);
    const task = getTask(id);
    if (task?.status === 'completed' && task.result) {
      finish(task.result as ImageRepairResult);
    } else if (task?.status === 'running') {
      setStep('scanning');
    }
    if (resumeTaskId) onResumeConsumed?.();
  }, [resumeTaskId, findTask, getTask, onResumeConsumed]);

  useEffect(() => {
    if (!repairTask) return;

    if (repairTask.status === 'completed' && repairTask.result) {
      finish(repairTask.result as ImageRepairResult);
    } else if (repairTask.status === 'cancelled' || repairTask.status === 'failed') {
      setRepairTaskId(null);
      setStep('configure');
    }
  }, [repairTask?.status, repairTask?.result, repairTask]);

  // Auto-select newly added locations; keep user unchecked choices.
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

  const startRepair = () => {
    const id = startImageRepair({ locationIds: [...scopeIds] });
    setRepairTaskId(id);
    setStep('scanning');
  };

  const cancelRepair = () => {
    if (repairTaskId) cancelTask(repairTaskId);
    setRepairTaskId(null);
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
          <h2>Repair corrupted photos</h2>
          <p className="subtitle">
            Scans managed folders for photos that cannot be decoded (for example truncated JPEGs
            like Picture 022 (2).jpg). Recoverable files are re-encoded in place; the original is
            kept as a <code>.bak</code> file next to it.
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
              disabled={scopeIds.size === 0 || !!findTask('image-repair', 'running')}
              onClick={startRepair}
            >
              Start repair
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
      'Starting repair…',
    );

    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Repairing photos…</h2>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <p className="progress-label">{progressLabel}</p>
          <p className="subtitle" style={{ marginTop: 12 }}>
            You can switch to Library or another view — progress appears in the sidebar at the
            bottom left.
          </p>
          <div className="wizard-actions">
            <button className="button-secondary" onClick={cancelRepair}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  const repaired = result?.repaired ?? 0;
  const corrupt = result?.corrupt ?? 0;
  const failed = result?.failed ?? 0;
  const skippedBackup =
    result?.items.filter((i) => i.reason === 'backup_exists').length ?? 0;
  const issueItems =
    result?.items.filter(
      (i) => i.status === 'repaired' || i.status === 'failed' || i.reason === 'backup_exists',
    ) ?? [];

  return (
    <div className="wizard">
      {steps}
      <div className="wizard-card">
        <h2>Repair complete</h2>
        <p className="subtitle">
          {repaired === 0 && corrupt === 0
            ? 'No corrupted photos were found in the selected locations.'
            : repaired === 0
              ? `Found ${corrupt} corrupted photo${corrupt === 1 ? '' : 's'} but could not recover any.`
              : `Repaired ${repaired} photo${repaired === 1 ? '' : 's'}${failed > 0 ? `; ${failed} could not be recovered` : ''}.`}
          {skippedBackup > 0 &&
            ` ${skippedBackup} skipped because a .bak backup already exists.`}
          {repaired > 0 && ' Original files were saved with a .bak extension.'}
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
                {item.status === 'repaired' && ' — repaired'}
                {item.status === 'failed' && ` — failed (${item.reason ?? 'unknown'})`}
                {item.reason === 'backup_exists' && ' — skipped (backup exists)'}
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
