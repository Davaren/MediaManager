# Event Orchestration

Client-side pub/sub layer in `src/orchestration/` unifying catalog IPC events, UI demand events, task progress, and debug bypasses.

## Topics

- **catalog.*** — server truth changed (IPC bridged via `ipcBridge.ts`)
- **ui.*** — client focus/demand (selection, preview, scroll, editor session)
- **task.*** — background task progress and completion (IPC bridged)

IPC listeners live only in `src/orchestration/bridge/ipcBridge.ts`. On mobile, the platform `api.on*` shim feeds the same bridge (see `platform/mobile/index.ts`).

UI code registers handlers via `registerHandlers()` or publishes from event handlers.

## Debug bypass

Checked = skip. Publisher bypass blocks events from reaching the bus. Subscriber bypass skips handlers.

Registry in `registry.ts` drives the Settings debug panel (`OrchestrationDebugPanel`).

## React integration

- `OrchestrationProvider` inside `BackgroundTasksProvider` (needs `findTask`)
- Publish via `useOrchestrationPublish()` from event handlers, not effects
- Register handlers via `registerHandlers()` from hooks/AppContent
- Bypass UI uses `useSyncExternalStore` via `useOrchestrationBypass()`

## Tier C (intentional boundaries)

These areas stay **outside** the bus by design:

| Area | Rationale |
|------|-----------|
| API health polling | `AppBootstrap` connectivity banner — local polling, not catalog refresh |
| Navigation / filters | Route state and SearchHub filters — use React state unless cross-panel `ui.navigationIntent` is needed later |
| Layout prefs | `localStorage` reads/writes — synchronous, local (except `ui.previewDetailsRequested` for cross-component expand) |

### Tier C topics added

| Topic | Publisher | Subscriber |
|-------|-----------|------------|
| `ui.previewDetailsRequested` | `layoutPrefs.requestPreviewDetails`, client bridge | `previewDetailsUi` → `PreviewPane` |
| `ui.editorSaved` | `AppContent` on editor save | `editorSavedRefresh` → grid cache patch |
| `ui.editorClosed` | `AppContent` on editor close | (observability only; no default subscriber) |

Server-side `photos:changed` still fires after editor saves with geometry/metadata updates. `ui.editorSaved` gives immediate client cache/thumbnail refresh without waiting for IPC.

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
