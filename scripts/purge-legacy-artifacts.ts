import * as fs from 'fs';
import * as path from 'path';
import {
  LEGACY_FLAT_ARTIFACT_DIR_NAMES,
  libraryArtifactsRoot,
} from '../server/core/artifacts/paths';
import { purgeLegacyFlatArtifactDirs } from '../server/core/artifacts/purge';
import { configurePaths, getDefaultUserDataDir } from '../server/core/paths';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function dirSize(dir: string): number {
  let bytes = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) bytes += dirSize(full);
      else if (entry.isFile()) bytes += fs.statSync(full).size;
    }
  } catch {}
  return bytes;
}

async function main(): Promise<void> {
  const userDataDir = getDefaultUserDataDir();
  configurePaths({ userDataDir });

  console.log(`User data: ${userDataDir}`);
  console.log(`Library artifacts: ${libraryArtifactsRoot()}`);
  console.log('');

  let totalBefore = 0;
  for (const name of LEGACY_FLAT_ARTIFACT_DIR_NAMES) {
    const dir = path.join(userDataDir, name);
    if (!fs.existsSync(dir)) {
      console.log(`  ${name}: (not present)`);
      continue;
    }
    const bytes = dirSize(dir);
    totalBefore += bytes;
    console.log(`  ${name}: ${formatBytes(bytes)}`);
  }

  if (totalBefore === 0) {
    console.log('\nNo legacy flat artifact directories to remove.');
    return;
  }

  console.log(`\nTotal legacy cache: ${formatBytes(totalBefore)}`);
  purgeLegacyFlatArtifactDirs();
  console.log('Removed legacy flat artifact directories.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
