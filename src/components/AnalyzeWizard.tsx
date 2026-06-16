import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackgroundTasks } from '../context/BackgroundTasks';
import { useResumeBackgroundTask } from '../hooks/useResumeBackgroundTask';
import { isBackupLocationKind } from '../backupPhotos';
import { locationDisplayName } from '../format';
import {
  formatProgressCount,
  hasProgressCounts,
  progressPercent,
  resolveProgressCounts,
} from '../shared/progressLabel';
import type {
  AiProgress,
  AnalyzeOptions,
  AnalyzeResult,
  CaptionProviderStatus,
  ManagedLocation,
  ModelInstallStatus,
} from '../shared/types';
import { DEFAULT_AI_SETTINGS } from '../shared/types';
import { api } from '../api';
import WizardSteps from './ui/WizardSteps';

type Step = 'configure' | 'scanning' | 'done';

const STEP_ORDER: Step[] = ['configure', 'scanning', 'done'];

interface Props {
  locations: ManagedLocation[];
  selectedPhotoIds?: string[];
  forceReanalyze: boolean;
  onForceReanalyzeChange: (value: boolean) => void;
  onPhotosChanged: () => void;
  onReviewFaces?: () => void;
  resumeTaskId?: string | null;
  onResumeConsumed?: () => void;
}

