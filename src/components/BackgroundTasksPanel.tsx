import { useEffect } from 'react';
import { useBackgroundTaskActions, useBackgroundTaskState } from '../context/BackgroundTasks';
import { deleteDoneMessage } from '../deleteCopy';
import { formatTaskProgressLabel } from '../shared/progressLabel';
import ProgressTrack from './ui/ProgressTrack';
import type { BackgroundTask, BackgroundTaskKind, ImageRepairResult, ImageStraightenResult, SourceScanResult } from '../shared/types';

interface Props {
  onViewTask?: (task: BackgroundTask) => void;
  /** `fill` expands to the parent height (Tasks screen, drawer). `docked` caps height for a bottom bar. */
  layout?: 'fill' | 'docked';
}

function statusLabel(task: BackgroundTask): string {
  if (task.status === 'running') {
    return formatTaskProgressLabel(task.progress);
  }
  if (task.status === 'completed') {
    if (task.kind === 'source-scan') {
      const r = task.result as SourceScanResult | null;
      const count = r?.processed ?? 0;
      return count === 0 ? 'No media found' : `Indexed ${count} file${count === 1 ? '' : 's'}`;
    }
    if (task.kind === 'dupe-scan') {
      const groups = (task.result as { length?: number } | null)?.length ?? 0;
      return groups === 0 ? 'No duplicates found' : `Found ${groups} duplicate group${groups === 1 ? '' : 's'}`;
    }
    if (task.kind === 'organize-apply') {
      const moved = (task.result as { moved?: number } | null)?.moved ?? 0;
      return `Moved ${moved} file${moved === 1 ? '' : 's'}`;
    }
    if (task.kind === 'dupe-trash') {
      const trashed = (task.result as { trashed?: string[] } | null)?.trashed?.length ?? 0;
      return deleteDoneMessage(trashed);
    }
    if (task.kind === 'ai-analysis') {
      const r = task.result as { analyzed?: number } | null;
      const n = r?.analyzed ?? 0;
      return n === 0 ? 'No photos analyzed' : `Analyzed ${n} photo${n === 1 ? '' : 's'}`;
    }
    if (task.kind === 'image-repair') {
      const r = task.result as ImageRepairResult | null;
      if (!r) return 'Complete';
      if (r.repaired === 0 && r.corrupt === 0) return 'No corrupted photos found';
      if (r.repaired === 0) return `${r.corrupt} corrupt, none recovered`;
      return `Repaired ${r.repaired} photo${r.repaired === 1 ? '' : 's'}`;
    }
    if (task.kind === 'image-straighten') {
      const r = task.result as ImageStraightenResult | null;
      if (!r) return 'Complete';
      if (r.straightened === 0) return 'No photos needed rotation';
      return `Straightened ${r.straightened} photo${r.straightened === 1 ? '' : 's'}`;
    }
    if (task.kind === 'metadata-embed') {
      const r = task.result as import('../shared/types').MetadataEmbedResult | null;
      if (!r) return 'Complete';
      if (r.embedded === 0) return 'No metadata embedded';
      const parts = [`Embedded metadata in ${r.embedded} file${r.embedded === 1 ? '' : 's'}`];
      if (r.skipped > 0) parts.push(`${r.skipped} skipped`);
      if (r.failed > 0) parts.push(`${r.failed} failed`);
      return parts.join(', ');
    }
    if (task.kind === 'phone-backup-export') {
      const r = task.result as import('../shared/types').PhoneBackupExportResult | null;
      if (!r) return 'Complete';
      const parts = [`Copied ${r.media.saved} file${r.media.saved === 1 ? '' : 's'}`];
      if (r.media.skippedDupes > 0) {
        parts.push(`${r.media.skippedDupes} duplicate${r.media.skippedDupes === 1 ? '' : 's'} skipped`);
      }
      if (r.media.failed > 0) parts.push(`${r.media.failed} failed`);
      return parts.join(', ');
    }
    return 'Complete';
  }
  if (task.status === 'cancelled') {
    if (task.kind === 'source-scan') {
      const r = task.result as SourceScanResult | null;
      const count = r?.processed ?? task.progress?.done ?? 0;
      return count === 0 ? 'Cancelled' : `Cancelled — ${count} file${count === 1 ? '' : 's'} indexed`;
    }
    return 'Cancelled';
  }
  return task.error ?? 'Failed';
}

function canCancel(kind: BackgroundTaskKind): boolean {
  return (
    kind === 'dupe-scan' ||
    kind === 'ai-analysis' ||
    kind === 'image-repair' ||
    kind === 'image-straighten' ||
    kind === 'metadata-embed' ||
    kind === 'phone-backup-export' ||
    kind === 'source-scan'
  );
}

function canView(task: BackgroundTask): boolean {
  return (
    task.status === 'completed' &&
    (task.kind === 'dupe-scan' ||
      task.kind === 'organize-apply' ||
      task.kind === 'ai-analysis' ||
      task.kind === 'image-repair' ||
      task.kind === 'image-straighten' ||
      task.kind === 'phone-backup-export')
  );
}

export default function BackgroundTasksPanel({ onViewTask, layout = 'fill' }: Props) {
  const { visibleTasks } = useBackgroundTaskState();
  const { cancelTask, dismissTask } = useBackgroundTaskActions();

  useEffect(() => {
    document.documentElement.dataset.bgTasksVisible =
      visibleTasks.length > 0 ? 'true' : 'false';
    return () => {
      delete document.documentElement.dataset.bgTasksVisible;
    };
  }, [visibleTasks.length]);

  if (visibleTasks.length === 0) return null;

  return (
    <div
      className={`bg-tasks-panel bg-tasks-panel--${layout}`}
      aria-live="polite"
    >
      <div className="bg-tasks-header">
        <span>Background tasks</span>
      </div>
      <div className="bg-tasks-list">
        {visibleTasks.map((task) => {
          return (
            <div key={task.id} className={`bg-task bg-task--${task.status}`}>
              <div className="bg-task-header">
                <span className="bg-task-title">{task.title}</span>
                <div className="bg-task-actions">
                  {task.status === 'running' && canCancel(task.kind) && (
                    <button className="icon-button" title="Cancel" onClick={() => cancelTask(task.id)}>
                      ✕
                    </button>
                  )}
                  {(task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') && (
                    <button className="icon-button" title="Dismiss" onClick={() => dismissTask(task.id)}>
                      ✕
                    </button>
                  )}
                </div>
              </div>

              {task.status === 'running' && (
                <ProgressTrack
                  progress={task.progress}
                  className="bg-task-progress"
                  ariaLabel={task.title}
                />
              )}

              <div className="bg-task-footer">
                <div className="bg-task-status-block">
                  <span className="bg-task-status">{statusLabel(task)}</span>
                  {task.status === 'running' && task.progress?.detail && (
                    <span className="bg-task-detail" title={task.progress.detail}>
                      {task.progress.detail}
                    </span>
                  )}
                </div>
                {canView(task) && onViewTask && (
                  <button className="button-secondary bg-task-view" onClick={() => onViewTask(task)}>
                    View results
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
