import type { PersonCharacterSheetManifest } from '../../../src/shared/characterSheet';
import { readManifest, manifestPath } from './characterSheetStorage';
import { getLibraryDb } from '../library/libraryDb';
import * as fs from 'fs';

const TABLE = 'character_sheet_manifests';

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmp = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

export function ensureCharacterSheetManifestsTable(): void {
  const db = getLibraryDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${TABLE} (
      person_id TEXT PRIMARY KEY,
      manifest_json TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
  `);
}

export function pushCharacterSheetManifestToDb(manifest: PersonCharacterSheetManifest): void {
  ensureCharacterSheetManifestsTable();
  const db = getLibraryDb();
  db.prepare(
    `INSERT INTO ${TABLE} (person_id, manifest_json, revision, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(person_id) DO UPDATE SET
       manifest_json = excluded.manifest_json,
       revision = excluded.revision,
       updated_at = excluded.updated_at`,
  ).run(
    manifest.personId,
    JSON.stringify(manifest),
    manifest.revision ?? 0,
    Date.now(),
  );
}

export function pullCharacterSheetManifestFromDb(personId: string): PersonCharacterSheetManifest | null {
  ensureCharacterSheetManifestsTable();
  const db = getLibraryDb();
  const row = db
    .prepare(`SELECT manifest_json, revision FROM ${TABLE} WHERE person_id = ?`)
    .get(personId) as { manifest_json: string; revision: number } | undefined;
  if (!row) return null;

  const local = readManifest(personId);
  const remote = JSON.parse(row.manifest_json) as PersonCharacterSheetManifest;
  const localRev = local.revision ?? 0;
  const remoteRev = remote.revision ?? row.revision ?? 0;

  if (remoteRev > localRev) {
    writeJsonAtomic(manifestPath(personId), { ...remote, revision: remoteRev });
    return readManifest(personId);
  }
  return local;
}

export function deleteCharacterSheetManifestFromDb(personId: string): void {
  ensureCharacterSheetManifestsTable();
  getLibraryDb().prepare(`DELETE FROM ${TABLE} WHERE person_id = ?`).run(personId);
}
