import * as path from 'path';
import { configurePaths } from '../server/core/paths';
import { flushLibraryDb } from '../server/core/library/libraryDb';
import { resetAllNsfwFlagsInLibrary } from '../server/core/library/queryIndex';
import { initWritableSqliteBackend } from '../server/core/sqlite/writableDb';

const userDataDir =
  process.env.MEDIA_MANAGER_DATA_DIR ??
  path.join(process.env.APPDATA ?? '', 'media-manager');
configurePaths({ userDataDir });

async function main(): Promise<void> {
  await initWritableSqliteBackend();
  console.log('Resetting all NSFW flags...');
  const photoIds = resetAllNsfwFlagsInLibrary();
  flushLibraryDb();
  console.log(`Done. ${photoIds.length} photo(s) had NSFW state cleared. Re-run analysis to re-classify.`);
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
