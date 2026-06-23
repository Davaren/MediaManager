import * as fs from 'fs';
import * as path from 'path';
import { initReadonlySqliteBackend, openReadonlyDatabase } from '../server/core/sqlite/readonlyDb';

const backupRoot =
  process.argv[2] ??
  'D:\\Documents\\iTunes Historical Backups\\Tammara\\Backup\\00008030-0010241E0C61802E';

function resolveIosBlobPath(root: string, fileID: string): string | null {
  const mddata = path.join(root, `${fileID}.mddata`);
  if (fs.existsSync(mddata)) return mddata;
  const nested = path.join(root, fileID.substring(0, 2), fileID);
  if (fs.existsSync(nested)) return nested;
  const flat = path.join(root, fileID);
  if (fs.existsSync(flat)) return flat;
  return null;
}

async function main(): Promise<void> {
  const manifestDb = path.join(backupRoot, 'Manifest.db');
  if (!fs.existsSync(manifestDb)) {
    console.error('Manifest.db not found at', manifestDb);
    process.exit(1);
  }

  await initReadonlySqliteBackend();
  const db = openReadonlyDatabase(manifestDb);

  const smsPatterns = ['%SMS%', '%sms%', '%Messages%', '%messages%', '%iMessage%'];
  console.log('=== SMS / Messages related files in Manifest.db ===\n');

  for (const pattern of smsPatterns) {
    const rows = db
      .prepare(
        `SELECT fileID, domain, relativePath, flags
         FROM Files
         WHERE relativePath LIKE ?
         ORDER BY relativePath
         LIMIT 100`,
      )
      .all(pattern) as {
      fileID: string;
      domain: string;
      relativePath: string;
      flags: number;
    }[];

    if (rows.length === 0) continue;
    console.log(`-- LIKE ${pattern} (${rows.length} rows) --`);
    for (const row of rows) {
      const blob = resolveIosBlobPath(backupRoot, row.fileID);
      const onDisk = blob ? 'YES' : 'NO';
      console.log(
        `[${onDisk}] ${row.domain} :: ${row.relativePath} :: ${row.fileID.slice(0, 12)}… flags=${row.flags}`,
      );
    }
    console.log();
  }

  const exact = db
    .prepare(
      `SELECT fileID, domain, relativePath, flags FROM Files
       WHERE relativePath = 'Library/SMS/sms.db' OR relativePath LIKE '%/sms.db'`,
    )
    .all() as { fileID: string; domain: string; relativePath: string; flags: number }[];

  console.log('=== Exact sms.db candidates ===');
  for (const row of exact) {
    const blob = resolveIosBlobPath(backupRoot, row.fileID);
    console.log(
      `[${blob ? 'ON DISK' : 'MISSING'}] ${row.domain} :: ${row.relativePath} :: ${row.fileID}`,
    );
  }

  const totalFiles = db.prepare('SELECT COUNT(*) AS c FROM Files').get() as { c: number };
  const onDiskCount = (db.prepare('SELECT fileID FROM Files').all() as { fileID: string }[]).filter(
    (r) => resolveIosBlobPath(backupRoot, r.fileID),
  ).length;

  console.log(`\n=== Summary ===`);
  console.log(`Manifest entries: ${totalFiles.c}`);
  console.log(`Blobs present on disk: ${onDiskCount}`);
  console.log(`Blobs missing: ${totalFiles.c - onDiskCount}`);

  db.close();
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
