import { useEffect } from 'react';
import { useBackgroundTaskActions } from '../context/BackgroundTasks';
import { orchestrationFindTaskRef } from './findTaskRef';

/** Wires BackgroundTasks findTask into orchestration context (provider sits above this). */
export function OrchestrationFindTaskBridge() {
  const { findTask } = useBackgroundTaskActions();
  useEffect(() => {
    orchestrationFindTaskRef.current = findTask;
    return () => {
      orchestrationFindTaskRef.current = () => undefined;
    };
  }, [findTask]);
  return null;
}
