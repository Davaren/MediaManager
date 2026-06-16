import { useBackgroundTasks } from '../context/BackgroundTasks';
import { useAppSession } from '../context/AppSessionContext';
import {
  formatTaskProgressLabel,
  hasProgressCounts,
  progressPercent,
} from '../shared/progressLabel';

export default function RunningTasksBar() {
  const { runningTasks } = useBackgroundTasks();
  const { handleViewTask } = useAppSession();

  if (runningTasks.length === 0) return null;

  const primary = runningTasks[0];
  const pct = progressPercent(primary.progress);
  const indeterminate = !hasProgressCounts(primary.progress);
  const status = formatTaskProgressLabel(primary.progress);
  const moreCount = runningTasks.length - 1;

  return (
    <div className="running-tasks-bar" role="status" aria-live="polite">
      <div className="running-tasks-bar-inner">
        <span className="running-tasks-bar-spinner" aria-hidden>
          ⟳
        </span>
        <div className="running-tasks-bar-copy">
          <span className="running-tasks-bar-title">{primary.title}</span>
          <span className="running-tasks-bar-status">
            {status}
            {moreCount > 0 ? ` · +${moreCount} more` : ''}
          </span>
        </div>
        <div
          className={`progress-track running-tasks-bar-progress${indeterminate ? ' progress-track--indeterminate' : ''}`}
          role="progressbar"
          aria-valuenow={indeterminate ? undefined : pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={primary.title}
        >
          <div className="progress-fill" style={indeterminate ? undefined : { width: `${pct}%` }} />
        </div>
        <button
          type="button"
          className="button-secondary running-tasks-bar-view"
          onClick={() => handleViewTask(primary)}
        >
          View
        </button>
      </div>
    </div>
  );
}
