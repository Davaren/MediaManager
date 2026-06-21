import * as fs from 'fs';
import * as path from 'path';
import type {
  BackupHandlerId,
  ManagedLocation,
  PhoneBrowserCapabilities,
  PhoneBrowserHistoryEntry,
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneCallEntry,
  PhoneCategory,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
  PhonePlatformId,
  PhoneVoicemailEntry,
} from '../../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import type { TakeoutSession } from '../../handlers/takeout/googleTakeoutHandler';
import { parseIcsFile, parseKeepJson, parseMboxHeaders, parseVcardFile } from '../../handlers/takeout/parsers';
import type { PhoneDbKey } from '../../handlers/types';
import { getBackupSession } from '../../session';
import { detectPhoneSchemasForPaths } from '../../phone/platform';
import { PhoneDbPathCache } from '../cache/phoneDbPathCache';
import type { PhoneBackupContext, PhoneBackupRepository } from '../interfaces/phoneBackupRepository';
import { PhoneCategoryUnsupportedError } from '../phoneCategoryErrors';
import { buildDeviceInfo } from '../shared/capabilitiesHelpers';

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

const SUPPORTED_CATEGORIES: PhoneCategory[] = ['contacts', 'calendar', 'notes', 'mail'];

export class GoogleTakeoutRepository implements PhoneBackupRepository {
  readonly handlerId: BackupHandlerId = 'google-takeout';
  readonly platform: PhonePlatformId = 'ios';

  private readonly cache = new PhoneDbPathCache();

  constructor(
    readonly location: ManagedLocation,
    private readonly index: PhotoIndex,
  ) {}

  private getSession(): TakeoutSession | undefined {
    return getBackupSession(this.location.id) as TakeoutSession | undefined;
  }

  private assertSupported(category: PhoneCategory): void {
    if (!SUPPORTED_CATEGORIES.includes(category)) {
      throw new PhoneCategoryUnsupportedError(category);
    }
  }

  async getCapabilities(_ctx: PhoneBackupContext): Promise<PhoneBrowserCapabilities> {
    const cached = this.cache.getCapabilities();
    if (cached) return cached;

    const paths: Partial<Record<PhoneDbKey, string | null>> = {};
    for (const key of ['contacts', 'calendar', 'notes', 'mail'] as PhoneDbKey[]) {
      paths[key] = await this.resolveDbPath(key);
    }

    const categories: PhoneCategory[] = [];
    if (paths.contacts) categories.push('contacts');
    if (paths.calendar) categories.push('calendar');
    if (paths.notes) categories.push('notes');
    if (paths.mail) categories.push('mail');

    const detectedSchemas = detectPhoneSchemasForPaths(this.platform, paths);

    const capabilities: PhoneBrowserCapabilities = {
      categories,
      platform: this.platform,
      handlerId: this.handlerId,
      device: buildDeviceInfo(this.location),
      schemas: Object.keys(detectedSchemas).length > 0 ? detectedSchemas : undefined,
      unavailable: [
        { category: 'messages', reason: 'Google Takeout does not include SMS/MMS exports.' },
        { category: 'calls', reason: 'Google Takeout does not include call history.' },
        { category: 'voicemail', reason: 'Google Takeout does not include voicemail.' },
        { category: 'browser-history', reason: 'Google Takeout does not include browser history.' },
      ],
    };

    this.cache.setCapabilities(capabilities);
    return capabilities;
  }

  async resolveDbPath(key: PhoneDbKey): Promise<string | null> {
    const cached = this.cache.getPath(key);
    if (cached !== undefined) return cached;

    const session = this.getSession();
    if (!session) {
      this.cache.setPath(key, null);
      return null;
    }

    const sub: Partial<Record<PhoneDbKey, string>> = {
      contacts: path.join(session.takeoutRoot, 'Contacts'),
      calendar: path.join(session.takeoutRoot, 'Calendar'),
      mail: path.join(session.takeoutRoot, 'Mail'),
      notes: path.join(session.takeoutRoot, 'Keep'),
    };
    const p = sub[key];
    const resolved = p && fs.existsSync(p) ? p : null;
    this.cache.setPath(key, resolved);
    return resolved;
  }

  async listChats(): Promise<PhoneChatSummary[]> {
    this.assertSupported('messages');
    return [];
  }

  async getMessages(_query: PhoneMessagesQuery): Promise<PhoneMessagesResult> {
    this.assertSupported('messages');
    return { messages: [], hasMore: false };
  }

  async listContacts(search?: string): Promise<PhoneContact[]> {
    const dbPath = await this.resolveDbPath('contacts');
    if (!dbPath) return [];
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
  }

  async listCalendarEvents(query: PhoneCalendarQuery): Promise<PhoneCalendarEvent[]> {
    const dbPath = await this.resolveDbPath('calendar');
    if (!dbPath) return [];
    let events: PhoneCalendarEvent[] = readDirTextFiles(dbPath, '.ics', parseIcsFile);
    if (query.startMs !== undefined) {
      events = events.filter((e) => e.startMs >= query.startMs!);
    }
    if (query.endMs !== undefined) {
      events = events.filter((e) => e.startMs <= query.endMs!);
    }
    return events.slice(0, 500);
  }

  async listNotes(search?: string): Promise<PhoneNote[]> {
    const dbPath = await this.resolveDbPath('notes');
    if (!dbPath) return [];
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
  }

  async listMail(search?: string): Promise<PhoneEmail[]> {
    const dbPath = await this.resolveDbPath('mail');
    if (!dbPath) return [];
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
  }

  async listCalls(): Promise<PhoneCallEntry[]> {
    this.assertSupported('calls');
    return [];
  }

  async listVoicemail(): Promise<PhoneVoicemailEntry[]> {
    this.assertSupported('voicemail');
    return [];
  }

  async listBrowserHistory(): Promise<PhoneBrowserHistoryEntry[]> {
    this.assertSupported('browser-history');
    return [];
  }

  invalidateCache(): void {
    this.cache.clear();
  }
}
