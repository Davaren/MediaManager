import {
  ensureBypassKeys,
  isPublisherSkipped,
  isSubscriberSkipped,
  orchestrationBypassSnapshot,
  publisherBypassKey,
  setAllOrchestrationBypass,
  setPublisherSkipped,
  setSubscriberSkipped,
  subscriberBypassKey,
  subscribeBypassChange,
} from './bypass';
import type { OrchestrationContext } from './context';
import type { OrchestrationEvent, OrchestrationTopic, TopicPayload } from './topics';
import { sessionKeyFromEvent as getSessionKey } from './topics';

export interface OrchestrationPublisher {
  id: string;
  label: string;
  description: string;
  topic: OrchestrationTopic;
  source: 'ipc' | 'client' | 'internal';
}

export interface OrchestrationSubscriber {
  id: string;
  label: string;
  description: string;
  topics: OrchestrationTopic[];
  debounceMs?: number | ((event: OrchestrationEvent) => number);
  debugOrder?: number;
  enabled?: (ctx: OrchestrationContext) => boolean;
  handle: (ctx: OrchestrationContext, event: OrchestrationEvent) => void | Promise<void>;
}

export interface OrchestrationEventGroup {
  topic: OrchestrationTopic;
  label: string;
  description: string;
  ipcChannel?: string;
  publishers: OrchestrationPublisher[];
  subscribers: OrchestrationSubscriber[];
  debugOrder: number;
}

type Unsubscribe = () => void;

interface PendingDebounce {
  timer: ReturnType<typeof setTimeout>;
  event: OrchestrationEvent;
}

export class OrchestrationBus {
  private publishers = new Map<string, OrchestrationPublisher>();
  private subscribers: OrchestrationSubscriber[] = [];
  private debounceTimers = new Map<string, PendingDebounce>();
  private coalescePending = new Map<string, OrchestrationEvent>();
  private coalesceFrame: ReturnType<typeof requestAnimationFrame> | null = null;
  private ctx: OrchestrationContext | null = null;
  private topicListeners = new Map<OrchestrationTopic, Set<(event: OrchestrationEvent) => void>>();

  onTopic<T extends OrchestrationTopic>(
    topic: T,
    listener: (payload: TopicPayload<T>, event: OrchestrationEvent<T>) => void,
  ): Unsubscribe {
    let set = this.topicListeners.get(topic);
    if (!set) {
      set = new Set();
      this.topicListeners.set(topic, set);
    }
    const wrapper = (event: OrchestrationEvent) => {
      if (event.topic === topic) {
        listener(event.payload as TopicPayload<T>, event as OrchestrationEvent<T>);
      }
    };
    set.add(wrapper);
    return () => set!.delete(wrapper);
  }

  private notifyTopicListeners(event: OrchestrationEvent): void {
    const set = this.topicListeners.get(event.topic);
    if (!set) return;
    for (const listener of set) {
      listener(event);
    }
  }

  setContext(ctx: OrchestrationContext): void {
    this.ctx = ctx;
  }

  registerPublisher(publisher: OrchestrationPublisher): Unsubscribe {
    this.publishers.set(publisher.id, publisher);
    ensureBypassKeys([publisher.id], 'pub');
    return () => this.publishers.delete(publisher.id);
  }

  registerSubscriber(subscriber: OrchestrationSubscriber): Unsubscribe {
    this.subscribers.push(subscriber);
    ensureBypassKeys([subscriber.id], 'sub');
    return () => {
      this.subscribers = this.subscribers.filter((s) => s.id !== subscriber.id);
    };
  }

  setCatalogSuppressed(suppressed: boolean): void {
    this.catalogSuppressed = suppressed;
  }

  isCatalogSuppressed(): boolean {
    return this.catalogSuppressed;
  }

