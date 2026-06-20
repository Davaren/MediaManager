import * as path from 'path';
import { configurePaths } from '../server/core/paths';
import { MediaManagerContext } from '../server/core/context';

const userDataDir =
  process.env.MEDIA_MANAGER_DATA_DIR ??
  path.join(process.env.APPDATA ?? '', 'media-manager');
configurePaths({ userDataDir });

function parseExportDir(): string | null {
  const idx = process.argv.indexOf('--export');
  if (idx === -1) return null;
  const dest = process.argv[idx + 1];
  if (!dest) {
    console.error('Usage: --export <destDir>');
    process.exit(1);
  }
  return dest;
}

async function main(): Promise<void> {
  const exportDir = parseExportDir();
  const ctx = new MediaManagerContext();
  await ctx.autoUnlockSavedBackups();
  const backup = ctx.getSettings().locations.find((l) => l.kind === 'ios-backup' || l.kind === 'android-backup');
  if (!backup) {
    console.error('no backup location configured');
    return;
  }

  if (exportDir) {
    console.log('exporting', backup.id, 'to', exportDir);
    const result = await ctx.exportPhoneBackups({
      sourceLocationIds: [backup.id],
      parentDir: exportDir,
      registerAsLocation: false,
    });
    console.log('rootDir:', result.rootDir);
    console.log('exported:', result.exported);
    console.log('media:', result.media);
    if (result.errors.length > 0) console.log('errors:', result.errors);
    return;
  }

  const caps = await ctx.getPhoneCapabilities(backup.id);
  console.log('platform:', caps.platform);
  console.log('handler:', caps.handlerId);
  console.log('schemas:', caps.schemas);
  console.log('categories:', caps.categories);
  if (caps.unavailable?.length) console.log('unavailable:', caps.unavailable);
  console.log('chats:', (await ctx.getPhoneChats(backup.id)).length);
  console.log('contacts:', (await ctx.getPhoneContacts(backup.id)).length);
}

void main();
