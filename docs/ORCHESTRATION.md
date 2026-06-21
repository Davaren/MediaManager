# Event Orchestration

Client-side pub/sub layer in `src/orchestration/` unifying catalog IPC events, UI demand events, task progress, and debug bypasses.

## Topics

- **catalog.*** — server truth changed (IPC bridged via `ipcBridge.ts`)
- **ui.*** — client focus/demand (selection, preview, scroll)
- **task.*** — background task progress and completion (IPC bridged)

IPC listeners live only in `src/orchestration/bridge/ipcBridge.ts`. UI code registers handlers via `registerHandlers()` or publishes from event handlers.

## Debug bypass

Checked = skip. Publisher bypass blocks events from reaching the bus. Subscriber bypass skips handlers.

Registry in `registry.ts` drives the Settings debug panel (`OrchestrationDebugPanel`).

## React integration

- `OrchestrationProvider` inside `BackgroundTasksProvider` (needs `findTask`)
- Publish via `useOrchestrationPublish()` from event handlers, not effects
- Register handlers via `registerHandlers()` from hooks/AppContent
- Bypass UI uses `useSyncExternalStore` via `useOrchestrationBypass()`

## Phase 13 handlers (AI progress UI)

| Subscriber id | Topic | Handler registration |
|---------------|-------|----------------------|
| `aiAnalysisSpinner` | `catalog.aiProgress` | `usePhotoAnalysisProgress` |
| `aiDownloadProgress` | `task.aiProgress` | `AiSettingsPanel` (embedded chat download) |
| `reviewAutoAssignProgress` | `task.reviewAutoAssignProgress` | `ReviewPanel` |
| `scanUnlockPrompt` | `task.scanProgress` | `useLocationManagement` |

Catalog sync for AI data uses `aiDataSync` on `catalog.aiProgress` only (`photo-done` / `done` phases). UI-only progress uses `task.*` topics.

## Migration notes

Replaces `PhotoChangeCoordinator`, direct `api.on*` subscriptions outside `ipcBridge.ts`, and `refreshBypass.ts`.
