import { configurePaths, getDefaultUserDataDir } from '../server/core/paths';
import { initWritableSqliteBackend } from '../server/core/sqlite/writableDb';
import {
  backfillEffectiveDatesIfNeeded,
  markEffectiveDateBackfillDone,
  rerunEffectiveDateBackfill,
} from '../server/core/library/dateBackfill';
import { getLibraryDb, libraryDbPath } from '../server/core/library/libraryDb';
import * as fs from 'fs';

const force = process.argv.includes('--force');

const userDataDir = process.env.MEDIA_MANAGER_DATA_DIR ?? getDefaultUserDataDir();
configurePaths({ userDataDir });

async function main(): Promise<void> {
  await initWritableSqliteBackend();

  if (!fs.existsSync(libraryDbPath())) {
    console.error(`No library.db found at ${libraryDbPath()}`);
    process.exit(1);
  }

  getLibraryDb();
  console.log(`Running trust-based date backfill on ${libraryDbPath()}…`);

  const updated =
    force
      ? await rerunEffectiveDateBackfill()
      : await backfillEffectiveDatesIfNeeded();

  if (force) {
    markEffectiveDateBackfillDone();
  }

  console.log(`Done. ${updated} photo(s) had capture dates recomputed.`);
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
