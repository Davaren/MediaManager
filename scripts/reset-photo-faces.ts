import * as fs from 'fs';
import * as path from 'path';
import { configurePaths } from '../server/core/paths';
import { MediaManagerContext } from '../server/core/context';
import { getFacesStore } from '../server/core/ai/facesStore';
import { getAnalysisStore } from '../server/core/ai/analysisStore';
import { deleteFaceCrop } from '../server/core/ai/faceCrop';

const userDataDir =
  process.env.MEDIA_MANAGER_DATA_DIR ??
  path.join(process.env.APPDATA ?? '', 'media-manager');
configurePaths({ userDataDir });

async function findPhoto(query: string): Promise<{ id: string; name: string } | null> {
  const indexPath = path.join(userDataDir, 'index.json');
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as {
    photos: Record<string, { id: string; name: string }>;
  };
  const q = query.toLowerCase();
  const matches = Object.values(index.photos).filter(
    (p) => p.name.toLowerCase().includes(q) || p.id.includes(query),
  );
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    console.error(`Multiple matches — be more specific:\n${matches.map((p) => `- ${p.name} (${p.id})`).join('\n')}`);
    process.exit(1);
  }
  return matches[0];
}

async function main(): Promise<void> {
  const query = process.argv.slice(2).join(' ').trim();
  if (!query) {
    console.error('Usage: npx tsx scripts/reset-photo-faces.ts <photo name or id>');
    process.exit(1);
  }

  const photo = await findPhoto(query);
  if (!photo) {
    console.error(`No photo matching "${query}"`);
    process.exit(1);
  }

  const ctx = new MediaManagerContext();
  const facesStore = getFacesStore();
  const before = facesStore.getByPhoto(photo.id).length;
  console.log(`Resetting ${photo.name} (${before} face record(s))...`);

  for (const face of facesStore.getByPhoto(photo.id)) {
    deleteFaceCrop(face.id);
  }
  facesStore.deleteForPhoto(photo.id);

  const analysisStore = getAnalysisStore();
  const analysis = analysisStore.get(photo.id);
  if (analysis) {
    analysisStore.upsert({
      ...analysis,
      faceIds: [],
      analyzedAt: Date.now(),
    });
  }

  await facesStore.flush();
  await analysisStore.flush();
  ctx.flush();

  console.log('Cleared corrupt face data. Re-detecting faces...');
  const result = await ctx.repairOverlappingFaces({ photoIds: [photo.id] });
  await ctx.flush();

  const after = getFacesStore().getByPhoto(photo.id).length;
  console.log(`Done. ${result.reset}/${result.found} refreshed; ${after} face(s) now stored.`);
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
