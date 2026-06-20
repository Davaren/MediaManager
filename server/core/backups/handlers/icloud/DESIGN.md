# iCloud backup handler — design spike

## Status

**Not commercially shippable without legal review.** Apple iCloud Terms apply to any automated download of backup data.

## Goal

Download an iCloud device backup to a local cache, then reuse existing iOS `Manifest.db` readers (`ios-manifest-db` pipeline).

## Constraints (commercial licensing)

- **Do not bundle** `libimobiledevice`, `ideidebackup2`, or other GPL/LGPL CLI tools.
- **Do not embed** Python `pyicloud` in the Electron app; use as protocol reference only if implementing first-party TypeScript.
- Store credentials using the existing `backupPasswordStore.ts` pattern; prefer session tokens over persisting Apple ID passwords.

## Proposed architecture

```mermaid
flowchart LR
  auth[Apple ID + 2FA UI] --> download[TS iCloud backup client]
  download --> cache[Local cache dir + .icloud-backup marker]
  cache --> iosReaders[Reuse ios-manifest-db handlers]
```

## Current implementation

`icloudBackupHandler` detects only a **pre-populated local cache**:

- Folder contains `Manifest.db` and `.icloud-backup` marker file
- User workflow until native download ships: export via Finder/iTunes or third-party tool → add as `ios-backup` location

## Next steps (future)

1. Legal review of Apple Media Services / iCloud Terms for commercial product
2. Spike first-party TypeScript client for iCloud backup manifest listing + blob download
3. Wire unlock flow in `BackupUnlockDialog` for Apple ID + 2FA
4. On successful download, write cache + delegate scan to `iosManifestDbHandler`

## Manual workflow (supported today)

1. Download backup to disk using Apple-approved methods
2. Add folder as **iPhone backup** (`ios-backup`) — full reader support without this handler
