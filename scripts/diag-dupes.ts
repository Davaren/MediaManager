import { configurePaths, getDefaultUserDataDir } from '../server/core/paths';
import { initWritableSqliteBackend } from '../server/core/sqlite/writableDb';
import { getLibraryDb, libraryDbPath } from '../server/core/library/libraryDb';
import { HashStore } from '../server/core/hashStore';
import { createPhotoIndex } from '../server/core/catalogStores';
import { findDuplicates } from '../server/core/duplicates';

async function main(): Promise<void> {
  const includeSimilar = process.argv.includes('--similar');
  const userDataDir = getDefaultUserDataDir();
  configurePaths({ userDataDir });
  await initWritableSqliteBackend();
  getLibraryDb();
  console.log('Library:', libraryDbPath());

  const total = (getLibraryDb().prepare('SELECT COUNT(*) AS c FROM photos').get() as { c: number }).c;
  console.log('Photos:', total);

  const hashStore = new HashStore();
  const hashRows = hashStore['db'].prepare('SELECT COUNT(*) AS c FROM photo_hashes').get() as {
    c: number;
  };
  console.log('Hash rows:', hashRows.c);

  const locs = getLibraryDb()
    .prepare('SELECT location_id, COUNT(*) AS c FROM photos GROUP BY location_id ORDER BY c DESC LIMIT 5')
    .all() as Array<{ location_id: string; c: number }>;
  console.log('Top locations:', locs);

  const index = createPhotoIndex(hashStore);
  const locId = locs[0]?.location_id;
  if (!locId) {
    console.error('No locations found');
    process.exit(1);
  }

  console.log(
    `Starting dupe scan on ${locId} (${locs[0].c} photos, similar=${includeSimilar})…`,
  );
  const t0 = Date.now();
  let lastLog = 0;

  const groups = await findDuplicates(
    [locId],
    index,
    includeSimilar,
    8,
    (p) => {
      const now = Date.now();
      if (now - lastLog < 2000 && p.phase !== 'done') return;
      lastLog = now;
      console.log(
        `[${((now - t0) / 1000).toFixed(1)}s]`,
        p.phase,
        p.workDone ?? p.done,
        '/',
        p.workTotal ?? p.total,
      );
    },
    () => false,
  );

  console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(1)}s. Groups:`, groups.length);
}

void main().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
