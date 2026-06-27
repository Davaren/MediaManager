import { useCatalogRequestSync } from '../../../orchestration/useCatalogRequestSync';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../../api';
import {
  useBackgroundTaskActions,
  useBackgroundTaskState,
} from '../../../context/BackgroundTasks';
import { useResumeBackgroundTask } from '../../../hooks/useResumeBackgroundTask';
import { useWizardLocationScope } from '../../../hooks/useWizardLocationScope';
import { confirmAsync } from '../../../lib/globalFeedback';
import { isBackupLocationKind } from '../../../backupPhotos';
import { formatProgressCount } from '../../../shared/progressLabel';
import ProgressTrack from '../../../components/ui/ProgressTrack';
import type {
  ManagedLocation,
  MetadataEmbedPlan,
  MetadataEmbedResult,
  MetadataEmbedScope,
  PhotosQueryOptions,
} from '../../../shared/types';
import WizardLocationScopePicker from './WizardLocationScopePicker';
import WizardSteps from '../../../components/ui/WizardSteps';

type Step = 'configure' | 'preview' | 'running' | 'done';
type ScopeMode = 'selected' | 'query' | 'locations';

interface Props {
  locations: ManagedLocation[];
  selectedPhotoIds?: string[];
  libraryQuery?: PhotosQueryOptions;
  hasActiveLibraryFilters?: boolean;
  libraryMatchCount?: number;
  resumeTaskId?: string | null;
  onResumeConsumed?: () => void;
}

const STEP_ORDER: Step[] = ['configure', 'preview', 'running', 'done'];

