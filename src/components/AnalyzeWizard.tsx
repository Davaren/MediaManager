import { useEffect, useMemo, useState } from 'react';
import {
  useBackgroundTaskActions,
  useBackgroundTaskState,
} from '../context/BackgroundTasks';
import { useAiStatusQuery } from '../hooks/useDataQueries';
import { useResumeBackgroundTask } from '../hooks/useResumeBackgroundTask';
import { useWizardLocationScope } from '../hooks/useWizardLocationScope';
import WizardLocationScopePicker from './WizardLocationScopePicker';
import {
  formatProgressCount,
  hasProgressCounts,
  resolveProgressCounts,
} from '../shared/progressLabel';
import type {
  AnalysisSteps,
  AnalyzeOptions,
  AnalyzeResult,
  ManagedLocation,
} from '../shared/types';
import { DEFAULT_AI_SETTINGS } from '../shared/types';
import { analysisStepsSummary, resolveAnalysisSteps } from '../shared/analysisSteps';
import { useCatalogRequestSync } from '../orchestration/useCatalogRequestSync';
import { api } from '../api';
import WizardSteps from './ui/WizardSteps';
import ProgressTrack from './ui/ProgressTrack';

type Step = 'configure' | 'scanning' | 'done';

const STEP_ORDER: Step[] = ['configure', 'scanning', 'done'];

