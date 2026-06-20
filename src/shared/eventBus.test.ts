import { describe, expect, it, vi } from 'vitest';
import { createPayloadEventBus } from './eventBus';

describe('createPayloadEventBus', () => {
  it('delivers payloads to subscribers', () => {
    const bus = createPayloadEventBus();
    const handler = vi.fn();
    bus.subscribe('dupes:progress', handler);
    const payload = { phase: 'hashing' as const, done: 5, total: 100 };
    bus.emit('dupes:progress', payload);
    expect(handler).toHaveBeenCalledWith(payload);
  });

  it('unsubscribes cleanly', () => {
    const bus = createPayloadEventBus();
    const handler = vi.fn();
    const unsub = bus.subscribe('ai:progress', handler);
    unsub();
    bus.emit('ai:progress', { phase: 'done', done: 1, total: 1 });
    expect(handler).not.toHaveBeenCalled();
  });
});
