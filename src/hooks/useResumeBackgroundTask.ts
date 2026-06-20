import { useEffect, useState } from 'react';
import { useBackgroundTaskActions } from '../context/BackgroundTasks';
import type { BackgroundTaskKind } from '../shared/types';

type ResumeState = 'idle' | 'resuming' | 'done';

export function useResumeBackgroundTask(
  kind: BackgroundTaskKind,
  resumeTaskId: string | null | undefined,
  onResumeConsumed: (() => void) | undefined,
  onCompleted: (taskId: string) => void,
  onRunning: (taskId: string) => void,
) {
  const { findTask, getTask } = useBackgroundTaskActions();
  const [state, setState] = useState<ResumeState>('idle');

  useEffect(() => {
    if (state !== 'idle') return;

    const taskId = resumeTaskId ?? findTask(kind, 'running')?.id;
    if (!taskId) return;

    setState('resuming');
    const task = getTask(taskId);
    if (!task) {
      setState('idle');
      return;
    }
    if (task.status === 'completed') {
      onCompleted(taskId);
      onResumeConsumed?.();
      setState('done');
    } else if (task.status === 'running') {
      onRunning(taskId);
      onResumeConsumed?.();
      setState('done');
    } else {
      setState('idle');
    }
  }, [state, kind, resumeTaskId, findTask, getTask, onCompleted, onRunning, onResumeConsumed]);
}
