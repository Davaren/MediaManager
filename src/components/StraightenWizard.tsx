import { useCatalogRequestSync } from '../orchestration/useCatalogRequestSync';
import { useCallback, useMemo } from 'react';

import { useBackgroundTaskActions } from '../context/BackgroundTasks';
import { useWizardBackgroundTask, WIZARD_STEP_ORDER } from '../hooks/useWizardBackgroundTask';
import { useWizardLocationScope } from '../hooks/useWizardLocationScope';
import WizardLocationScopePicker from './WizardLocationScopePicker';
import WizardConfigureStep from './wizard/WizardConfigureStep';
import WizardDoneStep from './wizard/WizardDoneStep';
import WizardProgressStep from './wizard/WizardProgressStep';
import { isBackupLocationKind } from '../backupPhotos';
import type { ImageStraightenProgress, ImageStraightenResult, ManagedLocation } from '../shared/types';

interface Props {
  locations: ManagedLocation[];
  onPhotosChanged?: () => void;
  resumeTaskId?: string | null;
  onResumeConsumed?: () => void;
}

function formatStraightenReason(reason?: string): string {
  return reason ? reason.replaceAll('_', ' ') : 'unknown';
}

export default function StraightenWizard({
  locations,
  onPhotosChanged,
  resumeTaskId,
  onResumeConsumed,
}: Props) {
  const requestCatalogSync = useCatalogRequestSync();
  const { startImageStraighten } = useBackgroundTaskActions();
  const scannableLocations = useMemo(
    () => locations.filter((l) => !isBackupLocationKind(l.kind)),
    [locations],
  );

  const { scopeIds, toggleScope } = useWizardLocationScope(scannableLocations);

  const onCompleted = useCallback(
    (straightenResult: ImageStraightenResult) => {
      if (straightenResult.straightened > 0) {
        requestCatalogSync('straighten-complete', 'straighten');
        onPhotosChanged?.();
      }
    },
    [onPhotosChanged, requestCatalogSync],
  );

  const {
    step,
    stepIndex,
    result,
    taskError,
    showDetails,
    setShowDetails,
    progress: taskProgress,
    start,
    cancel,
    restart,
    isRunning,
  } = useWizardBackgroundTask<ImageStraightenResult>({
    kind: 'image-straighten',
    resumeTaskId,
    onResumeConsumed,
    onCompleted,
    startTask: () => startImageStraighten({ locationIds: [...scopeIds] }),
    failMessage: 'Straighten failed',
    cancelledMessage: 'Straighten cancelled',
  });

  const progress: ImageStraightenProgress | null = taskProgress
    ? {
        phase:
          taskProgress.label === 'Done'
            ? 'done'
            : taskProgress.label === 'Straightening photos'
              ? 'straightening'
              : 'detecting',
        done: taskProgress.done,
        total: taskProgress.total,
        label: taskProgress.label,
      }
    : step === 'scanning'
      ? { phase: 'detecting', done: 0, total: 0, label: 'Straightening photos' }
      : null;

  if (step === 'configure') {
    return (
      <WizardConfigureStep
        stepCount={WIZARD_STEP_ORDER.length}
        activeIndex={stepIndex}
        title="Auto straighten photos"
        subtitle={
          <>
            Detects sideways or upside-down photos (using face detection or scene analysis) and
            rotates them upright. Face tags and thumbnails are re-analyzed after rotation. Originals
            are kept as a <code>.bak</code> file next to each rotated photo.
          </>
        }
        taskError={taskError}
        actions={
          <button
            type="button"
            className="button-primary"
            disabled={scopeIds.size === 0 || isRunning}
            onClick={start}
          >
            Start straighten
          </button>
        }
      >
        <div className="field-group">
          <label className="title">Locations to scan</label>
          <WizardLocationScopePicker
            locations={scannableLocations}
            scopeIds={scopeIds}
            onToggle={toggleScope}
            emptyMessage="Add a folder location first from the sidebar. Phone backups are not included."
            showBackupWarning={false}
          />
        </div>
      </WizardConfigureStep>
    );
  }

  if (step === 'scanning') {
    return (
      <WizardProgressStep
        stepCount={WIZARD_STEP_ORDER.length}
        activeIndex={stepIndex}
        title="Straightening photos…"
        progress={progress}
        startingLabel="Starting straighten…"
        onCancel={cancel}
      />
    );
  }

  const straightened = result?.straightened ?? 0;
  const skipped = result?.skipped ?? 0;
  const failed = result?.failed ?? 0;
  const detailItems = result?.items ?? [];

  return (
    <WizardDoneStep
      stepCount={WIZARD_STEP_ORDER.length}
      activeIndex={stepIndex}
      title="Straighten complete"
      summary={
        <>
          {straightened === 0
            ? `No photos needed rotation${skipped > 0 ? ` (${skipped} skipped)` : ''}.`
            : `Straightened ${straightened} photo${straightened === 1 ? '' : 's'}${failed > 0 ? `; ${failed} failed` : ''}${skipped > 0 ? `; ${skipped} skipped` : ''}.`}
          {straightened > 0 && ' Original files were saved with a .bak extension.'}
        </>
      }
      showDetailsToggle={detailItems.length > 0}
      showDetails={showDetails}
      onToggleDetails={() => setShowDetails((v) => !v)}
      details={
        detailItems.length > 0 ? (
          <ul className="subtitle" style={{ marginTop: 12 }}>
            {detailItems.map((item) => (
              <li key={item.id}>
                {item.name}
                {item.status === 'straightened' &&
                  ` — rotated ${item.degreesCw}° (${item.method ?? 'auto'}${item.confidence != null ? `, ${(item.confidence * 100).toFixed(0)}%` : ''})`}
                {item.status === 'straightened' && item.warning && ` — warning: ${item.warning}`}
                {item.status === 'failed' && ` — failed (${formatStraightenReason(item.reason)})`}
                {item.status === 'skipped' &&
                  item.reason &&
                  ` — skipped (${formatStraightenReason(item.reason)})`}
              </li>
            ))}
          </ul>
        ) : null
      }
      onRestart={restart}
    />
  );
}
