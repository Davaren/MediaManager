import * as crypto from 'crypto';
import type { Person, FaceBox } from '../../../src/shared/types';
import { readJson, userDataJsonFile, writeJsonAtomic } from './jsonStore';
import { useSqlitePeople } from '../library/storePlan';
import { initLibraryStore, resetLibraryInitForTests } from '../library/init';
import { resetLibraryDbForTests } from '../library/libraryDb';
import { PeopleStoreSqlite } from '../library/peopleStoreSqlite';

interface PeopleFile {
  people: Record<string, Person>;
}

const PLACEHOLDER_NAME_RE = /^Person (\d+)$/;

export class PeopleStore {
  private file = userDataJsonFile('people.json');
  private data: PeopleFile;

  constructor() {
    this.data = readJson(this.file, { people: {} });
  }

  get(id: string): Person | null {
    return this.data.people[id] ?? null;
  }

  getAll(): Person[] {
    return Object.values(this.data.people).sort((a, b) => a.name.localeCompare(b.name));
  }

  getPlaceholders(): Person[] {
    return this.getAll().filter((p) => p.isPlaceholder);
  }

  countPlaceholders(): number {
    return this.getAll().filter((p) => p.isPlaceholder).length;
  }

  private nextPlaceholderName(): string {
    const used = new Set<number>();
    for (const person of Object.values(this.data.people)) {
      const match = PLACEHOLDER_NAME_RE.exec(person.name);
      if (match) used.add(parseInt(match[1], 10));
    }
    let n = 1;
    while (used.has(n)) n++;
    return `Person ${n}`;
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
    this.data.people[person.id] = person;
    this.save();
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
    this.data.people[person.id] = person;
    this.save();
    return person;
  }

  update(
    id: string,
    patch: Partial<
      Pick<
        Person,
        | 'name'
        | 'representativeFaceId'
        | 'isPlaceholder'
        | 'externalPersonId'
        | 'externalProvider'
        | 'avatarEmbedding'
        | 'avatarEmbeddingVersion'
        | 'avatarCropBox'
      >
    > & { avatarCropBox?: FaceBox | null },
  ): Person {
    const person = this.data.people[id];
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
    if (patch.externalPersonId !== undefined) {
      person.externalPersonId = patch.externalPersonId;
    }
    if (patch.externalProvider !== undefined) {
      person.externalProvider = patch.externalProvider;
    }
    if (patch.avatarEmbedding !== undefined) {
      if (patch.avatarEmbedding.length === 0) {
        delete person.avatarEmbedding;
        delete person.avatarEmbeddingVersion;
      } else {
        person.avatarEmbedding = patch.avatarEmbedding;
      }
    }
    if (patch.avatarEmbeddingVersion !== undefined && patch.avatarEmbedding?.length !== 0) {
      person.avatarEmbeddingVersion = patch.avatarEmbeddingVersion;
    }
    if (patch.avatarCropBox !== undefined) {
      if (patch.avatarCropBox === null) delete person.avatarCropBox;
      else person.avatarCropBox = patch.avatarCropBox;
    }
    this.save();
    return person;
  }

  confirmPlaceholder(id: string): Person {
    return this.update(id, { isPlaceholder: false });
  }

  delete(id: string): void {
    delete this.data.people[id];
    this.save();
  }

  merge(sourceId: string, targetId: string): Person {
    const source = this.data.people[sourceId];
    const target = this.data.people[targetId];
    if (!source || !target) throw new Error('Person not found.');
    delete this.data.people[sourceId];
    if (source.isPlaceholder || target.isPlaceholder) {
      delete target.isPlaceholder;
    }
    this.save();
    return target;
  }

  private save(): void {
    writeJsonAtomic(this.file, this.data);
  }
}

let shared: PeopleStore | PeopleStoreSqlite | null = null;

export function getPeopleStore(): PeopleStore | PeopleStoreSqlite {
  if (useSqlitePeople()) {
    initLibraryStore();
    if (!shared || !(shared instanceof PeopleStoreSqlite)) {
      shared = new PeopleStoreSqlite();
    }
    return shared;
  }
  if (!shared || shared instanceof PeopleStoreSqlite) {
    shared = new PeopleStore();
  }
  return shared;
}

export function countPlaceholders(): number {
  return getPeopleStore().countPlaceholders();
}

/** Test-only: reset singleton so configurePaths takes effect. */
export function resetPeopleStoreForTests(): void {
  shared = null;
  resetLibraryDbForTests();
  resetLibraryInitForTests();
}
