/**
 * One-shot library.db integrity check and REINDEX if needed.
 * Must run under Electron (better-sqlite3 native module matches Electron's Node ABI).
 */
const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function resolveUserDataDir() {
  const env = process.env.MEDIA_MANAGER_DATA_DIR;
  if (env) return path.resolve(env);
  switch (process.platform) {
    case 'win32':
      return path.join(
        process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'),
        'media-manager',
      );
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Application Support', 'media-manager');
    default:
      return path.join(os.homedir(), '.media-manager');
  }
}

function integrityCheckOk(db) {
  const rows = db.prepare('PRAGMA integrity_check').all();
  const first = rows[0];
  const value =
    typeof first === 'object' && first && 'integrity_check' in first
      ? String(first.integrity_check)
      : String(Object.values(first ?? {})[0] ?? '');
  return value === 'ok';
}

app.whenReady().then(() => {
  const dbPath = path.join(resolveUserDataDir(), 'library.db');
  if (!fs.existsSync(dbPath)) {
    console.log(`[repair-library-db] No database at ${dbPath}`);
    app.exit(0);
    return;
  }

  let Database;
  try {
    Database = require('better-sqlite3');
  } catch (err) {
    console.error('[repair-library-db] better-sqlite3 unavailable:', err);
    app.exit(1);
    return;
  }

  console.log(`[repair-library-db] Opening ${dbPath}`);
  const db = new Database(dbPath);
  db.pragma('busy_timeout = 5000');

  if (integrityCheckOk(db)) {
    console.log('[repair-library-db] integrity_check ok — nothing to do');
    db.close();
    app.exit(0);
    return;
  }

  console.warn('[repair-library-db] integrity_check failed — running REINDEX (may take a few minutes)…');
  const started = Date.now();
  db.exec('REINDEX');
  db.pragma('wal_checkpoint(RESTART)');

  const ok = integrityCheckOk(db);
  db.close();
  const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);
  if (ok) {
    console.log(`[repair-library-db] REINDEX finished in ${elapsedSec}s — integrity ok`);
    app.exit(0);
    return;
  }

  console.error(`[repair-library-db] REINDEX finished in ${elapsedSec}s but integrity still failing`);
  app.exit(1);
});
