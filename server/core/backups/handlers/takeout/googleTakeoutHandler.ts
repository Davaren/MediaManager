import * as fs from 'fs';
import * as path from 'path';
import type {
  ManagedLocation,
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneCategory,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
  PhotoRecord,
} from '../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import type { ScanProgress } from '../../../../src/shared/types';
import type { ScanLocationOptions } from '../../../scanner';
import type { BackupSession, DetectedLocation } from '../../types';
import { computeBackupLocationLabels } from '../../backupLocationLabel';
import { getBackupSession, ensureBackupCacheDir } from '../../session';
import type { BackupHandler } from '../types';
import { parseIcsFile, parseKeepJson, parseMboxHeaders, parseVcardFile } from './parsers';

export interface TakeoutSession {
  type: 'takeout';
  handlerId: 'google-takeout';
  takeoutRoot: string;
}

function findTakeoutRoot(resolved: string): string | null {
  const base = path.basename(resolved).toLowerCase();
  if (base === 'takeout') return resolved;
  const nested = path.join(resolved, 'Takeout');
  if (fs.existsSync(nested) && fs.statSync(nested).isDirectory()) return nested;
  const markers = ['Mail', 'Contacts', 'Calendar', 'Keep'];
  try {
    if (fs.statSync(resolved).isDirectory()) {
      const entries = fs.readdirSync(resolved);
      if (markers.filter((m) => entries.some((e) => e.toLowerCase() === m.toLowerCase())).length >= 2) {
        return resolved;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function walkFiles(dir: string, ext: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.toLowerCase().endsWith(ext)) out.push(full);
    }
  };
  walk(dir);
  return out;
}

function readDirTextFiles(
  dir: string,
  ext: string,
  parser: (c: string) => PhoneContact[],
): PhoneContact[];
function readDirTextFiles(
  dir: string,
  ext: string,
  parser: (c: string) => PhoneCalendarEvent[],
): PhoneCalendarEvent[];
function readDirTextFiles(
  dir: string,
  ext: string,
  parser: (c: string) => PhoneContact[] | PhoneCalendarEvent[],
): PhoneContact[] | PhoneCalendarEvent[] {
  if (!fs.existsSync(dir)) return [];
  const results: Array<PhoneContact | PhoneCalendarEvent> = [];
  for (const file of walkFiles(dir, ext)) {
    try {
      results.push(...parser(fs.readFileSync(file, 'utf8')));
    } catch {
      // skip unreadable
    }
  }
  return results as PhoneContact[] | PhoneCalendarEvent[];
}

export const googleTakeoutHandler: BackupHandler = {
  id: 'google-takeout',
  kind: 'takeout-backup',

  detect(inputPath: string): DetectedLocation | null {
    const resolved = path.resolve(inputPath);
    const root = findTakeoutRoot(resolved);
    if (!root) return null;
    const { label, autoLabel } = computeBackupLocationLabels({
      kind: 'takeout-backup',
      path: root,
    });
    return {
      kind: 'takeout-backup',
      handlerId: 'google-takeout',
      path: root,
      encrypted: false,
      label: label || 'Google Takeout',
      autoLabel,
    };
  },

  async initSession(takeoutRoot, locationId): Promise<TakeoutSession> {
    ensureBackupCacheDir(locationId);
    return { type: 'takeout', handlerId: 'google-takeout', takeoutRoot };
  },

  async unlockSession(takeoutRoot, locationId): Promise<TakeoutSession> {
    return this.initSession(takeoutRoot, locationId);
  },

  async ensureSession(location: ManagedLocation): Promise<BackupSession> {
    const existing = getBackupSession(location.id) as TakeoutSession | undefined;
    if (existing) return existing;
    return { type: 'takeout', handlerId: 'google-takeout', takeoutRoot: location.path };
  },

  async scan(
    _location: ManagedLocation,
    _index: PhotoIndex,
    onProgress: (p: ScanProgress) => void,
    _options?: ScanLocationOptions,
  ): Promise<void> {
    onProgress({ phase: 'scanning', processed: 0, found: 0, currentFolder: 'Google Takeout' });
    onProgress({ phase: 'done', processed: 0, found: 0 });
  },

  async resolvePhotoPath(photo: PhotoRecord): Promise<string> {
    if (fs.existsSync(photo.path)) return photo.path;
    throw new Error('Takeout photo not found');
  },

  resolvePhoneDb(location, key) {
    const session = getBackupSession(location.id) as TakeoutSession | undefined;
    if (!session) return Promise.resolve(null);
    const sub: Partial<Record<string, string>> = {
      contacts: path.join(session.takeoutRoot, 'Contacts'),
      calendar: path.join(session.takeoutRoot, 'Calendar'),
      mail: path.join(session.takeoutRoot, 'Mail'),
      notes: path.join(session.takeoutRoot, 'Keep'),
    };
    const p = sub[key];
    return Promise.resolve(p && fs.existsSync(p) ? p : null);
  },

  availablePhoneCategories(paths): PhoneCategory[] {
    const cats: PhoneCategory[] = [];
    if (paths.contacts) cats.push('contacts');
    if (paths.calendar) cats.push('calendar');
    if (paths.notes) cats.push('notes');
    if (paths.mail) cats.push('mail');
    return cats;
  },

  readChats(): PhoneChatSummary[] {
    return [];
  },
  readMessages(_dbPath: string, _query: PhoneMessagesQuery): PhoneMessagesResult {
    return { messages: [], hasMore: false };
  },
  readContacts(dbPath: string, search?: string): PhoneContact[] {
    let contacts = readDirTextFiles(dbPath, '.vcf', parseVcardFile);
    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      contacts = contacts.filter(
        (c) =>
          c.displayName.toLowerCase().includes(q) ||
          (c.organization ?? '').toLowerCase().includes(q) ||
          (c.phones ?? []).some((p) => p.toLowerCase().includes(q)),
      );
    }
    return contacts;
  },
  readCalendar(dbPath: string, query: PhoneCalendarQuery): PhoneCalendarEvent[] {
    let events = readDirTextFiles(dbPath, '.ics', parseIcsFile);
    if (query.startMs !== undefined) {
      events = events.filter((e) => e.startMs >= query.startMs!);
    }
    if (query.endMs !== undefined) {
      events = events.filter((e) => e.startMs <= query.endMs!);
    }
    return events.slice(0, 500);
  },
  readNotes(dbPath: string, search?: string): PhoneNote[] {
    let notes: PhoneNote[] = [];
    for (const file of walkFiles(dbPath, '.json')) {
      try {
        notes.push(...parseKeepJson(fs.readFileSync(file, 'utf8')));
      } catch {
        // skip
      }
    }
    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      notes = notes.filter(
        (n) =>
          n.title.toLowerCase().includes(q) || (n.body ?? '').toLowerCase().includes(q),
      );
    }
    return notes.slice(0, 500);
  },
  readMail(dbPath: string, search?: string): PhoneEmail[] {
    let emails: PhoneEmail[] = [];
    for (const file of walkFiles(dbPath, '.mbox')) {
      try {
        emails.push(...parseMboxHeaders(fs.readFileSync(file, 'utf8')));
      } catch {
        // skip
      }
    }
    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      emails = emails.filter(
        (e) =>
          e.subject.toLowerCase().includes(q) ||
          (e.from ?? '').toLowerCase().includes(q) ||
          (e.preview ?? '').toLowerCase().includes(q),
      );
    }
    return emails.slice(0, 500);
  },
  discoverBrowserHistoryDbs() {
    return Promise.resolve([]);
  },
  readBrowserHistory() {
    return [];
  },
  readCallHistory() {
    return [];
  },
  readVoicemail() {
    return [];
  },
};
