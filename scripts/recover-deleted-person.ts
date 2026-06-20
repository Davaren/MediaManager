import * as fs from 'fs';
import * as path from 'path';
import { configurePaths } from '../server/core/paths';
import { MediaManagerContext } from '../server/core/context';
import { getPeopleStore } from '../server/core/ai/peopleStore';
import { getFacesStore } from '../server/core/ai/facesStore';
import { getLibraryDb, flushLibraryDb } from '../server/core/library/libraryDb';
import { initWritableSqliteBackend } from '../server/core/sqlite/writableDb';
import { persistPersonAvatarFromRepresentativeFace } from '../server/core/ai/personAvatar';
import type { Person } from '../src/shared/types';

const userDataDir =
  process.env.MEDIA_MANAGER_DATA_DIR ??
  path.join(process.env.APPDATA ?? '', 'media-manager');
configurePaths({ userDataDir });

function readJsonPeople(): Record<string, Person> {
  const file = path.join(userDataDir, 'people.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { people?: Record<string, Person> };
  return data.people ?? {};
}

function findPersonInJson(query: string): Person | null {
  const q = query.trim().toLowerCase();
  const matches = Object.values(readJsonPeople()).filter((p) => p.name.toLowerCase().includes(q));
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    console.error(
      `Multiple people.json matches — be more specific:\n${matches.map((p) => `- ${p.name} (${p.id})`).join('\n')}`,
    );
    process.exit(1);
  }
  return matches[0]!;
}

function backupFacesJsonFaceIds(personId: string): string[] {
  const dir = userDataDir;
  const backups = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('faces.json.bak-'))
    .map((f) => path.join(dir, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  const ids = new Set<string>();
  for (const file of backups) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        faces?: Record<string, { personId?: string }>;
      };
      for (const [faceId, face] of Object.entries(data.faces ?? {})) {
        if (face.personId === personId) ids.add(faceId);
      }
    } catch {
      // skip corrupt backup
    }
  }
  return [...ids];
}

function restorePersonRecord(person: Person): void {
  getLibraryDb()
    .prepare(
      `INSERT INTO people (id, name, created_at, is_placeholder, representative_face_id,
        external_person_id, external_provider)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         representative_face_id = excluded.representative_face_id`,
    )
    .run(
      person.id,
      person.name,
      person.createdAt,
      person.isPlaceholder ? 1 : 0,
      person.representativeFaceId ?? null,
      person.externalPersonId ?? null,
      person.externalProvider ?? null,
    );
}

async function main(): Promise<void> {
  await initWritableSqliteBackend();

  const args = process.argv.slice(2).filter((a) => a !== '--dry-run');
  const query = args.join(' ').trim() || 'Darren Downtain';
  const dryRun = process.argv.includes('--dry-run');

  const person = findPersonInJson(query);
  if (!person) {
    console.error(`No person named "${query}" found in people.json`);
    process.exit(1);
  }

  const peopleStore = getPeopleStore();
  if (peopleStore.get(person.id)) {
    console.log(`${person.name} already exists in the library database (${person.id}).`);
    return;
  }

  const facesStore = getFacesStore();
  const backupFaceIds = backupFacesJsonFaceIds(person.id);
  const existingBackupFaces = backupFaceIds.filter((id) => facesStore.get(id));
  const repFaceOk =
    person.representativeFaceId && facesStore.get(person.representativeFaceId)
      ? person.representativeFaceId
      : existingBackupFaces[0];

  console.log(`Recovering ${person.name} (${person.id})`);
  console.log(`- faces.json backups list ${backupFaceIds.length} face(s), ${existingBackupFaces.length} still in library`);
  console.log(`- representative face: ${repFaceOk ?? '(none)'}`);

  if (dryRun) {
    console.log('Dry run — no changes made.');
    return;
  }

  const dbPath = path.join(userDataDir, 'library.db');
  const backupPath = `${dbPath}.recover-backup-${Date.now()}`;
  fs.copyFileSync(dbPath, backupPath);
  console.log(`Backed up library.db to ${path.basename(backupPath)}`);

  restorePersonRecord({ ...person, representativeFaceId: repFaceOk });

  const assignIds = new Set(existingBackupFaces);
  if (repFaceOk) assignIds.add(repFaceOk);

  let assigned = 0;
  if (assignIds.size > 0) {
    const { faces } = facesStore.assignPersonBatch([...assignIds], person.id);
    assigned += faces.length;
  }

  if (repFaceOk) {
    peopleStore.update(person.id, { representativeFaceId: repFaceOk });
    persistPersonAvatarFromRepresentativeFace(person.id, repFaceOk);
  }

  const ctx = new MediaManagerContext();
  const auto = await ctx.runAutoAssignPass();
  assigned += auto.assigned;

  flushLibraryDb();
  ctx.flush();

  const restored = peopleStore.get(person.id);
  const faceCount = facesStore.getByPerson(person.id).length;
  console.log(
    `Done. Restored ${restored?.name} with ${faceCount} assigned face(s)` +
      ` (${assigned} assignment(s) applied this run, auto-assign scanned ${auto.scanned}).`,
  );
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
