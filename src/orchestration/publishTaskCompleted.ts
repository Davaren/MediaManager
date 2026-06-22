import type { BackgroundTask, BackgroundTaskStatus } from '../shared/types';
import { orchestrationBusRef } from './busRef';

const TERMINAL_STATUSES = new Set<BackgroundTaskStatus>(['completed', 'failed', 'cancelled']);

/** Publish `task.completed` when a task leaves the running state. */
export function publishTaskCompletedIfTerminal(
  before: BackgroundTask | undefined,
  after: BackgroundTask,
): void {
  if (!before || before.status !== 'running') return;
  if (!TERMINAL_STATUSES.has(after.status)) return;

  const bus = orchestrationBusRef.current;
  if (!bus) return;

  bus.publish(
    'task.completed',
    {
      kind: after.kind,
      taskId: after.id,
      result: after.status === 'completed' ? after.result : undefined,
      error: after.status === 'failed' ? after.error ?? 'Task failed' : undefined,
    },
    { publisherId: 'internal.taskCompleted' },
  );
}