  publish<T extends OrchestrationTopic>(
    topic: T,
    payload: TopicPayload<T>,
    meta?: { publisherId?: string },
  ): void {
    const publisherId = meta?.publisherId;
    if (publisherId && isPublisherSkipped(publisherId)) return;

    const event: OrchestrationEvent<T> = {
      topic,
      payload,
      publisherId,
      sessionKey: (payload as { sessionKey?: string }).sessionKey,
    };

    if (topic.startsWith('catalog.') && this.catalogSuppressed && topic !== 'catalog.requestSync') {
      return;
    }

    if (this.shouldCoalesce(topic)) {
      const key = `${topic}:${getSessionKey(event) ?? 'default'}`;
      this.coalescePending.set(key, event);
      this.scheduleCoalesceFlush();
      return;
    }

    this.dispatchEvent(event);
  }

  private shouldCoalesce(topic: OrchestrationTopic): boolean {
    return topic === 'ui.gridViewportChanged' || topic === 'ui.gridItemsLoaded';
  }

  private scheduleCoalesceFlush(): void {
    if (this.coalesceFrame !== null) return;
    this.coalesceFrame = requestAnimationFrame(() => {
      this.coalesceFrame = null;
      const pending = [...this.coalescePending.values()];
      this.coalescePending.clear();
      for (const event of pending) {
        this.dispatchEvent(event);
      }
    });
  }

  private dispatchEvent(event: OrchestrationEvent): void {
    const ctx = this.ctx;
    if (!ctx) return;

    this.notifyTopicListeners(event);

    for (const subscriber of this.subscribers) {
      if (!subscriber.topics.includes(event.topic)) continue;
      if (subscriber.enabled && !subscriber.enabled(ctx)) continue;
      if (isSubscriberSkipped(subscriber.id)) continue;

      const debounceMs =
        typeof subscriber.debounceMs === 'function'
          ? subscriber.debounceMs(event)
          : subscriber.debounceMs ?? 0;

      if (debounceMs <= 0) {
        void subscriber.handle(ctx, event);
        continue;
      }

      const debounceKey = `${subscriber.id}:${event.topic}:${getSessionKey(event) ?? 'default'}`;
      const existing = this.debounceTimers.get(debounceKey);
      if (existing) clearTimeout(existing.timer);

      const timer = setTimeout(() => {
        this.debounceTimers.delete(debounceKey);
        void subscriber.handle(ctx, event);
      }, debounceMs);
      this.debounceTimers.set(debounceKey, { timer, event });
    }
  }

  getPublishers(): OrchestrationPublisher[] {
    return [...this.publishers.values()];
  }

  getSubscribers(): OrchestrationSubscriber[] {
    return [...this.subscribers];
  }

  getEventGroups(): OrchestrationEventGroup[] {
    return buildEventGroups(this.getPublishers(), this.getSubscribers());
  }

  snapshot(): Record<string, boolean> {
    return orchestrationBypassSnapshot();
  }

  setPublisherBypass(id: string, skipped: boolean): void {
    setPublisherSkipped(id, skipped);
  }

  setSubscriberBypass(id: string, skipped: boolean): void {
    setSubscriberSkipped(id, skipped);
  }

  setEventSkipped(topic: OrchestrationTopic, skipped: boolean): void {
    const keys: string[] = [];
    for (const pub of this.publishers.values()) {
      if (pub.topic === topic) keys.push(publisherBypassKey(pub.id));
    }
    for (const sub of this.subscribers) {
      if (sub.topics.includes(topic)) keys.push(subscriberBypassKey(sub.id));
    }
    setAllOrchestrationBypass(skipped, keys);
  }

  subscribeBypass(listener: () => void): Unsubscribe {
    return subscribeBypassChange(listener);
  }

  destroy(): void {
    for (const pending of this.debounceTimers.values()) {
      clearTimeout(pending.timer);
    }
    this.debounceTimers.clear();
    this.coalescePending.clear();
    if (this.coalesceFrame !== null) {
      cancelAnimationFrame(this.coalesceFrame);
      this.coalesceFrame = null;
    }
  }
}

