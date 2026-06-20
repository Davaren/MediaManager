# Phone backup tools — licensing policy

Media Manager is sold commercially. Phone backup code must not introduce copyleft or proprietary SDK dependencies that block proprietary distribution.

## Allowed

- First-party TypeScript decoders implementing public backup format specs
- Permissive npm packages (MIT, ISC, BSD, Apache-2.0, BlueOak-1.0.0)
- Reading user-owned local backup files and user-initiated exports (Google Takeout, Smart Switch folders)

## Blocked without legal review

| Tool / library | License | Reason |
|----------------|---------|--------|
| `libimobiledevice` | LGPL-2.1 | Dynamic linking obligations; some utilities GPL |
| `idevicebackup2` | GPL-2.0 | Cannot ship with proprietary app |
| Samsung Smart Switch SDK | Proprietary | OEM license restrictions |
| GPL/AGPL Python backup tools | Copyleft | Cannot embed in Electron app |

## Do not copy-paste

Do not copy source from GPL forensic or backup utilities. Implement from documented formats only.

## iCloud

Native iCloud download requires Apple ToS legal review. See [server/core/backups/handlers/icloud/DESIGN.md](../server/core/backups/handlers/icloud/DESIGN.md).

## CI enforcement

Run `npm run check:licenses` before release to verify production `dependencies` use allowlisted SPDX identifiers.