export default function EmbedMetadataWizard({
  locations,
  selectedPhotoIds,
  libraryQuery,
  hasActiveLibraryFilters,
  libraryMatchCount = 0,
  resumeTaskId,
  onResumeConsumed,
}: Props) {
  const requestCatalogSync = useCatalogRequestSync();
  const { tasks } = useBackgroundTaskState();
  const { startMetadataEmbed, getTask, cancelTask } = useBackgroundTaskActions();
  const writableLocations = useMemo(
    () => locations.filter((l) => !isBackupLocationKind(l.kind)),
    [locations],
  );
  const { scopeIds, toggleScope } = useWizardLocationScope(writableLocations);

  const [step, setStep] = useState<Step>('configure');
  const [scopeMode, setScopeMode] = useState<ScopeMode>(
    selectedPhotoIds?.length ? 'selected' : hasActiveLibraryFilters ? 'query' : 'locations',
  );
  const [plan, setPlan] = useState<MetadataEmbedPlan | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [embedTaskId, setEmbedTaskId] = useState<string | null>(null);
  const [result, setResult] = useState<MetadataEmbedResult | null>(null);

  const embedTask = embedTaskId
    ? tasks.find((t) => t.id === embedTaskId) ?? getTask(embedTaskId)
    : undefined;

  const buildScope = (): MetadataEmbedScope => {
    if (scopeMode === 'selected' && selectedPhotoIds?.length) {
      return { photoIds: selectedPhotoIds };
    }
    if (scopeMode === 'query' && libraryQuery) {
      return { query: libraryQuery };
    }
    return { locationIds: [...scopeIds] };
  };

  const loadPlan = async () => {
    setPlanLoading(true);
    setPlanError(null);
    try {
      const next = await api.planEmbedMetadata(buildScope());
      setPlan(next);
      setStep('preview');
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    } finally {
      setPlanLoading(false);
    }
  };

  const finish = (embedResult: MetadataEmbedResult) => {
    setResult(embedResult);
    setStep('done');
    if (embedResult.embedded > 0) {
      requestCatalogSync('metadata-embed-complete', 'metadata-embed');
    }
  };

  useResumeBackgroundTask(
    'metadata-embed',
    resumeTaskId,
    onResumeConsumed,
    (taskId) => {
      setEmbedTaskId(taskId);
      const task = getTask(taskId);
      if (task?.result) finish(task.result as MetadataEmbedResult);
    },
    (taskId) => {
      setEmbedTaskId(taskId);
      setStep('running');
    },
  );

  useEffect(() => {
    if (!embedTask) return;
    if (embedTask.status === 'completed' && embedTask.result) {
      finish(embedTask.result as MetadataEmbedResult);
    } else if (embedTask.status === 'cancelled' || embedTask.status === 'failed') {
      setEmbedTaskId(null);
      setStep('configure');
    }
  }, [embedTask?.status, embedTask?.result]);

  const startEmbed = async () => {
    if (!plan || plan.embeddable.length === 0) return;
    const skipped = plan.skipped.length;
    const message = [
      `Embed metadata into ${plan.embeddable.length} file${plan.embeddable.length === 1 ? '' : 's'}?`,
      'Image files may be re-encoded, which can slightly change file size or quality.',
      skipped > 0 ? `${skipped} item${skipped === 1 ? '' : 's'} will be skipped.` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    if (
      !(await confirmAsync({
        message,
        destructive: true,
      }))
    ) {
      return;
    }

    const id = startMetadataEmbed(buildScope(), `Embed metadata (${plan.embeddable.length})`);
    setEmbedTaskId(id);
    setStep('running');
  };

  const cancelEmbed = () => {
    if (embedTaskId) cancelTask(embedTaskId);
    setEmbedTaskId(null);
    setStep('configure');
  };

  const restart = () => {
    setResult(null);
    setPlan(null);
    setStep('configure');
  };

  const stepIndex = STEP_ORDER.indexOf(step);
  const steps = <WizardSteps stepCount={STEP_ORDER.length} activeIndex={stepIndex} />;

  if (step === 'configure') {
    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Embed metadata into files</h2>
          <p className="subtitle">
            Writes app metadata (caption, tags, rating, notes, date taken) into the original media
            files. Phone backup locations are skipped.
          </p>

          <fieldset className="wizard-fieldset">
            <legend>Scope</legend>
            {selectedPhotoIds && selectedPhotoIds.length > 0 ? (
              <label className="check-row">
                <input
                  type="radio"
                  name="embed-scope"
                  checked={scopeMode === 'selected'}
                  onChange={() => setScopeMode('selected')}
                />
                <span>Selected photos ({selectedPhotoIds.length})</span>
              </label>
            ) : null}
            {hasActiveLibraryFilters && libraryQuery ? (
              <label className="check-row">
                <input
                  type="radio"
                  name="embed-scope"
                  checked={scopeMode === 'query'}
                  onChange={() => setScopeMode('query')}
                />
                <span>Current library filter ({libraryMatchCount.toLocaleString()} matches)</span>
              </label>
            ) : null}
            <label className="check-row">
              <input
                type="radio"
                name="embed-scope"
                checked={scopeMode === 'locations'}
                onChange={() => setScopeMode('locations')}
              />
              <span>Managed locations</span>
            </label>
          </fieldset>

          {scopeMode === 'locations' ? (
            <WizardLocationScopePicker
              locations={writableLocations}
              scopeIds={scopeIds}
              onToggle={toggleScope}
              showBackupWarning={false}
            />
          ) : null}

          {planError ? (
            <p className="wizard-error" role="alert">
              {planError}
            </p>
          ) : null}

          <div className="wizard-actions">
            <button
              type="button"
              className="button-primary"
              disabled={
                planLoading ||
                (scopeMode === 'locations' && scopeIds.size === 0) ||
                (scopeMode === 'selected' && !selectedPhotoIds?.length) ||
                (scopeMode === 'query' && !libraryQuery)
              }
              onClick={() => void loadPlan()}
            >
              {planLoading ? 'Checking…' : 'Preview'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'preview' && plan) {
    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Preview</h2>
          <ul className="wizard-summary-list">
            <li>{plan.photoIds.length.toLocaleString()} photos in scope</li>
            <li>{plan.embeddable.length.toLocaleString()} can be embedded</li>
            {plan.readOnly > 0 ? <li>{plan.readOnly.toLocaleString()} skipped (read-only backup)</li> : null}
            {plan.unsupported > 0 ? (
              <li>{plan.unsupported.toLocaleString()} skipped (unsupported format)</li>
            ) : null}
            {plan.skipped.length - plan.readOnly - plan.unsupported > 0 ? (
              <li>
                {(plan.skipped.length - plan.readOnly - plan.unsupported).toLocaleString()} skipped
                (no metadata or missing file)
              </li>
            ) : null}
          </ul>
          <div className="wizard-actions">
            <button type="button" className="button-secondary" onClick={() => setStep('configure')}>
              Back
            </button>
            <button
              type="button"
              className="button-primary"
              disabled={plan.embeddable.length === 0}
              onClick={() => void startEmbed()}
            >
              Embed metadata
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'running') {
    const progress = embedTask?.progress;
    return (
      <div className="wizard">
        {steps}
        <div className="wizard-card">
          <h2>Embedding metadata</h2>
          <p className="subtitle">
            {progress
              ? formatProgressCount(progress.done, progress.total, 'Starting')
              : 'Starting…'}
          </p>
          <ProgressTrack progress={progress} />
          <div className="wizard-actions">
            <button type="button" className="button-secondary" onClick={cancelEmbed}>
              Cancel
            </button>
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
          <h2>Done</h2>
          <p className="subtitle">
            Embedded metadata in {result.embedded} file{result.embedded === 1 ? '' : 's'}
            {result.skipped > 0 ? `, skipped ${result.skipped}` : ''}
            {result.failed > 0 ? `, failed ${result.failed}` : ''}.
          </p>
          <div className="wizard-actions">
            <button type="button" className="button-primary" onClick={restart}>
              Run again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
