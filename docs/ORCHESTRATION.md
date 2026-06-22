# Event Orchestration

Client-side pub/sub layer in `src/orchestration/` unifying catalog IPC events, UI demand events, task progress, and debug bypasses.

## Naming conventions

### Topics (`topics.ts`)

Format: `{namespace}.{camelCaseEvent}`

| Namespace | Meaning | Examples |
|-----------|---------|----------|
| `catalog.*` | Server truth changed or client-requested catalog sync | `catalog.photosChanged`, `catalog.requestSync` |
| `ui.*` | Client focus or demand signals | `ui.selectionChanged`, `ui.editorSaved` |
| `task.*` | Background task progress or terminal state | `task.scanProgress`, `task.completed` |

- Event names use **past tense** for completed actions (`photosChanged`, `metadataSaved`, `editorSaved`) or **noun + Changed** for focus shifts (`selectionChanged`, `previewFocusChanged`).
- Payload types: `Ui*Payload`, `Catalog*Payload`, `Task*Payload` matching the topic domain.

### Publisher ids (`registry.ts` → `ORCHESTRATION_PUBLISHERS`)

Format: `{source}.{camelCase}` where `source` is `ipc`, `client`, or `internal`.

- **IPC:** `ipc.{shortName}` — usually the topic tail (`ipc.scanProgress` → `task.scanProgress`). When one IPC channel fans out to multiple topics, qualify by target: `ipc.aiProgress` (catalog) and `ipc.aiProgressTask` (task UI) both from `ai:progress`.
- **Client:** `client.{topicTail}` — mirrors the topic (`client.selectionChanged` → `ui.selectionChanged`).
- **Internal:** `internal.{topicTail}` — in-process only (`internal.taskCompleted` → `task.completed`).

Publish with the registered id: `publish(topic, payload, 'client.photoMetadataSaved')`.

### Subscriber ids (`registry.ts` → `ORCHESTRATION_SUBSCRIBERS`)

Format: `{domain}{Verb}` camelCase — **no** `sub:` prefix (added only in bypass keys).

- Name the **effect**, not the topic: `editorSavedRefresh`, `metadataSavedRefresh`, `selectionPreviewSync`.
- Bypass key: `sub:{subscriberId}` (e.g. `sub:previewPanelLoads`).

**Inline bypass ids** (`inlineBypass.ts`) — checked directly in the patchable grid store, not via bus subscribers. Shown separately in the debug panel.

### Handler registrations (`OrchestrationHandlers` in `context.ts`)

| Prefix | Use |
|--------|-----|
| `sync*` / `flush*` | Pull or coalesce catalog data |
| `invalidate*` | React Query cache invalidation |
| `bootstrap*` / `reload*` | Grid or panel cold (re)load |
| `apply*` | Apply a server-pushed delta payload |
| `handle*` | UI-specific side effects registered from a component |

### Task completion (`task.completed`)

`BackgroundTasks` publishes `task.completed` when a task leaves the `running` state. Payload `kind` uses `BackgroundTaskKind` from `shared/types.ts` (e.g. `source-scan`, `organize-apply`).

Subscribers:

| Subscriber id | Effect |
|---------------|--------|
| `libraryGridBootstrapOnScan` | Bootstrap library grid after `source-scan` completes |
| `catalogSyncOnTaskComplete` | `syncPhotos` after catalog-mutating tasks complete |

## Topics

- **catalog.*** — server truth changed (IPC bridged via `ipcBridge.ts`)
- **ui.*** — client focus/demand (selection, preview, metadata/editor saves)
- **task.*** — background task progress and completion

IPC listeners live only in `src/orchestration/bridge/ipcBridge.ts`. On mobile, the platform `api.on*` shim feeds the same bridge (see `platform/mobile/index.ts`).

UI code registers handlers via `registerHandlers()` or publishes from event handlers.

## Intentional non-bus paths

| Area | Rationale |
|------|-----------|
| Grid scroll / page fetch | `usePatchablePagedStore` calls `ensurePage` / `evictOutside` directly; bypass via inline ids `gridWindowFetch`, `gridEviction` |
| Grid thumb prefetch | `photosStoreConfig` calls `prefetchPhotoThumbs` on page merge |
| Lightbox media prefetch | `AppContent` calls `prefetchMediaRange` on navigation |
| Editor close | Local React state only; server `photos:changed` covers persisted edits |
| API health polling | `AppBootstrap` connectivity banner |

## Debug bypass

Checked = skip. Publisher bypass blocks events from reaching the bus. Subscriber bypass skips handlers.

Registry in `registry.ts` drives the Settings debug panel (`OrchestrationDebugPanel`). Inline grid bypasses from `inlineBypass.ts` appear in a separate section.

## React integration

- `OrchestrationProvider` inside `BackgroundTasksProvider` (needs `findTask`)
- Publish via `useOrchestrationPublish()` from event handlers, not effects
- Register handlers via `registerHandlers()` from hooks/AppContent
- `SourceScanOrchestrationBridge` sets scan-running flag for catalog suppression during scans

## UI save topics

| Topic | Publisher | Subscriber |
|-------|-----------|------------|
| `ui.previewDetailsRequested` | `layoutPrefs.requestPreviewDetails` | `previewDetailsUi` → `PreviewPane` |
| `ui.editorSaved` | `AppContent` on editor save | `editorSavedRefresh` → grid cache patch |
| `ui.photoMetadataSaved` | `MetadataEditor` on save | `metadataSavedRefresh` → grid cache patch |

Server-side `photos:changed` still fires after editor saves with geometry/metadata updates. `ui.editorSaved` gives immediate client cache/thumbnail refresh without waiting for IPC.

## AI progress handlers

| Subscriber id | Topic | Handler registration |
|---------------|-------|----------------------|
| `aiAnalysisSpinner` | `catalog.aiProgress` | `usePhotoAnalysisProgress` |
| `aiDownloadProgress` | `task.aiProgress` | `AiSettingsPanel` (embedded chat download) |
| `reviewAutoAssignProgress` | `task.reviewAutoAssignProgress` | `ReviewPanel` |
| `scanUnlockPrompt` | `task.scanProgress` | `useLocationManagement` |

Catalog sync for AI data uses `aiDataSync` on `catalog.aiProgress` only (`photo-done` / `done` phases). UI-only progress uses `task.*` topics.

## Migration notes

Replaces `PhotoChangeCoordinator`, direct `api.on*` subscriptions outside `ipcBridge.ts`, and `refreshBypass.ts`.
