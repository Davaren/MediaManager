import * as path from 'path';
import { configurePaths } from '../server/core/paths';
import { MediaManagerContext } from '../server/core/context';
import { getFacesStore } from '../server/core/ai/facesStore';

const userDataDir =
  process.env.MEDIA_MANAGER_DATA_DIR ??
  path.join(process.env.APPDATA ?? '', 'media-manager');
configurePaths({ userDataDir });

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const ctx = new MediaManagerContext();
  const facesStore = getFacesStore();
  const photoIds = facesStore.findPhotoIdsWithOverlappingFaces();

  if (photoIds.length === 0) {
    console.log('No photos with overlapping face boxes found.');
    return;
  }

  console.log(`Found ${photoIds.length} photo(s) with overlapping face boxes:`);
  for (const photoId of photoIds) {
    const photo = ctx.getPhoto(photoId);
    const faces = facesStore.getByPhoto(photoId);
    console.log(`- ${photo?.name ?? photoId} (${faces.length} faces)`);
  }

  if (dryRun) {
    console.log('Dry run — no changes made.');
    return;
  }

  console.log('Re-detecting faces for affected photos...');
  const result = await ctx.repairOverlappingFaces();
  ctx.flush();

  const remaining = getFacesStore().findPhotoIdsWithOverlappingFaces();
  console.log(
    `Done. Reset ${result.reset}/${result.found} photo(s)` +
      (result.failed > 0 ? `; ${result.failed} failed` : '') +
      (remaining.length > 0 ? `; ${remaining.length} still overlapping` : ''),
  );
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
