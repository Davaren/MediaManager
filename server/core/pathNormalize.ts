import * as fs from 'fs';
import * as path from 'path';

const CASE_INSENSITIVE = process.platform === 'win32' || process.platform === 'darwin';

/** Normalize a filesystem path for stable comparison and photo IDs. */
export function normalizePathForCompare(filePath: string): string {
  let normalized = path.normalize(filePath);
  try {
    if (fs.existsSync(normalized)) {
      normalized = fs.realpathSync.native(normalized);
    }
  } catch {
    // Keep normalized path when realpath is unavailable.
  }
  if (CASE_INSENSITIVE) {
    normalized = normalized.toLowerCase();
  }
  return normalized;
}
