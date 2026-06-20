# Phone backup owner resolution and location labels

## Goal

Resolve the **device owner** (person name) from phone backup data when possible, persist it alongside existing backup metadata, and set the location `label` using:

```text
{ownerName} - {lastBackupDate} {phoneType}
```

Only apply this format when `ownerName` is available. Otherwise keep today’s fallback labels (`iPhone — {deviceName}`, `Android backup ({filename})`).

---

## Existing elements (reuse, do not rename)

| Concept | Existing field / function | Notes |
| --- | --- | --- |
| Display label | `ManagedLocation.label` | Shown via `locationDisplayName()` in `src/format.ts` |
| Device nickname | `backupMeta.deviceName` | From iOS `Device Name` plist key; not the owner |
| OS / firmware | `backupMeta.productVersion` | From iOS `Product Version` plist key |
| Backup timestamp | `backupMeta.lastBackupDate` | ISO string from iOS `Last Backup Date` |
| Platform | `location.kind` | `'ios-backup'` \| `'android-backup'` |
| Detection payload | `DetectedLocation` | Mirrors fields passed into `registerLocation()` |
| Post-unlock enrichment | `buildPhoneDetectionMeta()` | Runs after session init / unlock in `ScanService` |
| iOS plist reader | `readIosBackupMeta()` | `server/core/backups/detect.ts` |
| Contact index | `buildContactNameIndex()`, `readIosContacts()` | Used for message party names today |
| Capabilities device block | `PhoneBrowserCapabilities.device` | `{ name, osVersion, lastBackupDate }` |

### New field (minimal addition)

Add **`backupMeta.ownerName`** (and `DetectedLocation.ownerName`) — the resolved person name. Keep `deviceName` unchanged; it remains the phone’s Settings name.

Optional later: **`backupMeta.productType`** from iOS `Product Type` plist key (e.g. `iPhone15,2`) if `productVersion` alone is too vague for `{phoneType}`.

---

## Label format

### Template

```text
{ownerName} - {formattedLastBackupDate} {phoneType}
```

### Code mapping

| Template part | Source variable | Formatting |
| --- | --- | --- |
| `{ownerName}` | `ownerName` | Trimmed string |
| `{formattedLastBackupDate}` | `lastBackupDate` | Parse ISO → locale short date (e.g. `Jun 20, 2024`). Reuse date logic from `src/format.ts` or a dedicated `formatBackupDateLabel(iso: string)` |
| `{phoneType}` | `productVersion` + `kind` | iOS: `` `iOS ${productVersion}` `` when `productVersion` set; else `iPhone`. Android: `Android` (no `productVersion` today) |

### Examples

- `Sarah Chen - Jun 15, 2024 iOS 17.5.1`
- `Mike Johnson - Dec 3, 2023 Android`

### Fallback (unchanged)

When `ownerName` is missing:

- iOS: `iPhone — {deviceName}` (current `readIosBackupMeta` behavior)
- Android: `Android backup ({basename})`

---

## Owner resolution strategy

Run sources in priority order; first non-empty wins. Store result in `ownerName`.

### Phase A — synchronous (at detect / register)

No backup session required.

#### iOS (`readIosBackupMeta`)

1. **`Display Name`** from `Info.plist` / `Manifest.plist` → `ownerName`
2. **Parse `deviceName`** — if it matches `"{Name}'s iPhone"` / `"Name's iPad"`, extract `Name` (only when `Display Name` absent)
3. **`Phone Number`** from plist → normalize digits; if a contacts DB is not yet available, defer to Phase B

#### Android

Limited plist metadata. Defer owner to Phase B unless future work reads `accounts.db` / Google account name from extracted tar.

### Phase B — async (after session init / unlock / scan)

Requires `getBackupSession()` and resolved phone DB paths (same timing as `buildPhoneDetectionMeta()`).

1. **Contacts “Me” card**
   - iOS modern: `AddressBook.sqlitedb` — `ZABCDRECORD` where linked as Me / primary owner (schema varies by iOS version; add handler-specific queries alongside `readIosContacts`)
   - iOS legacy: `ABPerson` with Me indicator if present
   - Android: `contacts2.db` / provider tables for profile / `account_name` on primary Google account row
