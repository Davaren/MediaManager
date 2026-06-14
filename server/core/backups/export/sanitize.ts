import * as fs from 'fs';
import * as path from 'path';

const INVALID_CHARS = /[<>:"/\\|?*\x00-\x1f]/g;

export function sanitizePathSegment(name: string): string {
  const trimmed = name.replace(INVALID_CHARS, '_').trim();
  return trimmed || 'untitled';
}

export function uniqueFilePath(parentDir: string, fileName: string): string {
  const safe = sanitizePathSegment(fileName);
  let candidate = path.join(parentDir, safe);
  if (!fs.existsSync(candidate)) return candidate;
  const ext = path.extname(safe);
  const base = path.basename(safe, ext);
  for (let i = 1; i < 10_000; i++) {
    candidate = path.join(parentDir, `${base} (${i})${ext}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Could not find a unique name for ${safe}`);
}

export function uniqueDirPath(parentDir: string, dirName: string): string {
  const safe = sanitizePathSegment(dirName);
  let candidate = path.join(parentDir, safe);
  if (!fs.existsSync(candidate)) return candidate;
  for (let i = 1; i < 10_000; i++) {
    candidate = path.join(parentDir, `${safe} (${i})`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Could not find a unique name for ${safe}`);
}
