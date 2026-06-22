import { useEffect, useRef } from 'react';
import { useBackgroundTaskState } from '../context/BackgroundTasks';
import { useOrchestrationPublish } from './OrchestrationProvider';

/** Keeps orchestration source-scan state in sync without pulling AppContent into progress updates. */
export function SourceScanOrchestrationBridge() {
  const { runningTasks } = useBackgroundTaskState();
  const { publish, setSourceScanRunning } = useOrchestrationPublish();
  const sourceScanRunning = runningTasks.some((t) => t.kind === 'source-scan');
  const prevSourceScanRunningRef = useRef(sourceScanRunning);

  useEffect(() => {
    setSourceScanRunning(sourceScanRunning);
    if (prevSourceScanRunningRef.current && !sourceScanRunning) {
      publish('ui.sourceScanCompleted', {}, 'client.sourceScanCompleted');
    }
    prevSourceScanRunningRef.current = sourceScanRunning;
  }, [sourceScanRunning, setSourceScanRunning, publish]);

  return null;
}