2. **`Phone Number` → contact lookup** — match plist `Phone Number` against `buildContactNameIndex(contacts)`
3. **Message handle inference** — collect handles from outgoing messages (`isFromMe === false` counterpart handles are incoming; for outgoing, the owner’s handles appear in `handle` on `isFromMe` messages). Match owner handle to contacts index. Lowest confidence; use only if nothing else matched.

### Phase C — refresh on rescan

When `ScanService` re-runs detection (`detectLocationKind` during rescan), recompute `ownerName` and label if the location still uses an auto-generated label (see below).

---

## Label update rules (preserve user renames)

Track auto-generated labels so manual renames are not overwritten.

1. Add **`backupMeta.autoLabel?: string`** — last system-computed label.
2. On owner resolution:
   - Compute `nextLabel = formatBackupLocationLabel({ ownerName, lastBackupDate, productVersion, kind })`
   - Update `location.label` **only if** `!location.label` OR `location.label === backupMeta.autoLabel`
3. On **`renameLocation()`**: set `backupMeta.autoLabel = undefined` (or a `labelCustomized: true` flag) so future scans skip label updates.
4. Always persist `ownerName` in `backupMeta` even when label is not updated.

---

## Implementation steps

### 1. Types

**Files:** `server/core/backups/types.ts`, `src/shared/types.ts`

- Add `ownerName?: string` to `DetectedLocation` and `ManagedLocation.backupMeta`
- Add `autoLabel?: string` to `backupMeta`
- Extend `PhoneBrowserCapabilities.device` with optional `ownerName?: string` (parallel to existing `name`)

### 2. Label helper

**New file:** `server/core/backups/backupLocationLabel.ts`

```ts
export function formatBackupLocationLabel(input: {
  ownerName?: string;
  lastBackupDate?: string;
  productVersion?: string;
  kind: LocationKind;
}): string | undefined;

export function fallbackBackupLocationLabel(input: {
  kind: LocationKind;
  deviceName?: string;
  path: string;
}): string;
```

- `formatBackupLocationLabel` returns `undefined` when `ownerName` is empty
- `fallbackBackupLocationLabel` encapsulates current iOS/Android default strings

### 3. Owner resolver

**New file:** `server/core/backups/resolveOwner.ts`

```ts
export function resolveOwnerFromIosPlist(plist: Record<string, unknown>): string | undefined;
export function resolveOwnerFromDeviceName(deviceName: string): string | undefined;
export function resolveOwnerFromContacts(
  ownerPhone: string | undefined,
  contacts: PhoneContact[],
): string | undefined;
export async function resolveBackupOwner(
  location: ManagedLocation,
  session: BackupSession | undefined,
): Promise<string | undefined>;
```

Wire plist keys using existing names: `'Display Name'`, `'Phone Number'`, `'Device Name'`.

### 4. Extend `readIosBackupMeta`

**File:** `server/core/backups/detect.ts`

- Read `'Display Name'` → `ownerName` (via `resolveOwnerFromIosPlist`)
- Read `'Phone Number'` → store as `backupMeta.ownerPhone?: string` **only if needed** for Phase B lookup (or pass transiently to resolver)
- Build `label`:
  - Prefer `formatBackupLocationLabel({ ownerName, lastBackupDate, productVersion, kind: 'ios-backup' })`
  - Else `fallbackBackupLocationLabel({ kind, deviceName, path })`
- Set `DetectedLocation.ownerName` and `label`

Update `toDetectedIosLocation`, `detectLocationKind`, and `registerLocation` to pass `ownerName` into `backupMeta`.

### 5. Async enrichment in `buildPhoneDetectionMeta`

**File:** `server/core/backups/phone/detectionMeta.ts`

After `collectPhoneDbPaths`:

- Call `resolveBackupOwner(location, session)`
- Merge `ownerName` into returned meta
- Recompute `autoLabel` / conditional `label` update via helper shared with `ScanService`

