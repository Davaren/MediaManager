import * as fs from 'fs';
import { configurePaths, getDefaultUserDataDir } from '../server/core/paths';
import { initWritableSqliteBackend } from '../server/core/sqlite/writableDb';
import { getLibraryDb, libraryDbPath } from '../server/core/library/libraryDb';

async function main() {
  configurePaths({
    userDataDir: process.env.MEDIA_MANAGER_DATA_DIR ?? getDefaultUserDataDir(),
  });
  await initWritableSqliteBackend();
  if (!fs.existsSync(libraryDbPath())) {
    console.log('no db at', libraryDbPath());
    process.exit(1);
  }
  const db = getLibraryDb();
  const total = db.prepare('SELECT COUNT(*) as c FROM photos').get() as { c: number };
  const bySource = db
    .prepare('SELECT capture_source, COUNT(*) as c FROM photos GROUP BY capture_source ORDER BY c DESC')
    .all();
  const nullCapture = db
    .prepare('SELECT COUNT(*) as c FROM photos WHERE capture_taken_ms IS NULL')
    .get() as { c: number };
  const cols = db.prepare("PRAGMA table_info(photos)").all() as Array<{ name: string }>;
  const hasEffective = cols.some((c) => c.name === 'effective_date_taken_ms');
  const reextract = db
    .prepare("SELECT value FROM catalog_meta WHERE key = 'capture_date_reextract_v1'")
    .get() as { value: string } | undefined;
  const sample = db
    .prepare(
      `SELECT id, name, ext, path, mtime_ms, birthtime_ms,
              capture_taken_ms, capture_source, capture_confidence,
              effective_date_taken_ms
       FROM photos ORDER BY mtime_ms DESC LIMIT 5`,
    )
    .all();
  const effectivePopulated = hasEffective
    ? (db
        .prepare(
          'SELECT COUNT(*) as c FROM photos WHERE effective_date_taken_ms IS NOT NULL AND effective_date_taken_ms > 0',
        )
        .get() as { c: number }).c
    : 0;
  console.log('path', libraryDbPath());
  console.log('total', total.c);
  console.log('null capture_taken_ms', nullCapture.c);
  console.log('has effective_date column', hasEffective);
  console.log('effective_date_taken_ms populated', effectivePopulated);
  console.log('reextract flag', reextract?.value ?? '(missing)');
  console.log('by source', JSON.stringify(bySource, null, 2));
  console.log('sample', JSON.stringify(sample, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
