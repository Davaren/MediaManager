import { useEffect } from 'react';
import { useSourceScanRunning } from '../context/BackgroundTasks';
import { useOrchestrationPublish } from './OrchestrationProvider';

/** Keeps orchestration source-scan state in sync without pulling AppContent into progress updates. */
export function SourceScanOrchestrationBridge() {
  const sourceScanRunning = useSourceScanRunning();
  const { setSourceScanRunning } = useOrchestrationPublish();

  useEffect(() => {
    setSourceScanRunning(sourceScanRunning);
  }, [sourceScanRunning, setSourceScanRunning]);

  return null;
}
