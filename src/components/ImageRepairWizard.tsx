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
import type { ImageRepairProgress, ImageRepairResult, ManagedLocation } from '../shared/types';

interface Props {
  locations: ManagedLocation[];
  onPhotosChanged?: () => void;
  resumeTaskId?: string | null;
  onResumeConsumed?: () => void;
}

export default function ImageRepairWizard({
  locations,
  onPhotosChanged,
  resumeTaskId,
  onResumeConsumed,
}: Props) {
  const requestCatalogSync = useCatalogRequestSync();
  const { startImageRepair } = useBackgroundTaskActions();
  const scannableLocations = useMemo(
    () => locations.filter((l) => !isBackupLocationKind(l.kind)),
    [locations],
  );

  const { scopeIds, toggleScope } = useWizardLocationScope(scannableLocations);

  const onCompleted = useCallback(
    (repairResult: ImageRepairResult) => {
      if (repairResult.repaired > 0) {
        requestCatalogSync('image-repair-complete', 'image-repair');
        onPhotosChanged?.();
      }
    },
    [onPhotosChanged, requestCatalogSync],
  );

  const {
    step,
    stepIndex,
    result,
    showDetails,
    setShowDetails,
    progress: taskProgress,
    start,
    cancel,
    restart,
    isRunning,
  } = useWizardBackgroundTask<ImageRepairResult>({
    kind: 'image-repair',
    resumeTaskId,
    onResumeConsumed,
    onCompleted,
    startTask: () => startImageRepair({ locationIds: [...scopeIds] }),
    showFailureError: false,
  });

  const progress: ImageRepairProgress | null = taskProgress
    ? {
        phase:
          taskProgress.label === 'Repairing photos'
            ? 'repairing'
            : taskProgress.label === 'Done'
              ? 'done'
              : 'checking',
        done: taskProgress.done,
        total: taskProgress.total,
        label: taskProgress.label,
      }
    : step === 'scanning'
      ? { phase: 'checking', done: 0, total: 0, label: 'Checking photos' }
      : null;

  if (step === 'configure') {
    return (
      <WizardConfigureStep
        stepCount={WIZARD_STEP_ORDER.length}
        activeIndex={stepIndex}
        title="Repair corrupted photos"
        subtitle={
          <>
            Scans managed folders for photos that cannot be decoded (for example truncated JPEGs
            like Picture 022 (2).jpg). Recoverable files are re-encoded in place; the original is
            kept as a <code>.bak</code> file next to it.
          </>
        }
        actions={
          <button
            type="button"
            className="button-primary"
            disabled={scopeIds.size === 0 || isRunning}
            onClick={start}
          >
            Start repair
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
        title="Repairing photos…"
        progress={progress}
        startingLabel="Starting repair…"
        onCancel={cancel}
      />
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
    <WizardDoneStep
      stepCount={WIZARD_STEP_ORDER.length}
      activeIndex={stepIndex}
      title="Repair complete"
      summary={
        <>
          {repaired === 0 && corrupt === 0
            ? 'No corrupted photos were found in the selected locations.'
            : repaired === 0
              ? `Found ${corrupt} corrupted photo${corrupt === 1 ? '' : 's'} but could not recover any.`
              : `Repaired ${repaired} photo${repaired === 1 ? '' : 's'}${failed > 0 ? `; ${failed} could not be recovered` : ''}.`}
          {skippedBackup > 0 &&
            ` ${skippedBackup} skipped because a .bak backup already exists.`}
          {repaired > 0 && ' Original files were saved with a .bak extension.'}
        </>
      }
      showDetailsToggle={issueItems.length > 0}
      showDetails={showDetails}
      onToggleDetails={() => setShowDetails((v) => !v)}
      details={
        issueItems.length > 0 ? (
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
        ) : null
      }
      onRestart={restart}
    />
  );
}