export default function AnalyzeWizard({
  locations,
  selectedPhotoIds,
  forceReanalyze,
  onForceReanalyzeChange,
  onPhotosChanged,
  onReviewFaces,
  resumeTaskId,
  onResumeConsumed,
}: Props) {
  const { startAiAnalysis, getTask, cancelTask, findTask, tasks } = useBackgroundTasks();
  const [step, setStep] = useState<Step>('configure');
  const [liveProgress, setLiveProgress] = useState<AiProgress | null>(null);
  const [scopeIds, setScopeIds] = useState<Set<string>>(() => new Set(locations.map((l) => l.id)));
  const knownLocationIdsRef = useRef<Set<string> | null>(null);
  const [useCaptions, setUseCaptions] = useState(true);
  const [faceTier, setFaceTier] = useState(DEFAULT_AI_SETTINGS.faceTier);
  const [captionProvider, setCaptionProvider] = useState(DEFAULT_AI_SETTINGS.captionProvider);
  const [scanTaskId, setScanTaskId] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [captionStatus, setCaptionStatus] = useState<CaptionProviderStatus | null>(null);
  const [installStatus, setInstallStatus] = useState<ModelInstallStatus | null>(null);
  const [reviewPending, setReviewPending] = useState(false);

  const scanTask = useMemo(() => {
    if (scanTaskId) {
      return tasks.find((t) => t.id === scanTaskId) ?? getTask(scanTaskId);
    }
    if (step === 'scanning') {
      return findTask('ai-analysis', 'running');
    }
    return undefined;
  }, [tasks, scanTaskId, step, getTask, findTask]);

  useEffect(() => {
    if (step !== 'scanning') {
      setLiveProgress(null);
      return;
    }
    return api.onAiProgress((p) => {
      setLiveProgress(p);
    });
  }, [step]);

  const backupInScope = useMemo(
    () =>
      !selectedPhotoIds?.length &&
      [...scopeIds].some((id) => {
        const loc = locations.find((l) => l.id === id);
        return loc && isBackupLocationKind(loc.kind);
      }),
    [scopeIds, locations, selectedPhotoIds],
  );

  useEffect(() => {
    void api.getSettings().then((s) => {
      const ai = { ...DEFAULT_AI_SETTINGS, ...s.ai };
      setFaceTier(ai.faceTier);
      setCaptionProvider(ai.captionProvider);
      setUseCaptions(ai.captionProvider !== 'none');
    });
    void api.getCaptionProviderStatus().then(setCaptionStatus);
    void api.getModelInstallStatus().then(setInstallStatus);
  }, []);

  // Auto-select newly added locations; keep user unchecked choices.
  useEffect(() => {
    const currentIds = new Set(locations.map((l) => l.id));
    const knownIds = knownLocationIdsRef.current;
    if (knownIds === null) {
      knownLocationIdsRef.current = currentIds;
      return;
    }

    setScopeIds((prev) => {
      const next = new Set([...prev].filter((id) => currentIds.has(id)));
      for (const loc of locations) {
        if (!knownIds.has(loc.id)) next.add(loc.id);
      }
      return next;
    });
    knownLocationIdsRef.current = currentIds;
  }, [locations]);

  useResumeBackgroundTask(
    'ai-analysis',
    resumeTaskId,
    onResumeConsumed,
    (taskId) => {
      setScanTaskId(taskId);
      const task = getTask(taskId);
      if (task?.result) {
        setResult(task.result as AnalyzeResult);
        setStep('done');
      }
    },
    (taskId) => {
      setScanTaskId(taskId);
      setStep('scanning');
    },
  );

  useEffect(() => {
    if (!scanTask || step !== 'scanning') return;
    if (scanTask.status === 'completed') {
      setResult(scanTask.result as AnalyzeResult);
      setLastError(null);
      setStep('done');
      onPhotosChanged();
      void api.getFaceReviewQueue().then((queue) => {
        setReviewPending(queue.faces.length + queue.tags.length > 0);
      });
    } else if (scanTask.status === 'failed') {
      setLastError(scanTask.error ?? 'Analysis failed');
      setScanTaskId(null);
      setStep('configure');
    } else if (scanTask.status === 'cancelled') {
      setScanTaskId(null);
      setStep('configure');
    }
  }, [scanTask?.status, scanTask?.result, scanTask?.error, onPhotosChanged, step]);

  const returnToConfigure = () => {
    setScanTaskId(null);
    setResult(null);
    setStep('configure');
  };

  const toggleScope = (id: string) => {
    setScopeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const startScan = (force = forceReanalyze) => {
    if (scanTaskId && scanTask?.status === 'running') {
      cancelTask(scanTaskId);
    }

    const options: AnalyzeOptions = {
      locationIds: selectedPhotoIds?.length ? undefined : [...scopeIds],
      photoIds: selectedPhotoIds?.length ? selectedPhotoIds : undefined,
      useCaptions: captionProvider === 'none' ? false : useCaptions,
      force: force === true,
    };
    const taskId = startAiAnalysis(options);
    setScanTaskId(taskId);
    setStep('scanning');
    setResult(null);
    setLastError(null);
  };

  const scanningProgress = useMemo(() => {
    const taskProgress = scanTask?.progress;
    if (liveProgress) {
      return {
        done: liveProgress.done,
        total: liveProgress.total,
        label: liveProgress.label,
        detail: liveProgress.label,
      };
    }
    return taskProgress ?? null;
  }, [liveProgress, scanTask?.progress]);

  const progressPct = progressPercent(scanningProgress, scanTask?.status === 'completed');
  const progressIndeterminate =
    scanTask?.status === 'running' && !hasProgressCounts(scanningProgress);

  const allSkipped = result != null && result.analyzed === 0 && result.failed === 0 && result.skipped > 0;
  const enhancedBlocked = faceTier === 'enhanced' && installStatus && !installStatus.enhancedReady;
  const scopeDisabled =
    enhancedBlocked ||
    (!selectedPhotoIds?.length && scopeIds.size === 0) ||
    locations.length === 0;

  const stepIndex = STEP_ORDER.indexOf(step);
  const steps = <WizardSteps stepCount={STEP_ORDER.length} activeIndex={stepIndex} />;

  const profileSummary =
    captionProvider !== 'none'
      ? `${faceTier} faces, remote LLM captions`
      : `${faceTier} faces`;

  if (step === 'configure') {
    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Analyze photos with AI</h2>
          <p className="subtitle">
            Detect faces, suggest scene tags, and optionally generate captions using your configured
            AI profile ({profileSummary}). Analysis runs in the background — you can browse the
            library while it completes.
          </p>

          {enhancedBlocked && (
            <p className="wizard-error" role="alert">
              Enhanced models are not downloaded yet. Download them in AI Settings before analyzing.
            </p>
          )}

          {lastError && (
            <p className="wizard-error" role="alert">
              {lastError}
            </p>
          )}

          <div className="field-group">
            <label className="title">Scope</label>
            {selectedPhotoIds && selectedPhotoIds.length > 0 ? (
              <p className="wizard-warning" role="status">
                {selectedPhotoIds.length} selected photo(s) from the library will be analyzed.
              </p>
            ) : locations.length === 0 ? (
              <p className="subtitle">Add a folder location first from the sidebar.</p>
            ) : (
              <>
                {backupInScope && (
                  <p className="wizard-warning" role="alert">
                    Phone backup locations are included. Analysis runs on backup media only — changes
                    are stored in the app, not in the backup files.
                  </p>
                )}
                {locations.map((loc) => (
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
              </>
            )}
          </div>

          <div className="field-group">
            <label className="title">Analysis options</label>
            {captionProvider !== 'none' && (
              <>
                <label className="check-row" style={{ paddingLeft: 0 }}>
                  <input
                    type="checkbox"
                    checked={useCaptions}
                    onChange={(e) => setUseCaptions(e.target.checked)}
                  />
                  <span>Include AI captions</span>
                </label>
                {useCaptions && captionStatus && (
                  <p
                    className={`ollama-status ollama-status--${captionStatus.available ? 'ok' : 'off'}`}
                  >
                    {captionStatus.available
                      ? `Caption provider connected (${captionStatus.model ?? captionStatus.provider})`
                      : captionStatus.error ?? 'Caption provider not available'}
                  </p>
                )}
              </>
            )}
            <label className="check-row" style={{ paddingLeft: 0 }}>
              <input
                type="checkbox"
                checked={forceReanalyze}
                onChange={(e) => onForceReanalyzeChange(e.target.checked)}
              />
              <span>Re-analyze already processed photos</span>
            </label>
          </div>

          <div className="wizard-actions">
            <button
              type="button"
              className="button-primary"
              disabled={scopeDisabled}
              onClick={() => startScan(forceReanalyze)}
            >
              Start analysis
            </button>
            <button
              type="button"
              className="button-secondary"
              disabled={scopeDisabled}
              onClick={() => {
                onForceReanalyzeChange(true);
                startScan(true);
              }}
            >
              Re-analyze all
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'scanning') {
    const counts = resolveProgressCounts(scanningProgress);
    const countLabel = counts
      ? formatProgressCount(counts.done, counts.total)
      : null;
    const detailLabel = scanningProgress?.detail ?? scanningProgress?.label;

    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Analyzing photos…</h2>
          <div
            className={`progress-track${progressIndeterminate ? ' progress-track--indeterminate' : ''}`}
          >
            <div
              className="progress-fill"
              style={progressIndeterminate ? undefined : { width: `${progressPct}%` }}
            />
          </div>
          <p className="progress-label">
            {countLabel ?? detailLabel ?? 'Loading models…'}
          </p>
          {countLabel && detailLabel && (
            <p className="subtitle" style={{ marginTop: 4 }}>
              {detailLabel}
            </p>
          )}
          <p className="subtitle" style={{ marginTop: 12 }}>
            You can switch to Library or another view — progress appears in the sidebar at the
            bottom left.
          </p>
          {scanTask?.status === 'failed' && (
            <p className="wizard-error" role="alert">
              {scanTask.error}
            </p>
          )}
          <div className="wizard-actions">
            {scanTask?.status === 'running' && (
              <button
                type="button"
                className="button-secondary"
                onClick={() => scanTaskId && cancelTask(scanTaskId)}
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (step === 'done' && result) {
    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Analysis complete</h2>
          <div className="analyze-result-stats">
            <div className="analyze-result-stat">
              <span className="analyze-result-stat-value">{result.analyzed}</span>
              <span className="analyze-result-stat-label">Analyzed</span>
            </div>
            <div className="analyze-result-stat">
              <span className="analyze-result-stat-value">{result.skipped}</span>
              <span className="analyze-result-stat-label">Skipped</span>
            </div>
            <div className="analyze-result-stat">
              <span className="analyze-result-stat-value">{result.failed}</span>
              <span className="analyze-result-stat-label">Failed</span>
            </div>
          </div>
          <p className="subtitle">
            {result.analyzed} photo(s) analyzed, {result.skipped} skipped (unchanged or non-image)
            {result.failed > 0 ? `, ${result.failed} failed` : ''}.
          </p>
          {allSkipped && (
            <p className="wizard-error">
              No photos were analyzed because they are already up to date. Use{' '}
              <strong>Re-analyze all</strong> to process them again.
            </p>
          )}
          <div className="wizard-actions">
            {reviewPending && onReviewFaces && (
              <button type="button" className="button-primary" onClick={onReviewFaces}>
                Review faces
              </button>
            )}
            <button
              type="button"
              className={reviewPending && onReviewFaces ? 'button-secondary' : 'button-primary'}
              onClick={() => {
                onForceReanalyzeChange(true);
                startScan(true);
              }}
            >
              Re-analyze all
            </button>
            <button type="button" className="button-secondary" onClick={returnToConfigure}>
              Change options
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
