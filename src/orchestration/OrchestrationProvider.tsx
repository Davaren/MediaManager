import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createOrchestrationBus, type OrchestrationBus } from './bus';
import { startIpcEventBridge } from './bridge/ipcBridge';
import { createOrchestrationContext, patchOrchestrationHandlers, type OrchestrationContext, type OrchestrationHandlers } from './context';
import { orchestrationFindTaskRef } from './findTaskRef';
import { orchestrationBusRef, notifyOrchestrationBusReady } from './busRef';
import { setGlobalOrchestrationPublish } from './globalPublish';
import { registerOrchestrationOnContext } from './registry';
import type { OrchestrationTopic, TopicPayload } from './topics';

interface OrchestrationPublishContextValue {
  publish: <T extends OrchestrationTopic>(topic: T, payload: TopicPayload<T>, publisherId?: string) => void;
  registerHandlers: (patch: Partial<OrchestrationHandlers>) => () => void;
  registerGridController: OrchestrationContext['registerGridController'];
  setSourceScanRunning: (running: boolean) => void;
  setCatalogSuppressed: (suppressed: boolean) => void;
}

const OrchestrationPublishContext = createContext<OrchestrationPublishContextValue | null>(null);
const OrchestrationBusContext = createContext<OrchestrationBus | null>(null);

export function OrchestrationProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [bus] = useState(() => createOrchestrationBus());
  const [ctx] = useState(() =>
    createOrchestrationContext(queryClient, (...args) => orchestrationFindTaskRef.current(...args)),
  );

  useEffect(() => {
    orchestrationBusRef.current = bus;
    notifyOrchestrationBusReady();
    const unsubRegistry = registerOrchestrationOnContext(bus, ctx);
    const unsubIpc = startIpcEventBridge(bus);
    return () => {
      unsubIpc();
      unsubRegistry();
      orchestrationBusRef.current = null;
      bus.destroy();
    };
  }, [bus, ctx]);

  const publish = useCallback<OrchestrationPublishContextValue['publish']>(
    (topic, payload, publisherId) => {
      bus.publish(topic, payload, publisherId ? { publisherId } : undefined);
    },
    [bus],
  );

  const registerHandlers = useCallback(
    (patch: Partial<OrchestrationHandlers>) => patchOrchestrationHandlers(ctx, patch),
    [ctx],
  );

  const registerGridController = useCallback(
    (sessionKey: string, controller: Parameters<OrchestrationContext['registerGridController']>[1]) =>
      ctx.registerGridController(sessionKey, controller),
    [ctx],
  );

  const setSourceScanRunning = useCallback(
    (running: boolean) => {
      ctx.setSourceScanRunning(running);
      bus.setCatalogSuppressed(running);
    },
    [bus, ctx],
  );

  const setCatalogSuppressed = useCallback(
    (suppressed: boolean) => bus.setCatalogSuppressed(suppressed),
    [bus],
  );

  useEffect(() => {
    setGlobalOrchestrationPublish(publish);
    return () => setGlobalOrchestrationPublish(null);
  }, [publish]);

  const publishValue = useMemo(
    (): OrchestrationPublishContextValue => ({
      publish,
      registerHandlers,
      registerGridController,
      setSourceScanRunning,
      setCatalogSuppressed,
    }),
    [publish, registerHandlers, registerGridController, setSourceScanRunning, setCatalogSuppressed],
  );

  return (
    <OrchestrationBusContext.Provider value={bus}>
      <OrchestrationPublishContext.Provider value={publishValue}>{children}</OrchestrationPublishContext.Provider>
    </OrchestrationBusContext.Provider>
  );
}

export function useOrchestrationPublish(): OrchestrationPublishContextValue {
  const ctx = useContext(OrchestrationPublishContext);
  if (!ctx) throw new Error('useOrchestrationPublish must be used within OrchestrationProvider');
  return ctx;
}

export function useOrchestrationBus(): OrchestrationBus {
  const bus = useContext(OrchestrationBusContext);
  if (!bus) throw new Error('useOrchestrationBus must be used within OrchestrationProvider');
  return bus;
}

export function useOrchestrationBypass() {
  const bus = useOrchestrationBus();
  const getSnapshot = useCallback(() => bus.snapshot(), [bus]);
  const subscribe = useCallback((listener: () => void) => bus.subscribeBypass(listener), [bus]);

  const snapshot = useSyncExternalStoreBypass(subscribe, getSnapshot);
  const eventGroups = useMemo(() => bus.getEventGroups(), [bus]);

  return {
    eventGroups,
    snapshot,
    isPublisherSkipped: (id: string) => snapshot[`pub:${id}`] === true,
    isSubscriberSkipped: (id: string) => snapshot[`sub:${id}`] === true,
    setPublisherSkipped: (id: string, skipped: boolean) => bus.setPublisherBypass(id, skipped),
    setSubscriberSkipped: (id: string, skipped: boolean) => bus.setSubscriberBypass(id, skipped),
    setEventSkipped: (topic: OrchestrationTopic, skipped: boolean) => bus.setEventSkipped(topic, skipped),
  };
}

function useSyncExternalStoreBypass(
  subscribe: (listener: () => void) => () => void,
  getSnapshot: () => Record<string, boolean>,
): Record<string, boolean> {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useOrchestrationSubscriberSkipped(id: string): boolean {
  const { isSubscriberSkipped } = useOrchestrationBypass();
  return isSubscriberSkipped(id);
}

export function useOrchestrationPublisherSkipped(id: string): boolean {
  const { isPublisherSkipped } = useOrchestrationBypass();
  return isPublisherSkipped(id);
}
