# Third-party notices — phone backup stack

This file lists npm packages used by phone backup reading/decoding paths in Media Manager.
All listed packages use permissive licenses compatible with commercial distribution.

| Package | License | Use in backup stack |
|---------|---------|---------------------|
| `better-sqlite3` | MIT | SQLite reads for phone DBs (server) |
| `bplist-parser` | MIT | iOS binary plist parsing |
| `plist` | MIT | iOS plist parsing |
| `sql.js` | MIT | Synthetic DB tests; optional readonly SQLite |
| `tar` | BlueOak-1.0.0 | Android `.ab` tar payload extraction |

Node.js built-in modules (`crypto`, `zlib`, `fs`, `path`) are used under the Node.js license.

First-party backup decoders under `server/core/backups/` are original TypeScript implementations.

## Blocked dependencies (policy)

Do **not** add these to production dependencies for backup features:

- GPL/AGPL backup tools (`libimobiledevice`, `idevicebackup2`, etc.)
- Copyleft libraries without legal review
- Proprietary OEM SDKs (Samsung Smart Switch SDK, etc.)

See [docs/licensing-backup-tools.md](docs/licensing-backup-tools.md) and `.cursor/rules/commercial-licensing.mdc`.
