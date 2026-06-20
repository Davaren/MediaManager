import { randomUUID } from 'node:crypto';
import type { AgentToolId } from '../../../../src/shared/agentTools';

const TTL_MS = 15 * 60 * 1000;
const MAX_ENTRIES = 20;

export interface StoredPendingAction {
  id: string;
  tool: AgentToolId;
  title: string;
  summary: string;
  payload: unknown;
  createdAt: number;
}

const store = new Map<string, StoredPendingAction>();

function pruneExpired(): void {
  const now = Date.now();
  for (const [id, entry] of store) {
    if (now - entry.createdAt > TTL_MS) store.delete(id);
  }
  if (store.size <= MAX_ENTRIES) return;
  const sorted = [...store.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt);
  while (store.size > MAX_ENTRIES && sorted.length > 0) {
    const oldest = sorted.shift();
    if (oldest) store.delete(oldest[0]);
  }
}

export function createPendingAction(
  tool: AgentToolId,
  title: string,
  summary: string,
  payload: unknown,
): StoredPendingAction {
  pruneExpired();
  const entry: StoredPendingAction = {
    id: randomUUID(),
    tool,
    title,
    summary,
    payload,
    createdAt: Date.now(),
  };
  store.set(entry.id, entry);
  return entry;
}

export function getPendingAction(actionId: string): StoredPendingAction | null {
  pruneExpired();
  const entry = store.get(actionId);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > TTL_MS) {
    store.delete(actionId);
    return null;
  }
  return entry;
}

export function consumePendingAction(actionId: string): StoredPendingAction | null {
  const entry = getPendingAction(actionId);
  if (!entry) return null;
  store.delete(actionId);
  return entry;
}

export function clearPendingActionsForTests(): void {
  store.clear();
}
