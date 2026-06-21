import { initLibraryStore, resetLibraryInitForTests } from '../library/init';
import { resetLibraryDbForTests } from '../library/libraryDb';
import { PeopleStoreSqlite } from '../library/peopleStoreSqlite';

export type PeopleStore = PeopleStoreSqlite;

let shared: PeopleStoreSqlite | null = null;

export function getPeopleStore(): PeopleStoreSqlite {
  initLibraryStore();
  if (!shared) shared = new PeopleStoreSqlite();
  return shared;
}

export function countPlaceholders(): number {
  return getPeopleStore().countPlaceholders();
}

export function resetPeopleStoreForTests(): void {
  shared = null;
  resetLibraryDbForTests();
  resetLibraryInitForTests();
}