Return type becomes `{ meta, labelUpdate?: { label: string; autoLabel: string } }` or handle label persistence inside a new `applyBackupOwnerResolution(locationId)` called from `ScanService`.

### 6. `ScanService` integration

**File:** `server/core/services/ScanService.ts`

| Hook | Action |
| --- | --- |
| `registerLocation()` | Persist `ownerName`, `autoLabel`, initial `label` from `detected` |
| `persistPhoneDetection()` | After `buildPhoneDetectionMeta`, apply owner resolution + conditional label update |
| `applyBackupUnlock()` | Already calls `persistPhoneDetection` — owner resolves after encrypted unlock |
| `renameLocation()` | Clear `autoLabel` / set customized flag |
| Rescan detection block (~line 416) | Refresh `ownerName` + label when auto label still active |

### 7. UI / API consumers (read-only alignment)

Update references that show device identity to prefer `ownerName` where appropriate:

| File | Change |
| --- | --- |
| `server/core/backups/phone/service.ts` | `device.ownerName` in capabilities; keep `device.name` as `deviceName` |
| `server/core/backups/export/backupExport.ts` | Export folder title: prefer `ownerName` over `deviceName` |
| `server/core/backups/export/backupMerge.ts` | Source labels in merge output |
| `src/components/phone/PhoneBrowserView.tsx` | Subtitle: show `ownerName` if set, else `deviceName` |

No change to `locationDisplayName()` — it already reads `location.label`.

### 8. Tests

**New file:** `server/core/backups/backupLocationLabel.test.ts`

- Label format with full metadata
- Fallback when `ownerName` missing
- Date formatting edge cases (invalid ISO)

**New file:** `server/core/backups/resolveOwner.test.ts`

- Plist `Display Name` extraction
- `deviceName` parsing (`"Jane's iPhone"`)
- Contact phone lookup normalization (reuse patterns from `contactLookup.ts`)

### 9. Documentation

**File:** `docs/application-manual.md` — Phone backups section

- Note that backup locations may be labeled with owner name when detected
- Clarify difference between owner name and device name

---

## Data flow

```mermaid
flowchart TD
  add[addLocation / addBackupLocation] --> detect[detectLocationKind]
  detect --> readPlist[readIosBackupMeta Phase A]
  readPlist --> register[registerLocation]
  register --> initSession[handler.initSession]
  initSession --> scan[runScan]
  initSession --> persistMeta[persistPhoneDetection]
  unlock[unlockLocation] --> persistMeta
  persistMeta --> phaseB[resolveBackupOwner Phase B]
  phaseB --> updateMeta[Update backupMeta.ownerName]
  updateMeta --> maybeLabel[Update label if autoLabel matches]
  scan --> persistMeta
```

---

## Edge cases

| Case | Behavior |
| --- | --- |
| Encrypted backup, locked at add | Phase A may still read `Info.plist`; Phase B waits until unlock |
| No `Display Name` in plist | Fall through resolver chain; keep fallback label |
| `Display Name` equals `deviceName` | Accept as owner (user may have set both to same nickname) |
| Multiple backups, same owner | Distinct labels via `lastBackupDate` |
| User renamed location | Do not overwrite label; still update `ownerName` in meta |
| Existing saved locations | On next rescan or unlock, backfill `ownerName` and label if auto |
| Android `.ab` without account data | No owner; keep filename-based label |
| Merged backup folder | Treat as folder unless re-detected as backup |

---

## Out of scope (future)

- Linking `ownerName` to library **People** face records
- iCloud backup support (no local `Info.plist`)
- Showing owner in search filters / assistant tools
- `productType` → marketing name map (`iPhone15,2` → `iPhone 15 Pro`)

---

## Acceptance criteria

1. iOS backup with `Display Name` in `Info.plist` registers with label `{ownerName} - {date} iOS {productVersion}`.
2. `backupMeta.ownerName` is persisted and survives app restart.
3. Manual rename is never overwritten by scan/unlock.
4. Encrypted backup gains owner + label after successful unlock when contacts or plist supply it.
5. Android behavior unchanged when owner cannot be resolved.
6. Unit tests cover label formatting and plist/contact resolution helpers.