interface Props {
  locations: ManagedLocation[];
  selectedPhotoIds?: string[];
  forceReanalyze: boolean;
  onForceReanalyzeChange: (value: boolean) => void;
  onPhotosChanged?: () => void;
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
  const requestCatalogSync = useCatalogRequestSync();
  const { tasks } = useBackgroundTaskState();
  const { startAiAnalysis, getTask, cancelTask, findTask } = useBackgroundTaskActions();
  const [step, setStep] = useState<Step>('configure');
  const { scopeIds, toggleScope } = useWizardLocationScope(locations);
  const [faceTier, setFaceTier] = useState(DEFAULT_AI_SETTINGS.faceTier);
  const [captionProvider, setCaptionProvider] = useState(DEFAULT_AI_SETTINGS.captionProvider);
  const [aiDefaults, setAiDefaults] = useState(DEFAULT_AI_SETTINGS);
  const [stepOverrides, setStepOverrides] = useState<Partial<AnalysisSteps>>({});
  const [scanTaskId, setScanTaskId] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const { data: aiStatus } = useAiStatusQuery();
  const captionStatus = aiStatus?.caption ?? null;
  const installStatus = aiStatus?.models ?? null;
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
    void api.getSettings().then((s) => {
      const ai = { ...DEFAULT_AI_SETTINGS, ...s.ai };
      setAiDefaults(ai);
      setFaceTier(ai.faceTier);
      setCaptionProvider(ai.captionProvider);
      setStepOverrides({});
    });
  }, []);

  const resolvedSteps = useMemo(
    () => resolveAnalysisSteps(aiDefaults, { steps: stepOverrides }),
    [aiDefaults, stepOverrides],
  );

  const setStepOverride = (key: keyof AnalysisSteps, value: boolean) => {
    setStepOverrides((prev) => ({ ...prev, [key]: value }));
  };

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
      requestCatalogSync('analyze-complete', 'analyze');
      onPhotosChanged?.();
      void api.getReviewQueueStats().then((stats) => {
        setReviewPending(stats.badgeCount > 0);
      });
    } else if (scanTask.status === 'failed') {
      setLastError(scanTask.error ?? 'Analysis failed');
      setScanTaskId(null);
      setStep('configure');
    } else if (scanTask.status === 'cancelled') {
      setScanTaskId(null);
      setStep('configure');
    }
  }, [scanTask?.status, scanTask?.result, scanTask?.error, onPhotosChanged, step, requestCatalogSync]);

  const returnToConfigure = () => {
    setScanTaskId(null);
    setResult(null);
    setStep('configure');
  };

  const startScan = (force = forceReanalyze) => {
    if (scanTaskId && scanTask?.status === 'running') {
      cancelTask(scanTaskId);
    }

    const options: AnalyzeOptions = {
      locationIds: selectedPhotoIds?.length ? undefined : [...scopeIds],
      photoIds: selectedPhotoIds?.length ? selectedPhotoIds : undefined,
      useCaptions: resolvedSteps.captions,
      steps: stepOverrides,
      force: force === true,
    };
    const taskId = startAiAnalysis(options);
    setScanTaskId(taskId);
    setStep('scanning');
    setResult(null);
    setLastError(null);
  };

  const scanningProgress = scanTask?.progress ?? null;

  const progressIndeterminate =
    scanTask?.status === 'running' && !hasProgressCounts(scanningProgress);

  const allSkipped = result != null && result.analyzed === 0 && result.failed === 0 && result.skipped > 0;
  const enhancedBlocked = faceTier === 'enhanced' && installStatus && !installStatus.enhancedReady;
  const scopeDisabled =
    enhancedBlocked ||
    (!selectedPhotoIds?.length && scopeIds.size === 0) ||
    locations.length === 0 ||
    (!resolvedSteps.faceDetection &&
      !resolvedSteps.faceEmbeddings &&
      !resolvedSteps.sceneTags &&
      !resolvedSteps.captions);

  const stepIndex = STEP_ORDER.indexOf(step);
  const steps = <WizardSteps stepCount={STEP_ORDER.length} activeIndex={stepIndex} />;

  const profileSummary = analysisStepsSummary(resolvedSteps);

  if (step === 'configure') {
    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Analyze photos with AI</h2>
          <p className="subtitle">
            Detect faces, suggest scene tags, and optionally generate captions using your configured
            AI profile ({faceTier}: {profileSummary}). Analysis runs in the background — you can browse the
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
            <WizardLocationScopePicker
              locations={locations}
              scopeIds={scopeIds}
              onToggle={toggleScope}
              selectedPhotoIds={selectedPhotoIds}
            />
          </div>

          <div className="field-group">
            <label className="title">Analysis steps</label>
            <label className="check-row" style={{ paddingLeft: 0 }}>
              <input
                type="checkbox"
                checked={resolvedSteps.faceDetection}
                onChange={(e) => setStepOverride('faceDetection', e.target.checked)}
              />
              <span>Face detection</span>
            </label>
            <label className="check-row" style={{ paddingLeft: 0 }}>
              <input
                type="checkbox"
                checked={resolvedSteps.faceEmbeddings}
                disabled={faceTier === 'cloud'}
                onChange={(e) => setStepOverride('faceEmbeddings', e.target.checked)}
              />
              <span>
                Face embeddings
                {faceTier === 'enhanced' ? ' (AuraFace recognition)' : ''}
              </span>
            </label>
            {faceTier === 'cloud' && (
              <p className="subtitle" style={{ marginTop: 4 }}>
                Cloud face providers always include embeddings with detection.
              </p>
            )}
            <label className="check-row" style={{ paddingLeft: 0 }}>
              <input
                type="checkbox"
                checked={resolvedSteps.sceneTags}
                onChange={(e) => setStepOverride('sceneTags', e.target.checked)}
              />
              <span>Scene tags</span>
            </label>
            <label className="check-row" style={{ paddingLeft: 0 }}>
              <input
                type="checkbox"
                checked={resolvedSteps.captions}
                disabled={captionProvider === 'none'}
                onChange={(e) => setStepOverride('captions', e.target.checked)}
              />
              <span>AI captions</span>
            </label>
            {resolvedSteps.captions && captionStatus && (
              <p
                className={`ollama-status ollama-status--${captionStatus.available ? 'ok' : 'off'}`}
              >
                {captionStatus.available
                  ? `Caption provider connected (${captionStatus.model ?? captionStatus.provider})`
                  : captionStatus.error ?? 'Caption provider not available'}
              </p>
            )}
          </div>

          <div className="field-group">
            <label className="title">Other options</label>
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
          <ProgressTrack progress={scanningProgress} indeterminate={progressIndeterminate} />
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
