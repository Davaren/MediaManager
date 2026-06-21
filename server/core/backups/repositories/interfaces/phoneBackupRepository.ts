import type {
  BackupHandlerId,
  ManagedLocation,
  PhoneBrowserCapabilities,
  PhoneBrowserHistoryEntry,
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneCallEntry,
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
import type { PhoneDbKey } from '../../handlers/types';

export interface PhoneBackupContext {
  location: ManagedLocation;
  index: PhotoIndex;
}

export interface PhoneBackupRepository {
  readonly handlerId: BackupHandlerId;
  readonly platform: PhonePlatformId;

  getCapabilities(ctx: PhoneBackupContext): Promise<PhoneBrowserCapabilities>;

  resolveDbPath(key: PhoneDbKey): Promise<string | null>;

  listChats(search?: string): Promise<PhoneChatSummary[]>;
  getMessages(query: PhoneMessagesQuery): Promise<PhoneMessagesResult>;
  listContacts(search?: string): Promise<PhoneContact[]>;
  listCalendarEvents(query: PhoneCalendarQuery): Promise<PhoneCalendarEvent[]>;
  listNotes(search?: string): Promise<PhoneNote[]>;
  listMail(search?: string): Promise<PhoneEmail[]>;
  listCalls(search?: string): Promise<PhoneCallEntry[]>;
  listVoicemail(search?: string): Promise<PhoneVoicemailEntry[]>;
  listBrowserHistory(search?: string): Promise<PhoneBrowserHistoryEntry[]>;

  resolveVoicemailAudio?(entry: PhoneVoicemailEntry): Promise<string | null>;
  resolveContactAvatar?(contactId: string): Promise<{ path: string; contentType: string } | null>;

  invalidateCache?(): void;
}
