import fs from 'fs';
import path from 'path';

export function resolveWorkerPath(relativeSegments: string[]): string | null {
  const fileName = relativeSegments[relativeSegments.length - 1]!;
  const candidates = [
    path.join(__dirname, ...relativeSegments),
    path.join(__dirname, '..', 'server', 'core', ...relativeSegments),
    path.join(__dirname, 'server', 'core', ...relativeSegments),
    path.join(__dirname, fileName),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}
