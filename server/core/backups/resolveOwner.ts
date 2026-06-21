import type { ManagedLocation, PhoneContact } from '../../../src/shared/types';
import { openReadonlyDatabase } from '../sqlite/readonlyDb';
import { columnExists, tableExists } from './handlers/phone/dbUtils';
import {
  buildContactNameIndex,
  resolveHandleToName,
} from './phone/contactLookup';
import { getBackupSession } from './session';
import type { BackupSession } from './types';
import {
  buildOwnerResolutionPatch,
  type OwnerResolutionPatch,
} from './ownerResolutionPatch';
import { getOrCreatePhoneBackupRepository } from './repositories/factory';
import type { PhotoIndex } from './store';

const DEVICE_NAME_OWNER = /^(.+?)'s\s+(iPhone|iPad|iPod touch)\s*$/i;

export function resolveOwnerFromIosPlist(plist: Record<string, unknown>): {
  ownerName?: string;
  ownerPhone?: string;
} {
  const displayName = plist['Display Name'];
  const ownerName =
    typeof displayName === 'string' && displayName.trim() ? displayName.trim() : undefined;
  const phoneRaw = plist['Phone Number'];
  const ownerPhone =
    typeof phoneRaw === 'string' && phoneRaw.trim() ? phoneRaw.trim() : undefined;
  return { ownerName, ownerPhone };
}

export function resolveOwnerFromDeviceName(deviceName: string): string | undefined {
  const match = deviceName.trim().match(DEVICE_NAME_OWNER);
  return match?.[1]?.trim() || undefined;
}

export function resolveOwnerFromContacts(
  ownerPhone: string | undefined,
  contacts: PhoneContact[],
): string | undefined {
  if (!ownerPhone?.trim() || contacts.length === 0) return undefined;
  const index = buildContactNameIndex(contacts);
  return resolveHandleToName(ownerPhone, index);
}

function readIosMeContactName(dbPath: string): string | undefined {
  let db;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return undefined;
  }
  try {
    if (tableExists(db, 'ZABCDRECORD') && columnExists(db, 'ZABCDRECORD', 'ZME')) {
      const row = db
        .prepare(
          `SELECT ZFIRSTNAME AS firstName, ZLASTNAME AS lastName
           FROM ZABCDRECORD WHERE ZME = 1 LIMIT 1`,
        )
        .get() as { firstName?: string; lastName?: string } | undefined;
      if (row) {
        const name = `${row.firstName ?? ''} ${row.lastName ?? ''}`.trim();
        if (name) return name;
      }
    }
    return undefined;
  } finally {
    db.close();
  }
}

function readAndroidProfileName(dbPath: string): string | undefined {
  let db;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return undefined;
  }
  try {
    if (tableExists(db, 'profile')) {
      const row = db
        .prepare('SELECT display_name AS name FROM profile LIMIT 1')
        .get() as { name?: string } | undefined;
      if (row?.name?.trim()) return row.name.trim();
    }
    return undefined;
  } finally {
    db.close();
  }
}

function readMeContactName(dbPath: string, kind: ManagedLocation['kind']): string | undefined {
  if (kind === 'android-backup') return readAndroidProfileName(dbPath);
  if (kind === 'ios-backup') return readIosMeContactName(dbPath);
  return undefined;
}

export async function resolveBackupOwner(
  location: ManagedLocation,
  session: BackupSession | undefined,
  index: PhotoIndex,
): Promise<string | undefined> {
  if (location.backupMeta?.ownerName?.trim()) {
    return location.backupMeta.ownerName.trim();
  }

  if (!session) return undefined;

  const repo = getOrCreatePhoneBackupRepository(location, index);
  let contactsPath: string | null = null;
  try {
    contactsPath = await repo.resolveDbPath('contacts');
  } catch {
    contactsPath = null;
  }

  if (contactsPath) {
    const meName = readMeContactName(contactsPath, location.kind);
    if (meName) return meName;

    const contacts = await repo.listContacts();
    const fromPhone = resolveOwnerFromContacts(location.backupMeta?.ownerPhone, contacts);
    if (fromPhone) return fromPhone;
  }

  if (location.backupMeta?.deviceName) {
    const fromDevice = resolveOwnerFromDeviceName(location.backupMeta.deviceName);
    if (fromDevice) return fromDevice;
  }

  return undefined;
}

export async function applyBackupOwnerResolution(
  location: ManagedLocation,
  index: PhotoIndex,
): Promise<OwnerResolutionPatch> {
  const session = getBackupSession(location.id);
  const ownerName = await resolveBackupOwner(location, session, index);
  return buildOwnerResolutionPatch(location, ownerName);
}
