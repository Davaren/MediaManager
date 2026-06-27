import * as crypto from 'crypto';
import type { Person } from '../../../src/shared/types';
import { getLibraryDb, scheduleLibraryFlush, flushLibraryDb } from './libraryDb';
import { blobToEmbedding } from './embeddingCodec';
import { getFacesStore } from '../ai/facesStore';

const PLACEHOLDER_NAME_RE = /^Person (\d+)$/;

function rowToPerson(row: Record<string, unknown>): Person {
  const person: Person = {
    id: String(row.id),
    name: String(row.name),
    createdAt: Number(row.created_at),
  };
  if (row.is_placeholder) person.isPlaceholder = true;
  if (row.representative_face_id) person.representativeFaceId = String(row.representative_face_id);
  if (row.external_person_id) person.externalPersonId = String(row.external_person_id);
  if (row.external_provider) person.externalProvider = String(row.external_provider) as Person['externalProvider'];
  if (row.avatar_crop_x != null && row.avatar_crop_y != null && row.avatar_crop_w != null && row.avatar_crop_h != null) {
    person.avatarCropBox = {
      x: Number(row.avatar_crop_x),
      y: Number(row.avatar_crop_y),
      w: Number(row.avatar_crop_w),
      h: Number(row.avatar_crop_h),
    };
  }
  const avatarBlob = row.avatar_embedding as Buffer | undefined;
  if (avatarBlob?.length) {
    person.avatarEmbedding = blobToEmbedding(avatarBlob);
    if (row.avatar_embedding_version != null) {
      person.avatarEmbeddingVersion = Number(row.avatar_embedding_version);
    }
  }
  return person;
}

const PERSON_LIST_SELECT = `
  SELECT p.id, p.name, p.created_at, p.is_placeholder, p.representative_face_id,
         p.external_person_id, p.external_provider,
         p.avatar_crop_x, p.avatar_crop_y, p.avatar_crop_w, p.avatar_crop_h
  FROM people p`;

const PERSON_SELECT = `
  SELECT p.*, f.embedding AS avatar_embedding, f.embedding_version AS avatar_embedding_version
  FROM people p
  LEFT JOIN faces f ON f.id = p.representative_face_id`;

export type PersonStoreUpdatePatch = Partial<
  Pick<
    Person,
    | 'name'
    | 'representativeFaceId'
    | 'isPlaceholder'
    | 'externalPersonId'
    | 'externalProvider'
    | 'avatarEmbedding'
    | 'avatarEmbeddingVersion'
  >
> & {
  avatarCropBox?: import('../../../src/shared/types').FaceBox | null;
};

export class PeopleStoreSqlite {
  get(id: string): Person | null {
    const row = getLibraryDb().prepare(`${PERSON_SELECT} WHERE p.id = ?`).get(id);
    return row ? rowToPerson(row as Record<string, unknown>) : null;
  }

  getAll(): Person[] {
    const rows = getLibraryDb()
      .prepare(`${PERSON_LIST_SELECT} ORDER BY p.name`)
      .all() as Array<Record<string, unknown>>;
    return rows.map(rowToPerson);
  }

  getPlaceholders(): Person[] {
    const rows = getLibraryDb()
      .prepare(`${PERSON_LIST_SELECT} WHERE p.is_placeholder = 1 ORDER BY p.name`)
      .all() as Array<Record<string, unknown>>;
    return rows.map(rowToPerson);
  }

  countPlaceholders(): number {
    const row = getLibraryDb()
      .prepare('SELECT COUNT(*) AS c FROM people WHERE is_placeholder = 1')
      .get() as { c: number };
    return Number(row.c);
  }

  private nextPlaceholderName(): string {
    const used = new Set<number>();
    for (const person of this.getAll()) {
      const match = PLACEHOLDER_NAME_RE.exec(person.name);
      if (match) used.add(parseInt(match[1], 10));
    }
    let n = 1;
    while (used.has(n)) n++;
    return `Person ${n}`;
  }

