import { useBackgroundTaskActions, useBackgroundTaskState } from '../context/BackgroundTasks';
import { useAppSessionActions, useAppSessionState } from '../context/AppSessionContext';
import { getTaskViewNavAction } from '../navigation/taskViewNavigation';
import { formatTaskProgressLabel } from '../shared/progressLabel';
import ProgressTrack from './ui/ProgressTrack';

export default function RunningTasksBar() {
  const { runningTasks } = useBackgroundTaskState();
  const { handleViewTask } = useAppSessionActions();
  const { locations } = useAppSessionState();

  if (runningTasks.length === 0) return null;

  const primary = runningTasks[0];
  const status = formatTaskProgressLabel(primary.progress);
  const moreCount = runningTasks.length - 1;
  const canView = getTaskViewNavAction(primary, locations) !== null;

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
        <ProgressTrack
          progress={primary.progress}
          className="running-tasks-bar-progress"
          ariaLabel={primary.title}
        />
        {canView ? (
          <button
            type="button"
            className="button-secondary running-tasks-bar-view"
            onClick={() => handleViewTask(primary)}
          >
            View
          </button>
        ) : null}
      </div>
    </div>
  );
}
