import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { configurePaths, desktopAppUserDataDir, getDefaultUserDataDir } from '../server/core/paths';
import { initWritableSqliteBackend } from '../server/core/sqlite/writableDb';
import {
  backfillCaptureDatesIfNeeded,
  markCaptureDateBackfillDone,
  resetCaptureDateBackfillFlag,
  rerunCaptureDateBackfill,
} from '../server/core/library/captureReextractBackfill';
import { getLibraryDb, libraryDbPath } from '../server/core/library/libraryDb';

const force = process.argv.includes('--force');

const userDataDir = getDefaultUserDataDir();
configurePaths({ userDataDir });

function warnIfMultipleLibraries(): void {
  const desktopDb = path.join(desktopAppUserDataDir(), 'library.db');
  const legacyDb = path.join(os.homedir(), '.media-manager', 'library.db');
  if (
    fs.existsSync(desktopDb) &&
    fs.existsSync(legacyDb) &&
    path.resolve(userDataDir) !== path.resolve(desktopAppUserDataDir())
  ) {
    console.warn(
      `[backfill] library.db exists in both the desktop app folder and ~/.media-manager.\n` +
        `  Desktop: ${desktopDb}\n` +
        `  Legacy:  ${legacyDb}\n` +
        `  Using:   ${libraryDbPath()}\n` +
        `  For the full library, run: npm run backfill:capture-dates -- --force`,
    );
  }
}

async function main(): Promise<void> {
  await initWritableSqliteBackend();

  if (!fs.existsSync(libraryDbPath())) {
    console.error(`No library.db found at ${libraryDbPath()}`);
    process.exit(1);
  }

  getLibraryDb();
  warnIfMultipleLibraries();
  const total = (
    getLibraryDb().prepare('SELECT COUNT(*) AS c FROM photos').get() as { c: number }
  ).c;
  console.log(`Running capture date re-extraction on ${libraryDbPath()} (${total} photos)…`);

  let updated: number;
  if (force) {
    resetCaptureDateBackfillFlag();
    updated = await rerunCaptureDateBackfill({ all: true });
    markCaptureDateBackfillDone();
  } else {
    updated = await backfillCaptureDatesIfNeeded();
  }

  console.log(`Done. ${updated} photo(s) had capture dates recomputed.`);
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
