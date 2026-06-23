import * as fs from 'fs';
import * as path from 'path';
import type { ReadonlyDb } from '../../sqlite/readonlyDb';
import { resolveIosBlobPath } from './manifest';

export interface IosBackupBlobCoverage {
  manifestFileCount: number;
  onDiskBlobCount: number;
  /** 0–1 ratio of manifest entries with a local blob file. */
  completenessRatio: number;
}

/** Count hashed backup blobs under `{backupRoot}/{aa}/{fileID}` (fast, no DB). */
export function countOnDiskIosBackupBlobs(backupRoot: string): number {
  let count = 0;
  let entries: string[];
  try {
    entries = fs.readdirSync(backupRoot);
  } catch {
    return 0;
  }

  for (const name of entries) {
    if (!/^[0-9a-f]{2}$/i.test(name)) continue;
    try {
      count += fs.readdirSync(path.join(backupRoot, name)).length;
    } catch {
      // ignore unreadable shard dir
    }
  }
  return count;
}

export function assessIosBackupBlobCoverageFromDb(
  backupRoot: string,
  manifestDb: ReadonlyDb,
): IosBackupBlobCoverage {
  const manifestFileCount = (
    manifestDb.prepare('SELECT COUNT(*) AS c FROM Files').get() as { c: number }
  ).c;

  let onDiskBlobCount = 0;
  const rows = manifestDb.prepare('SELECT fileID FROM Files').all() as { fileID: string }[];
  for (const row of rows) {
    if (resolveIosBlobPath(backupRoot, row.fileID)) onDiskBlobCount++;
  }

  return {
    manifestFileCount,
    onDiskBlobCount,
    completenessRatio: manifestFileCount > 0 ? onDiskBlobCount / manifestFileCount : 1,
  };
}

/** Fast estimate using shard dir counts (matches full scan for standard iTunes layout). */
export function estimateIosBackupBlobCoverage(
  backupRoot: string,
  manifestDb: ReadonlyDb,
): IosBackupBlobCoverage {
  const manifestFileCount = (
    manifestDb.prepare('SELECT COUNT(*) AS c FROM Files').get() as { c: number }
  ).c;
  const onDiskBlobCount = countOnDiskIosBackupBlobs(backupRoot);
  return {
    manifestFileCount,
    onDiskBlobCount,
    completenessRatio: manifestFileCount > 0 ? onDiskBlobCount / manifestFileCount : 1,
  };
}

export function formatIosBackupIncompleteHint(coverage: IosBackupBlobCoverage): string {
  if (coverage.completenessRatio >= 0.95) return '';
  const pct = Math.round(coverage.completenessRatio * 100);
  return (
    `This backup folder appears partially synced: about ${coverage.onDiskBlobCount.toLocaleString()} of ` +
    `${coverage.manifestFileCount.toLocaleString()} manifest files (${pct}%) are present locally.`
  );
}
