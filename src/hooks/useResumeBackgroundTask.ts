import { useEffect, useRef } from 'react';
import { useBackgroundTaskActions } from '../context/BackgroundTasks';
import type { BackgroundTaskKind } from '../shared/types';

export function useResumeBackgroundTask(
  kind: BackgroundTaskKind,
  resumeTaskId: string | null | undefined,
  onResumeConsumed: (() => void) | undefined,
  onCompleted: (taskId: string) => void,
  onRunning: (taskId: string) => void,
) {
  const { findTask, getTask } = useBackgroundTaskActions();
  const autoResumeAttemptedRef = useRef(false);
  const lastHandledResumeIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (resumeTaskId) {
      if (lastHandledResumeIdRef.current === resumeTaskId) return;

      const task = getTask(resumeTaskId);
      if (!task) return;

      lastHandledResumeIdRef.current = resumeTaskId;
      if (task.status === 'completed') {
        onCompleted(resumeTaskId);
        onResumeConsumed?.();
      } else if (task.status === 'running') {
        onRunning(resumeTaskId);
        onResumeConsumed?.();
      }
      return;
    }

    lastHandledResumeIdRef.current = null;

    if (autoResumeAttemptedRef.current) return;
    const running = findTask(kind, 'running');
    if (!running) return;

    autoResumeAttemptedRef.current = true;
    onRunning(running.id);
  }, [resumeTaskId, kind, findTask, getTask, onCompleted, onRunning, onResumeConsumed]);
}
