import { useEffect, useMemo, useState } from 'react';
import WizardSteps from './ui/WizardSteps';
import { useBackgroundTasks } from '../context/BackgroundTasks';
import { useConfirm } from '../context/Confirm';
import { useResumeBackgroundTask } from '../hooks/useResumeBackgroundTask';
import { isBackupLocationKind } from '../backupPhotos';
import { api } from '../api';
import { locationDisplayName } from '../format';
import { formatProgressCount, progressPercent } from '../shared/progressLabel';
import type {
  ManagedLocation,
  OrganizePattern,
  OrganizePlan,
  OrganizeResult,
} from '../shared/types';

type Step = 'configure' | 'preview' | 'applying' | 'done';

const STEP_ORDER: Step[] = ['configure', 'preview', 'applying', 'done'];

const PATTERNS: { id: OrganizePattern; label: string; example: string }[] = [
  { id: 'year', label: 'By year', example: '2024\\IMG_0042.jpg' },
  { id: 'year-month', label: 'By year and month', example: '2024\\03 - March\\IMG_0042.jpg' },
  {
    id: 'year-month-day',
    label: 'By year, month and day',
    example: '2024\\03 - March\\15\\IMG_0042.jpg',
  },
  { id: 'type', label: 'By file type', example: 'JPG\\IMG_0042.jpg' },
];

interface Props {
  locations: ManagedLocation[];
  resumeTaskId?: string | null;
  onResumeConsumed?: () => void;
}

