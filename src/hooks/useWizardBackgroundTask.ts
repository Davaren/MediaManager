import { useEffect, useState } from 'react';
import {
  useBackgroundTaskActions,
  useBackgroundTaskState,
} from '../context/BackgroundTasks';
import { useResumeBackgroundTask } from './useResumeBackgroundTask';
import type { BackgroundTaskKind, BackgroundTaskProgress } from '../shared/types';

export type WizardStep = 'configure' | 'scanning' | 'done';

export const WIZARD_STEP_ORDER: WizardStep[] = ['configure', 'scanning', 'done'];

export interface UseWizardBackgroundTaskOptions<TResult> {
  kind: BackgroundTaskKind;
  resumeTaskId?: string | null;
  onResumeConsumed?: () => void;
  onCompleted?: (result: TResult) => void;
  startTask: () => string;
  failMessage?: string;
  cancelledMessage?: string;
  /** When false, failed/cancelled tasks return to configure without surfacing an error. */
  showFailureError?: boolean;
}

export function useWizardBackgroundTask<TResult>({
  kind,
  resumeTaskId,
  onResumeConsumed,
  onCompleted,
  startTask,
  failMessage = 'Task failed',
  cancelledMessage = 'Task cancelled',
  showFailureError = true,
}: UseWizardBackgroundTaskOptions<TResult>) {
  const { tasks } = useBackgroundTaskState();
  const { getTask, findTask, cancelTask } = useBackgroundTaskActions();
  const [step, setStep] = useState<WizardStep>('configure');
  const [taskId, setTaskId] = useState<string | null>(null);
  const [result, setResult] = useState<TResult | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);

  const task = taskId
    ? tasks.find((t) => t.id === taskId) ?? getTask(taskId)
    : undefined;
  const progress: BackgroundTaskProgress | null =
    task?.status === 'running' ? (task.progress ?? null) : null;

  const finish = (value: TResult) => {
    setResult(value);
    setTaskError(null);
    setStep('done');
    onCompleted?.(value);
  };

  useResumeBackgroundTask(
    kind,
    resumeTaskId,
    onResumeConsumed,
    (id) => {
      setTaskId(id);
      const resumed = getTask(id);
      if (resumed?.result) finish(resumed.result as TResult);
    },
    (id) => {
      setTaskId(id);
      setStep('scanning');
    },
  );

  useEffect(() => {
    if (!task) return;

    if (task.status === 'completed' && task.result) {
      finish(task.result as TResult);
    } else if (task.status === 'failed') {
      if (showFailureError) {
        setTaskError(task.error ?? failMessage);
      }
      setTaskId(null);
      setStep('configure');
    } else if (task.status === 'cancelled') {
      if (showFailureError) {
        setTaskError(cancelledMessage);
      }
      setTaskId(null);
      setStep('configure');
    }
  }, [task?.status, task?.result, task?.error, failMessage, cancelledMessage, showFailureError]);

  const start = () => {
    setTaskError(null);
    const id = startTask();
    setTaskId(id);
    setStep('scanning');
  };

  const cancel = () => {
    if (taskId) cancelTask(taskId);
    setTaskId(null);
    if (showFailureError) {
      setTaskError(cancelledMessage);
    }
    setStep('configure');
  };

  const restart = () => {
    setResult(null);
    setTaskError(null);
    setShowDetails(false);
    setStep('configure');
  };

  return {
    step,
    stepIndex: WIZARD_STEP_ORDER.indexOf(step),
    task,
    result,
    taskError,
    showDetails,
    setShowDetails,
    progress,
    start,
    cancel,
    restart,
    isRunning: !!findTask(kind, 'running'),
  };
}