  private savePerson(person: Person): void {
    getLibraryDb()
      .prepare(
        `INSERT INTO people (id, name, created_at, is_placeholder, representative_face_id,
          external_person_id, external_provider,
          avatar_crop_x, avatar_crop_y, avatar_crop_w, avatar_crop_h)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           is_placeholder = excluded.is_placeholder,
           representative_face_id = excluded.representative_face_id,
           external_person_id = excluded.external_person_id,
           external_provider = excluded.external_provider,
           avatar_crop_x = excluded.avatar_crop_x,
           avatar_crop_y = excluded.avatar_crop_y,
           avatar_crop_w = excluded.avatar_crop_w,
           avatar_crop_h = excluded.avatar_crop_h`,
      )
      .run(
        person.id,
        person.name,
        person.createdAt,
        person.isPlaceholder ? 1 : 0,
        person.representativeFaceId ?? null,
        person.externalPersonId ?? null,
        person.externalProvider ?? null,
        person.avatarCropBox?.x ?? null,
        person.avatarCropBox?.y ?? null,
        person.avatarCropBox?.w ?? null,
        person.avatarCropBox?.h ?? null,
      );
    scheduleLibraryFlush();
  }

  create(name: string, representativeFaceId?: string): Person {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Person name is required.');
    const person: Person = {
      id: crypto.randomUUID(),
      name: trimmed,
      createdAt: Date.now(),
      ...(representativeFaceId ? { representativeFaceId } : {}),
    };
    this.savePerson(person);
    return person;
  }

  createPlaceholder(representativeFaceId?: string): Person {
    const person: Person = {
      id: crypto.randomUUID(),
      name: this.nextPlaceholderName(),
      createdAt: Date.now(),
      isPlaceholder: true,
      ...(representativeFaceId ? { representativeFaceId } : {}),
    };
    this.savePerson(person);
    return person;
  }

  update(
    id: string,
    patch: PersonStoreUpdatePatch,
  ): Person {
    const person = this.get(id);
    if (!person) throw new Error('Person not found.');
    if (patch.name !== undefined) {
      const trimmed = patch.name.trim();
      if (!trimmed) throw new Error('Person name is required.');
      person.name = trimmed;
    }
    if (patch.representativeFaceId !== undefined) {
      person.representativeFaceId = patch.representativeFaceId;
    }
    if (patch.isPlaceholder !== undefined) {
      if (patch.isPlaceholder) person.isPlaceholder = true;
      else delete person.isPlaceholder;
    }
    if (patch.externalPersonId !== undefined) person.externalPersonId = patch.externalPersonId;
    if (patch.externalProvider !== undefined) person.externalProvider = patch.externalProvider;
    if (patch.avatarCropBox !== undefined) {
      if (patch.avatarCropBox === null) delete person.avatarCropBox;
      else person.avatarCropBox = patch.avatarCropBox;
    }
    if (patch.avatarEmbedding !== undefined || patch.avatarEmbeddingVersion !== undefined) {
      const repFaceId = person.representativeFaceId;
      if (repFaceId) {
        const facePatch: Partial<
          Pick<import('../../../src/shared/types').FaceRecord, 'embedding' | 'embeddingVersion'>
        > = {};
        if (patch.avatarEmbedding !== undefined) facePatch.embedding = patch.avatarEmbedding;
        if (patch.avatarEmbeddingVersion !== undefined) {
          facePatch.embeddingVersion = patch.avatarEmbeddingVersion;
        }
        getFacesStore().updateFace(repFaceId, facePatch);
      }
    }
    this.savePerson(person);
    return person;
  }

  confirmPlaceholder(id: string): Person {
    return this.update(id, { isPlaceholder: false });
  }

  delete(id: string): void {
    getLibraryDb().prepare('DELETE FROM people WHERE id = ?').run(id);
    scheduleLibraryFlush();
  }

  merge(sourceId: string, targetId: string): Person {
    const source = this.get(sourceId);
    const target = this.get(targetId);
    if (!source || !target) throw new Error('Person not found.');
    this.delete(sourceId);
    if (source.isPlaceholder || target.isPlaceholder) delete target.isPlaceholder;
    this.savePerson(target);
    return target;
  }

  async flush(): Promise<void> {
    flushLibraryDb();
  }
}
