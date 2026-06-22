import { useEffect } from 'react';
import { useBackgroundTaskState } from '../context/BackgroundTasks';
import { useOrchestrationPublish } from './OrchestrationProvider';

/** Keeps orchestration source-scan state in sync without pulling AppContent into progress updates. */
export function SourceScanOrchestrationBridge() {
  const { runningTasks } = useBackgroundTaskState();
  const { setSourceScanRunning } = useOrchestrationPublish();
  const sourceScanRunning = runningTasks.some((t) => t.kind === 'source-scan');

  useEffect(() => {
    setSourceScanRunning(sourceScanRunning);
  }, [sourceScanRunning, setSourceScanRunning]);

  return null;
}