export default function OrganizeWizard({ locations, resumeTaskId, onResumeConsumed }: Props) {
  const { startOrganizeApply, getTask, findTask } = useBackgroundTasks();
  const { confirm } = useConfirm();
  const [step, setStep] = useState<Step>('configure');
  const [scopeIds, setScopeIds] = useState<Set<string>>(() => new Set(locations.map((l) => l.id)));
  const [pattern, setPattern] = useState<OrganizePattern>('year-month');
  const [cleanup, setCleanup] = useState(true);
  const [plan, setPlan] = useState<OrganizePlan | null>(null);
  const [applyTaskId, setApplyTaskId] = useState<string | null>(null);
  const [result, setResult] = useState<OrganizeResult | null>(null);
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [cleanupMessage, setCleanupMessage] = useState<string | null>(null);
  const [cleanupError, setCleanupError] = useState<string | null>(null);

  const applyTask = applyTaskId ? getTask(applyTaskId) : undefined;
  const progress = applyTask?.progress ?? null;

  const backupInScope = useMemo(
    () =>
      [...scopeIds].some((id) => {
        const loc = locations.find((l) => l.id === id);
        return loc && isBackupLocationKind(loc.kind);
      }),
    [scopeIds, locations],
  );

  const writableScopeIds = useMemo(
    () =>
      [...scopeIds].filter((id) => {
        const loc = locations.find((l) => l.id === id);
        return loc && !isBackupLocationKind(loc.kind);
      }),
    [scopeIds, locations],
  );

  useResumeBackgroundTask(
    'organize-apply',
    resumeTaskId,
    onResumeConsumed,
    (taskId) => {
      setApplyTaskId(taskId);
      const task = getTask(taskId);
      if (task?.result) {
        setResult(task.result as OrganizeResult);
        setStep('done');
      }
    },
    (taskId) => {
      setApplyTaskId(taskId);
      setStep('applying');
    },
  );

  useEffect(() => {
    if (!applyTask) return;
    if (applyTask.status === 'completed' && applyTask.result) {
      setResult(applyTask.result as OrganizeResult);
      setStep('done');
      setApplyTaskId(null);
    } else if (applyTask.status === 'failed') {
      setApplyTaskId(null);
      setStep('preview');
    }
  }, [applyTask?.status, applyTask?.result, applyTask]);

  useEffect(() => {
    setScopeIds((prev) => {
      const valid = new Set(locations.map((l) => l.id));
      const next = new Set([...prev].filter((id) => valid.has(id)));
      for (const l of locations) if (!prev.has(l.id) && next.size === prev.size) next.add(l.id);
      return next;
    });
  }, [locations]);

  const buildPlan = async () => {
    const built = await api.planOrganize({
      locationIds: [...scopeIds],
      pattern,
      cleanupEmptyDirs: cleanup,
    });
    setPlan(built);
    setStep('preview');
  };

  const apply = () => {
    if (!plan) return;
    const id = startOrganizeApply(plan);
    setApplyTaskId(id);
    setStep('applying');
  };

  const restart = () => {
    setStep('configure');
    setPlan(null);
    setResult(null);
    setApplyTaskId(null);
  };

  const deleteEmptyFolders = async () => {
    if (writableScopeIds.length === 0) return;
    const count = writableScopeIds.length;
    const ok = await confirm({
      title: 'Delete empty folders',
      message: `Remove empty subfolders inside ${count} selected location${count === 1 ? '' : 's'}? Location root folders are never removed.`,
      confirmLabel: 'Delete empty folders',
      destructive: true,
    });
    if (!ok) return;

    setCleanupBusy(true);
    setCleanupMessage(null);
    setCleanupError(null);
    try {
      const { removed } = await api.cleanupEmptyDirs({ locationIds: writableScopeIds });
      setCleanupMessage(
        removed === 0
          ? 'No empty folders found.'
          : `Removed ${removed} empty folder${removed === 1 ? '' : 's'}.`,
      );
    } catch (err) {
      setCleanupError(err instanceof Error ? err.message : String(err));
    } finally {
      setCleanupBusy(false);
    }
  };

  const stepIndex = STEP_ORDER.indexOf(step);
  const steps = <WizardSteps stepCount={STEP_ORDER.length} activeIndex={stepIndex} />;

  if (step === 'configure') {
    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Organize your library</h2>
          <p className="subtitle">
            Moves photos and videos into a folder structure inside each managed location. You'll
            see a full preview before anything is moved. File moves run in the background so you
            can keep browsing.
          </p>

          <div className="field-group">
            <label className="title">Locations to organize</label>
            {backupInScope && (
              <p className="wizard-warning" role="alert">
                Phone backup locations are included. Organizing will move files inside the backup
                folder — prefer exporting media to a regular folder first.
              </p>
            )}
            {locations.length === 0 && (
              <p className="subtitle">Add a managed location first from the sidebar.</p>
            )}
            {locations.map((loc) => (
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
            <label className="title">Folder pattern</label>
            <div className="pattern-cards">
              {PATTERNS.map((p) => (
                <label key={p.id} className={`pattern-card ${pattern === p.id ? 'selected' : ''}`}>
                  <input
                    type="radio"
                    name="pattern"
                    checked={pattern === p.id}
                    onChange={() => setPattern(p.id)}
                  />
                  <span className="pattern-label">{p.label}</span>
                  <span className="pattern-example">{p.example}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="field-group">
            <label className="check-row" style={{ paddingLeft: 0 }}>
              <input
                type="checkbox"
                checked={cleanup}
                onChange={(e) => setCleanup(e.target.checked)}
              />
              <span>Remove folders left empty after organizing</span>
            </label>
          </div>

          <div className="field-group wizard-utilities">
            <label className="title">Utilities</label>
            <p className="wizard-utilities-hint">
              Recursively removes all empty subfolders inside the selected locations. The location
              root folder is never removed. Phone backup locations are skipped.
            </p>
            {cleanupMessage && <p className="wizard-utilities-message">{cleanupMessage}</p>}
            {cleanupError && (
              <p className="wizard-error" role="alert">
                {cleanupError}
              </p>
            )}
            <button
              type="button"
              className="button-secondary"
              disabled={writableScopeIds.length === 0 || cleanupBusy}
              onClick={() => void deleteEmptyFolders()}
            >
              {cleanupBusy ? 'Removing…' : 'Delete empty folders'}
            </button>
          </div>

          <div className="wizard-actions">
            <button className="button-primary" disabled={scopeIds.size === 0} onClick={buildPlan}>
              Preview changes
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'preview' && plan) {
    const renames = plan.moves.filter((m) => m.renamed).length;
    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card" style={{ maxWidth: 760 }}>
          <h2>Preview</h2>
          <p className="subtitle">
            <strong>{plan.moves.length}</strong> file{plan.moves.length === 1 ? '' : 's'} will be
            moved · <strong>{plan.alreadyOrganized}</strong> already in place
            {renames > 0 && (
              <>
                {' '}
                · <strong>{renames}</strong> renamed to avoid collisions
              </>
            )}
          </p>

          {plan.moves.length > 0 && (
            <div className="move-list">
              {plan.moves.map((m) => (
                <div key={m.photoId} className="move-row">
                  <span className="move-from" title={m.from}>
                    {m.from}
                  </span>
                  <span className="move-arrow">→</span>
                  <span className="move-to" title={m.to}>
                    {m.to}
                    {m.renamed && <span className="badge similar"> renamed</span>}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="wizard-actions">
            <button className="button-secondary" onClick={restart}>
              Back
            </button>
            <button
              className="button-primary"
              disabled={plan.moves.length === 0 || !!findTask('organize-apply', 'running')}
              onClick={apply}
            >
              {plan.moves.length === 0
                ? 'Nothing to move'
                : `Move ${plan.moves.length} file${plan.moves.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'applying') {
    const total = plan?.moves.length ?? progress?.total ?? 0;
    const done = progress?.done ?? 0;
    const pct = progressPercent({ done, total });
    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Organizing…</h2>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <p className="progress-label">
            {formatProgressCount(done, total, 'Starting…')}
          </p>
          <p className="subtitle" style={{ marginTop: 12 }}>
            You can switch to Library or another view — progress appears in the sidebar at the
            bottom left.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="wizard">
      {steps}
      <div className="wizard-card">
        <h2>Organization complete</h2>
        <p className="subtitle">
          Moved {result?.moved ?? 0} file{result?.moved === 1 ? '' : 's'}.
          {result && result.failed.length > 0 && ` ${result.failed.length} could not be moved.`}
        </p>
        {result && result.failed.length > 0 && (
          <ul className="subtitle">
            {result.failed.map((f) => (
              <li key={f.photoId}>
                {f.from}: {f.error}
              </li>
            ))}
          </ul>
        )}
        <div className="wizard-actions">
          <button className="button-primary" onClick={restart}>
            Organize again
          </button>
        </div>
      </div>
    </div>
  );
}
