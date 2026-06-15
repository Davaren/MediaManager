import * as path from 'path';
import { configurePaths } from '../server/core/paths';
import { MediaManagerContext } from '../server/core/context';
import { isBackupLocation } from '../server/core/backups/detect';

const userDataDir =
  process.env.MEDIA_MANAGER_DATA_DIR ??
  path.join(process.env.APPDATA ?? '', 'media-manager');
configurePaths({ userDataDir });

async function main(): Promise<void> {
  const ctx = new MediaManagerContext();
  const backups = ctx.getSettings().locations.filter((loc) => isBackupLocation(loc.kind));
  if (backups.length === 0) {
    console.log('No phone backup locations configured.');
    return;
  }

  console.log(`Removing ${backups.length} phone backup location(s) and purging caches...`);
  for (const loc of backups) {
    console.log(`- ${loc.label ?? loc.path} (${loc.kind}, id=${loc.id.slice(0, 8)}…)`);
    ctx.removeLocation(loc.id, { purgeArtifacts: true });
  }

  ctx.flush();
  const remaining = ctx.getSettings().locations.filter((loc) => isBackupLocation(loc.kind));
  console.log(`Done. ${remaining.length} backup(s) remain. ${ctx.getIndexedCount()} photos indexed.`);
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
