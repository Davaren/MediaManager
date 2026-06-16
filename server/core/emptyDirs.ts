import * as fs from 'fs';
import * as path from 'path';

/** OS metadata files that do not keep a folder from being treated as empty. */
const IGNORABLE_DIR_ENTRIES = new Set([
  'desktop.ini',
  'thumbs.db',
  '.ds_store',
]);

async function isDirectoryEntry(parent: string, name: string): Promise<boolean> {
  try {
    const stat = await fs.promises.lstat(path.join(parent, name));
    return stat.isDirectory();
  } catch {
    return false;
  }
}

/** True when the directory has no files and no non-empty subdirectories. */
async function isDirectoryEmpty(dir: string): Promise<boolean> {
  let names: string[];
  try {
    names = await fs.promises.readdir(dir);
  } catch {
    return false;
  }
  if (names.length === 0) return true;

  for (const name of names) {
    if (IGNORABLE_DIR_ENTRIES.has(name.toLowerCase())) continue;
    return false;
  }
  return true;
}

/** Recursively collect every directory under root (not root itself). */
async function collectDirectories(root: string, dirs: string[]): Promise<void> {
  let names: string[];
  try {
    names = await fs.promises.readdir(root);
  } catch {
    return;
  }
  for (const name of names) {
    if (!(await isDirectoryEntry(root, name))) continue;
    const full = path.join(root, name);
    dirs.push(full);
    await collectDirectories(full, dirs);
  }
}

function directoryDepth(dir: string): number {
  return dir.split(path.sep).filter(Boolean).length;
}

/** One bottom-up pass: deepest empty directories first, never removes root. */
async function removeEmptyDirsOnce(root: string): Promise<number> {
  const dirs: string[] = [];
  await collectDirectories(root, dirs);
  dirs.sort((a, b) => directoryDepth(b) - directoryDepth(a));

  let removed = 0;
  for (const dir of dirs) {
    try {
      if (!(await isDirectoryEmpty(dir))) continue;
      await fs.promises.rm(dir, { recursive: true, force: true });
      removed++;
    } catch {}
  }
  return removed;
}

/** Removes empty directories under root (recursive, bottom-up), never root itself. */
export async function removeEmptyDirs(root: string): Promise<number> {
  let total = 0;
  for (;;) {
    const removed = await removeEmptyDirsOnce(root);
    total += removed;
    if (removed === 0) break;
  }
  return total;
}
