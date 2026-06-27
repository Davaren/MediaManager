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
- Bypass key: `sub:{subscriberId}` (e.g. `sub:reviewQueue`).

**Inline bypass ids** (`inlineBypass.ts`) — checked directly in hot paths (patchable grid store, delta apply), not via bus subscribers. Includes `gridBootstrap` for cold bootstrap bypass in `usePatchablePagedStore`.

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
| `catalogSyncOnTaskComplete` | `syncPhotos` after catalog-mutating tasks complete (`source-scan`, `dupe-scan`, `organize-apply`, `ai-analysis`) |

Wizards for those task kinds should **not** also call `requestCatalogSync` on completion — one path is enough.

### Catalog sync scope (`CatalogSyncScope`)

Client publishers can narrow fan-out with `scope` on `catalog.requestSync` and `catalog.peopleMutated`:

| Scope | Use when |
|-------|----------|
| `full` | Bulk wizards, location add/remove, default when omitted |
| `people` | Person rename/merge/delete, face assign in review or overlay |
| `review` | Review queue rebuild after auto-assign or placeholder clear |
| `metadata` | Metadata-only embed/save paths |

| Subscriber | `full` | `people` | `review` | `metadata` |
|------------|--------|----------|----------|------------|
| `photoCatalogSync` | yes | no | no | yes |
| `peopleList` | yes | yes | yes | no |
| `reviewStats` | yes | yes | yes | no |
| `reviewQueue` | yes | no | yes | no |
| `personDetailPhotos` | yes | yes* | no | no |
| `faceOverlayReload` | no | photoId match | no | photoId match |
| `locationCounts` | yes | no | no | no |

\* `personDetailPhotos` on `peopleMutated` only when `personId` matches the mounted person detail pane. Does not subscribe to `catalog.photosChanged` (bulk scan completion).

`faceOverlayReload` listens only to `catalog.peopleMutated` and `ui.photoMetadataSaved`. The open photo is gated in `ViewerOrchestrationBridge`.

Prefer `catalog.peopleMutated` over `catalog.requestSync` for local face/person edits that already applied UI deltas.

## Topics

- **catalog.*** — server truth changed (IPC bridged via `ipcBridge.ts`)
- **ui.*** — client focus/demand (selection, preview, metadata/editor saves)
- **task.*** — background task progress and completion

IPC listeners live only in `src/orchestration/bridge/ipcBridge.ts`. On mobile, the platform `api.on*` shim feeds the same bridge (see `platform/mobile/index.ts`).

UI code registers handlers via `registerHandlers()` or publishes from event handlers.

`BackgroundTasks` uses `bus.onTopic()` for `task.*` progress (task tray UI) — intentional parallel to registry subscribers.

## Library grid refresh

`photoCatalogSync` → `syncPhotos` → `queueLibrarySyncDelta` applies insert/remove/patch deltas via `useLibraryRefreshPolicy`. `resetCache` triggers `refreshBootstrap()`; tag-filter + removals can force `bootstrap()`.

There is no separate `gridBootstrap` registry subscriber — grid cold loads after source scan use `libraryGridBootstrapOnScan` on `task.completed`. When the Library route is not focused, `AppContent` defers the refresh confirm via `useLibraryGridRefreshGate` pending state instead of showing the dialog.

## Server `settings:changed` during scans

`ScanService` is the only server emitter of `settings:changed`. User settings API calls return updated `Settings` in the response and do not broadcast.

| Reason | When | Channel |
|--------|------|---------|
| `backup-locked` | Encrypted backup scan fails (`markBackupLocked`) | Immediate |
| `scan-complete` | Backup scan finishes and `persistPhoneDetection` patched locations | After scan, before follow-up jobs |
| `nested-discovery` | Nested phone backups registered under a folder add | After parent location scan chain settles |

Routine folder rescans emit `photos:changed` only. Phone detection metadata is awaited at backup scan completion so one push covers label/owner updates.

## Settings route reactivity

| Subscriber / handler | On Settings route |
|--------------------|-------------------|
| `settingsRefetch` | Deferred — `AppContent` skips `invalidateSettings` while `contentNavLeafId` is `settings:*`; refetches once when leaving Settings if stale |
| `libraryGridBootstrapOnScan` | Deferred — uses pending library refresh instead of confirm dialog |
| Backup lock scan errors | Sidebar patched optimistically in `useLocationManagement` (no full settings refetch required) |
| `locationCounts` | Unchanged — sidebar counts still update on `photos:changed` |

## Intentional non-bus paths

| Area | Rationale |
|------|-----------|
| Grid scroll / page fetch | `usePatchablePagedStore` calls `ensurePage` / `evictOutside` directly; bypass via inline ids `gridWindowFetch`, `gridEviction` |
| Grid thumb prefetch | `photosStoreConfig` calls `prefetchPhotoThumbs` on page merge |
| Lightbox media prefetch | `AppContent` calls `prefetchMediaRange` on navigation |
| Editor close | Local React state only; server `photos:changed` covers persisted edits |
| API health polling | `AppBootstrap` connectivity banner |
| Selection bar lookup | `usePhotoLookup` in `AppContent` (not a bus subscriber) |
| Preview focus | Direct React state in `AppContent` |
| Photo viewers | Preview/lightbox do not call `registerHandlers()`; `ViewerOrchestrationBridge` registers `reloadFaceOverlay` / `previewDetailsUi` for the open photo only |

## Debug bypass

Checked = skip. Publisher bypass blocks events from reaching the bus. Subscriber bypass skips handlers.

Registry in `registry.ts` drives the Settings debug panel (`OrchestrationDebugPanel`). Inline grid bypasses from `inlineBypass.ts` appear in a separate section.

## React integration

- `OrchestrationProvider` inside `BackgroundTasksProvider` (needs `findTask`)
- Publish via `useOrchestrationPublish()` from event handlers, not effects
- Register handlers via `registerHandlers()` from hooks/AppContent
- `SourceScanOrchestrationBridge` sets scan-running flag for catalog suppression during scans
- `ViewerOrchestrationBridge` registers viewer handlers when preview or lightbox is open (not inside viewer components)
- Use `useCatalogRequestSync()` for wizard/manual catalog sync requests

## UI save topics

| Topic | Publisher | Subscriber |
|-------|-----------|------------|
| `ui.previewDetailsRequested` | `layoutPrefs.requestPreviewDetails` | `previewDetailsUi` → `ViewerOrchestrationBridge` → PreviewPane |
| `ui.editorSaved` | `AppContent` on editor save | `editorSavedRefresh` → grid cache patch |
| `ui.photoMetadataSaved` | `MetadataEditor` on save | `metadataSavedRefresh` → grid cache patch; `faceOverlayReload` when photo matches |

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

Replaces `PhotoChangeCoordinator`, direct `api.on*` subscriptions outside `ipcBridge.ts`, `refreshBypass.ts`, and the legacy `onPhotosChanged` React prop chain.
