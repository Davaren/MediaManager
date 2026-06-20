import path from 'path';
import os from 'os';
import { configurePaths } from '../server/core/paths';
import { initReadonlySqliteBackend } from '../server/core/sqlite/readonlyDb';
import { initWritableSqliteBackend } from '../server/core/sqlite/writableDb';
import { initLibraryStore } from '../server/core/library/init';
import { MediaManagerContext } from '../server/core/context';
import { isBackupLocation } from '../server/core/backups/detect';

const userDataDir = path.join(os.homedir(), 'AppData', 'Roaming', 'media-manager');
const keepPath = path.normalize('D:\\Pictures');

async function main(): Promise<void> {
  configurePaths({ userDataDir });
  await initReadonlySqliteBackend();
  await initWritableSqliteBackend();
  initLibraryStore();

  const ctx = new MediaManagerContext();
  const before = ctx.getSettings().locations;
  console.log('Before:', before.length, 'locations');
  for (const loc of before) {
    console.log(' ', loc.kind ?? 'folder', loc.path);
  }

  const parent = before.find(
    (l) => l.kind === 'folder' && /iTunes Historical Backups/i.test(l.path),
  );
  if (parent) {
    console.log('Removing backup tree via parent:', parent.path);
    ctx.removeLocation(parent.id);
  } else {
    for (const loc of [...before]) {
      if (path.normalize(loc.path).toLowerCase() === keepPath.toLowerCase()) continue;
      if (isBackupLocation(loc.kind)) {
        console.log('Removing backup:', loc.path);
        ctx.removeLocation(loc.id);
      }
    }
  }

  ctx.flush();
  const after = ctx.getSettings().locations;
  console.log('After:', after.length, 'locations');
  for (const loc of after) {
    console.log(' ', loc.kind ?? 'folder', loc.path);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
