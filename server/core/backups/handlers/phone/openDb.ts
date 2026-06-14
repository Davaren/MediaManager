import type { ReadonlyDb } from '../../../sqlite/readonlyDb';
import { openReadonlyDatabase } from '../../../sqlite/readonlyDb';
import type { BackupHandlerId } from '../types';
import type { PhoneDb } from './dbUtils';

export function openPhoneDb(_handlerId: BackupHandlerId, dbPath: string): PhoneDb | null {
  try {
    return openReadonlyDatabase(dbPath);
  } catch {
    return null;
  }
}

export function closePhoneDb(db: PhoneDb): void {
  db.close();
}

export type { ReadonlyDb };
