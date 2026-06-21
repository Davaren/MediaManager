# Event Orchestration

Client-side pub/sub layer in `src/orchestration/` unifying catalog IPC events, UI demand events, task progress, and debug bypasses.

## Topics

- **catalog.*** — server truth changed (IPC bridged)
- **ui.*** — client focus/demand (selection, preview, scroll)
- **task.*** — background task progress and completion

## Debug bypass

Checked = skip. Publisher bypass blocks events from reaching the bus. Subscriber bypass skips handlers.

Registry in `registry.ts` drives the Settings debug panel (`OrchestrationDebugPanel`).

## React integration

- `OrchestrationProvider` inside `BackgroundTasksProvider` (needs `findTask`)
- Publish via `useOrchestrationPublish()` from event handlers, not effects
- Register handlers via `registerHandlers()` from hooks/AppContent
- Bypass UI uses `useSyncExternalStore` via `useOrchestrationBypass()`

## Migration notes

Replaces `PhotoChangeCoordinator`, direct `api.on*` subscriptions outside `ipcBridge.ts`, and `refreshBypass.ts`.