export function buildEventGroups(
  publishers: OrchestrationPublisher[],
  subscribers: OrchestrationSubscriber[],
): OrchestrationEventGroup[] {
  const topicMap = new Map<OrchestrationTopic, OrchestrationEventGroup>();

  const ensureGroup = (topic: OrchestrationTopic): OrchestrationEventGroup => {
    let group = topicMap.get(topic);
    if (!group) {
      group = {
        topic,
        label: topic,
        description: topicDescriptions[topic] ?? '',
        ipcChannel: ipcChannelByTopic[topic],
        publishers: [],
        subscribers: [],
        debugOrder: debugOrderByTopic[topic] ?? 100,
      };
      topicMap.set(topic, group);
    }
    return group;
  };

  for (const pub of publishers) {
    ensureGroup(pub.topic).publishers.push(pub);
  }
  for (const sub of subscribers) {
    for (const topic of sub.topics) {
      ensureGroup(topic).subscribers.push(sub);
    }
  }

  return [...topicMap.values()].sort((a, b) => a.debugOrder - b.debugOrder);
}

const ipcChannelByTopic: Partial<Record<OrchestrationTopic, string>> = {
  'catalog.photosChanged': 'photos:changed',
  'catalog.settingsChanged': 'settings:changed',
  'catalog.aiProgress': 'ai:progress',
  'catalog.reviewQueueReady': 'ai:reviewQueueReady',
  'catalog.reviewDelta': 'ai:reviewDelta',
  'catalog.clusterProgress': 'ai:clusterProgress',
  'task.scanProgress': 'scan:progress',
  'task.dupeProgress': 'dupes:progress',
  'task.organizeProgress': 'organize:progress',
  'task.aiProgress': 'ai:progress',
  'task.repairProgress': 'repair:progress',
  'task.straightenProgress': 'straighten:progress',
  'task.metadataEmbedProgress': 'metadata-embed:progress',
  'task.phoneBackupExportProgress': 'phone-backup-export:progress',
  'task.reviewAutoAssignProgress': 'ai:autoAssignProgress',
};

const topicDescriptions: Partial<Record<OrchestrationTopic, string>> = {
  'catalog.photosChanged': 'Library catalog mutation from server',
  'catalog.settingsChanged': 'Settings changed on server',
  'catalog.aiProgress': 'AI analysis progress (catalog sync path)',
  'catalog.requestSync': 'Client-requested catalog sync',
  'catalog.peopleMutated': 'People or face assignment changed',
  'ui.selectionChanged': 'Grid or list selection changed',
  'ui.previewFocusChanged': 'Preview pane focus changed',
  'ui.gridViewportChanged': 'Grid scroll viewport changed',
  'ui.photoMetadataSaved': 'Photo metadata saved in editor',
  'ui.previewDetailsRequested': 'Preview details panel tab/expand',
  'ui.editorSaved': 'Photo editor save completed',
  'ui.editorClosed': 'Photo editor session closed',
  'task.completed': 'Background task finished',
};

const debugOrderByTopic: Partial<Record<OrchestrationTopic, number>> = {
  'catalog.photosChanged': 1,
  'catalog.settingsChanged': 2,
  'catalog.aiProgress': 3,
  'catalog.reviewQueueReady': 4,
  'catalog.reviewDelta': 5,
  'catalog.clusterProgress': 6,
  'catalog.requestSync': 7,
  'catalog.peopleMutated': 8,
  'ui.selectionChanged': 20,
  'ui.previewFocusChanged': 21,
  'ui.gridViewportChanged': 22,
  'ui.gridItemsLoaded': 23,
  'ui.lightboxFocusChanged': 24,
  'ui.sourceScanCompleted': 25,
  'ui.photoMetadataSaved': 26,
  'ui.previewDetailsRequested': 27,
  'ui.editorSaved': 28,
  'ui.editorClosed': 29,
  'task.scanProgress': 40,
  'task.completed': 50,
};

export function createOrchestrationBus(): OrchestrationBus {
  return new OrchestrationBus();
}

// Re-export for tests
export { getSessionKey as sessionKeyFromEvent };
