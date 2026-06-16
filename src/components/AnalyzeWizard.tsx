import { useEffect, useMemo, useState } from 'react';
import { useBackgroundTasks } from '../context/BackgroundTasks';
import { useResumeBackgroundTask } from '../hooks/useResumeBackgroundTask';
import { isBackupLocationKind } from '../backupPhotos';
import { locationDisplayName } from '../format';
import { formatTaskProgressLabel, hasProgressCounts, progressPercent } from '../shared/progressLabel';
import type {
  AnalyzeOptions,
  AnalyzeResult,
  CaptionProviderStatus,
  ManagedLocation,
  ModelInstallStatus,
} from '../shared/types';
import { DEFAULT_AI_SETTINGS } from '../shared/types';
import { api } from '../api';

type Step = 'configure' | 'scanning' | 'done';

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
  const { startAiAnalysis, getTask, cancelTask } = useBackgroundTasks();
  const [step, setStep] = useState<Step>('configure');
  const [scopeIds, setScopeIds] = useState<Set<string>>(() => new Set(locations.map((l) => l.id)));
  const [useCaptions, setUseCaptions] = useState(true);
  const [faceTier, setFaceTier] = useState(DEFAULT_AI_SETTINGS.faceTier);
  const [captionProvider, setCaptionProvider] = useState(DEFAULT_AI_SETTINGS.captionProvider);
  const [scanTaskId, setScanTaskId] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [captionStatus, setCaptionStatus] = useState<CaptionProviderStatus | null>(null);
  const [installStatus, setInstallStatus] = useState<ModelInstallStatus | null>(null);
  const [reviewPending, setReviewPending] = useState(false);

  const scanTask = scanTaskId ? getTask(scanTaskId) : undefined;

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
    if (!scanTask) return;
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
      setStep('configure');
    } else if (scanTask.status === 'cancelled') {
      setStep('configure');
    }
  }, [scanTask?.status, scanTask?.result, scanTask?.error, onPhotosChanged]);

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

  const progressPct = progressPercent(scanTask?.progress, scanTask?.status === 'completed');
  const progressIndeterminate =
    scanTask?.status === 'running' && !hasProgressCounts(scanTask?.progress);

  const allSkipped = result != null && result.analyzed === 0 && result.failed === 0 && result.skipped > 0;
  const enhancedBlocked = faceTier === 'enhanced' && installStatus && !installStatus.enhancedReady;

  return (
    <div className="wizard analyze-wizard">
      {step === 'configure' && (
        <div className="wizard-panel">
          <h2>Analyze photos with AI</h2>
          <p className="wizard-lead">
            Detect faces, suggest scene tags, and optionally generate captions using your configured AI
            profile ({faceTier} faces
            {captionProvider !== 'none' ? ', remote LLM captions' : ''}).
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

          {selectedPhotoIds && selectedPhotoIds.length > 0 ? (
            <p className="wizard-scope-note">Scope: {selectedPhotoIds.length} selected photo(s)</p>
          ) : (
            <div className="wizard-scope">
              <span className="wizard-label">Locations to analyze</span>
              {backupInScope && (
                <p className="wizard-warning" role="alert">
                  Phone backup locations are included. Analysis runs on backup media only — changes
                  are stored in the app, not in the backup files.
                </p>
              )}
              {locations.map((loc) => (
                <label key={loc.id} className="wizard-check">
                  <input
                    type="checkbox"
                    checked={scopeIds.has(loc.id)}
                    onChange={() => toggleScope(loc.id)}
                  />
                  {locationDisplayName(loc)}
                </label>
              ))}
            </div>
          )}

          {captionProvider !== 'none' && (
            <>
              <label className="wizard-check">
                <input
                  type="checkbox"
                  checked={useCaptions}
                  onChange={(e) => setUseCaptions(e.target.checked)}
                />
                Include AI captions
              </label>
              {useCaptions && captionStatus && (
                <p className={`ollama-status ollama-status--${captionStatus.available ? 'ok' : 'off'}`}>
                  {captionStatus.available
                    ? `Caption provider connected (${captionStatus.model ?? captionStatus.provider})`
                    : captionStatus.error ?? 'Caption provider not available'}
                </p>
              )}
            </>
          )}

          <label className="wizard-check">
            <input
              type="checkbox"
              checked={forceReanalyze}
              onChange={(e) => onForceReanalyzeChange(e.target.checked)}
            />
            Re-analyze already processed photos
          </label>

          <div className="wizard-actions">
            <button
              className="button-primary"
              disabled={
                enhancedBlocked ||
                (!selectedPhotoIds?.length && scopeIds.size === 0) ||
                locations.length === 0
              }
              onClick={() => startScan(forceReanalyze)}
            >
              Start analysis
            </button>
            <button
              className="button-secondary"
              disabled={
                enhancedBlocked ||
                (!selectedPhotoIds?.length && scopeIds.size === 0) ||
                locations.length === 0
              }
              onClick={() => {
                onForceReanalyzeChange(true);
                startScan(true);
              }}
            >
              Re-analyze all
            </button>
          </div>
        </div>
      )}

      {step === 'scanning' && (
        <div className="wizard-panel">
          <h2>Analyzing photos…</h2>
          <div
            className={`progress-track${progressIndeterminate ? ' progress-track--indeterminate' : ''}`}
          >
            <div
              className="progress-fill"
              style={progressIndeterminate ? undefined : { width: `${progressPct}%` }}
            />
          </div>
          <p className="wizard-progress-text">
            {formatTaskProgressLabel(scanTask?.progress, 'Loading models…')}
          </p>
          {scanTask?.status === 'running' && (
            <button className="button-secondary" onClick={() => scanTaskId && cancelTask(scanTaskId)}>
              Cancel
            </button>
          )}
          {scanTask?.status === 'failed' && (
            <p className="wizard-error">{scanTask.error}</p>
          )}
        </div>
      )}

      {step === 'done' && result && (
        <div className="wizard-panel">
          <h2>Analysis complete</h2>
          <ul className="analyze-result-list">
            <li>{result.analyzed} photo(s) analyzed</li>
            <li>{result.skipped} skipped (unchanged or non-image)</li>
            {result.failed > 0 && <li>{result.failed} failed</li>}
          </ul>
          {allSkipped && (
            <p className="wizard-error">
              No photos were analyzed because they are already up to date. Use{' '}
              <strong>Re-analyze all</strong> to process them again.
            </p>
          )}
          <div className="wizard-actions">
            {reviewPending && onReviewFaces && (
              <button className="button-primary" onClick={onReviewFaces}>
                Review faces
              </button>
            )}
            <button
              className={reviewPending && onReviewFaces ? 'button-secondary' : 'button-primary'}
              onClick={() => {
                onForceReanalyzeChange(true);
                startScan(true);
              }}
            >
              Re-analyze all
            </button>
            <button className="button-secondary" onClick={() => setStep('configure')}>
              Change options
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
