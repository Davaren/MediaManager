import { useCatalogRequestSync } from '../../../orchestration/useCatalogRequestSync';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../../api';
import {
  useBackgroundTaskActions,
  useBackgroundTaskState,
} from '../../../context/BackgroundTasks';
import { useResumeBackgroundTask } from '../../../hooks/useResumeBackgroundTask';
import { useWizardLocationScope } from '../../../hooks/useWizardLocationScope';
import { useAsyncAction } from '../../../hooks/useAsyncAction';
import { isBackupLocationKind } from '../../../backupPhotos';
import { locationDisplayName } from '../../../format';
import WizardLocationScopePicker from './WizardLocationScopePicker';
import WizardSteps from '../../../components/ui/WizardSteps';
import ProgressTrack from '../../../components/ui/ProgressTrack';
import type { ManagedLocation, PhoneBackupExportResult } from '../../../shared/types';

type Step = 'configure' | 'running' | 'done';

interface Props {
  locations: ManagedLocation[];
  onOpenLocation?: (locationId: string) => void;
  initialScopeIds?: string[];
  resumeTaskId?: string | null;
  onResumeConsumed?: () => void;
}

const STEP_ORDER: Step[] = ['configure', 'running', 'done'];

export default function PhoneBackupExportWizard({
  locations,
  onOpenLocation,
  initialScopeIds,
  resumeTaskId,
  onResumeConsumed,
}: Props) {
  const requestCatalogSync = useCatalogRequestSync();
  const { tasks } = useBackgroundTaskState();
  const { startPhoneBackupExport, getTask, cancelTask } = useBackgroundTaskActions();

  const unlockedBackups = useMemo(
    () =>
      locations.filter(
        (loc) => isBackupLocationKind(loc.kind) && !loc.backupMeta?.locked,
      ),
    [locations],
  );

  const { scopeIds, toggleScope } = useWizardLocationScope(unlockedBackups, {
    initialIds: initialScopeIds,
  });

  const [step, setStep] = useState<Step>('configure');
  const [parentDir, setParentDir] = useState('');
  const [folderName, setFolderName] = useState('Merged Backup');
  const [exportTaskId, setExportTaskId] = useState<string | null>(null);
  const [result, setResult] = useState<PhoneBackupExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedCount = scopeIds.size;
  const isMerge = selectedCount >= 2;

  const exportTask = exportTaskId
    ? tasks.find((t) => t.id === exportTaskId) ?? getTask(exportTaskId)
    : undefined;

  const finish = (exportResult: PhoneBackupExportResult) => {
    setResult(exportResult);
    setStep('done');
    requestCatalogSync('phone-backup-export-complete', 'phone-backup-export');
  };

  useResumeBackgroundTask(
    'phone-backup-export',
    resumeTaskId,
    onResumeConsumed,
    (taskId) => {
      setExportTaskId(taskId);
      const task = getTask(taskId);
      if (task?.result) finish(task.result as PhoneBackupExportResult);
    },
    (taskId) => {
      setExportTaskId(taskId);
      setStep('running');
    },
  );

  useEffect(() => {
    if (!exportTask) return;
    if (exportTask.status === 'completed' && exportTask.result) {
      finish(exportTask.result as PhoneBackupExportResult);
    } else if (exportTask.status === 'cancelled' || exportTask.status === 'failed') {
      setError(
        exportTask.error ??
          (exportTask.status === 'cancelled' ? 'Export cancelled' : 'Export failed'),
      );
      setStep('configure');
    }
  }, [exportTask]);

  const { loading: browsing, error: browseError, run: browse } = useAsyncAction(
    useCallback(async () => {
      const picked = await api.pickExportFolder();
      if (picked) setParentDir(picked);
    }, []),
  );

  const startExport = () => {
    setError(null);
    const sourceLocationIds = [...scopeIds];
    if (sourceLocationIds.length === 0) {
      setError('Select at least one unlocked phone backup.');
      return;
    }
    if (!parentDir.trim()) {
      setError('Choose a destination folder.');
      return;
    }
    if (isMerge && !folderName.trim()) {
      setError('Enter a folder name.');
      return;
    }

    const taskId = startPhoneBackupExport(
      {
        sourceLocationIds,
        parentDir: parentDir.trim(),
        folderName: isMerge ? folderName.trim() : undefined,
        registerAsLocation: isMerge,
      },
      () => {
        requestCatalogSync('phone-backup-export-complete', 'phone-backup-export');
      },
    );
    setExportTaskId(taskId);
    setStep('running');
  };

  const selectedBackups = unlockedBackups.filter((loc) => scopeIds.has(loc.id));

  return (
    <div className="wizard-panel">
      <WizardSteps stepCount={STEP_ORDER.length} activeIndex={STEP_ORDER.indexOf(step)} />

      {step === 'configure' && (
        <>
          <h2>Export phone backup(s)</h2>
          <p className="subtitle">
            Export one backup to a folder, or merge multiple backups with deduplication into a
            managed library location.
          </p>

          {unlockedBackups.length === 0 ? (
            <p className="wizard-warning" role="alert">
              Add and unlock at least one phone backup to export.
            </p>
          ) : (
            <>
              <h3>Source backups</h3>
              <WizardLocationScopePicker
                locations={unlockedBackups}
                scopeIds={scopeIds}
                onToggle={toggleScope}
                showBackupWarning={false}
                emptyMessage="No unlocked phone backups available."
              />

              <h3>Destination</h3>
              <div className="field-row">
                <input
                  type="text"
                  value={parentDir}
                  onChange={(e) => setParentDir(e.target.value)}
                  placeholder="Parent folder path"
                  aria-label="Parent folder"
                />
                <button type="button" disabled={browsing} onClick={() => void browse()}>
                  Browse…
                </button>
              </div>

              {isMerge && (
                <div className="field-row">
                  <label htmlFor="export-folder-name">Folder name</label>
                  <input
                    id="export-folder-name"
                    type="text"
                    value={folderName}
                    onChange={(e) => setFolderName(e.target.value)}
                  />
                </div>
              )}

              {selectedCount > 0 && (
                <p className="subtitle" role="status">
                  {isMerge
                    ? `Merging ${selectedCount} backups with deduplication: ${selectedBackups.map((loc) => locationDisplayName(loc)).join(', ')}`
                    : `Exporting 1 backup: ${locationDisplayName(selectedBackups[0]!)}`}
                  {!isMerge && ' (folder name is auto-generated from device name)'}
                </p>
              )}

              {(error || browseError) && (
                <p className="wizard-error" role="alert">
                  {error ?? browseError}
                </p>
              )}

              <div className="wizard-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={
                    selectedCount === 0 ||
                    !parentDir.trim() ||
                    (isMerge && !folderName.trim())
                  }
                  onClick={startExport}
                >
                  {isMerge ? 'Merge backups' : 'Export backup'}
                </button>
              </div>
            </>
          )}
        </>
      )}

      {step === 'running' && exportTask && (
        <>
          <h2>{isMerge ? 'Merging backups…' : 'Exporting backup…'}</h2>
          <ProgressTrack progress={exportTask.progress} />
          <div className="wizard-actions">
            <button type="button" onClick={() => exportTaskId && cancelTask(exportTaskId)}>
              Cancel
            </button>
          </div>
        </>
      )}

      {step === 'done' && result && (
        <>
          <h2>{result.mode === 'merge' ? 'Merge complete' : 'Export complete'}</h2>
          <p className="subtitle">
            {result.mode === 'merge' ? 'Created merged library at' : 'Saved export to'}{' '}
            <span className="path">{result.rootDir}</span>
          </p>
          <p className="subtitle">Open index.html in that folder to browse offline.</p>
          <ul className="wizard-summary">
            <li>
              Media copied: {result.media.saved}
              {result.media.skippedDupes > 0
                ? ` (${result.media.skippedDupes} duplicate${result.media.skippedDupes === 1 ? '' : 's'} skipped)`
                : ''}
            </li>
            {result.media.failed > 0 && <li>Failed: {result.media.failed}</li>}
            {result.errors.length > 0 && (
              <li>
                {result.errors.length} warning{result.errors.length === 1 ? '' : 's'} during export
              </li>
            )}
          </ul>
          {result.errors.length > 0 && (
            <details className="wizard-details">
              <summary>Warnings</summary>
              <ul>
                {result.errors.map((entry, index) => (
                  <li key={`${entry.category}-${index}`}>
                    [{entry.category}] {entry.detail}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="wizard-actions">
            {onOpenLocation && result.locationId && (
              <button
                type="button"
                className="primary"
                onClick={() => onOpenLocation(result.locationId!)}
              >
                Open location
              </button>
            )}
            <button type="button" onClick={() => setStep('configure')}>
              {result.mode === 'merge' ? 'Merge more' : 'Export more'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
