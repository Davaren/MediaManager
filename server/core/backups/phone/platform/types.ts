import type { PhoneDbKey, PhonePlatformId } from '../../../../../src/shared/types';
import type {
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessage,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
} from '../../../../../src/shared/types';
import type { PhoneDb } from '../../handlers/phone/dbUtils';

export interface DetectedPhoneSchema {
  category: PhoneDbKey;
  schemaId: string;
  platform: PhonePlatformId;
}

export interface PhoneSchemaHandler<TArgs, TResult> {
  readonly id: string;
  canHandle(db: PhoneDb): boolean;
  read(db: PhoneDb, args: TArgs): TResult;
}

export interface PhoneDataPlatform {
  readonly id: PhonePlatformId;
  detectSchema(dbPath: string, category: PhoneDbKey): string | null;
  readChats(dbPath: string, search?: string): PhoneChatSummary[];
  readMessages(dbPath: string, query: PhoneMessagesQuery): PhoneMessagesResult;
  readContacts(dbPath: string, search?: string): PhoneContact[];
  readCalendar(dbPath: string, query: PhoneCalendarQuery): PhoneCalendarEvent[];
  readNotes(dbPath: string, search?: string): PhoneNote[];
  readMail(dbPath: string, search?: string): PhoneEmail[];
}

export function pickSchemaHandler<TArgs, TResult>(
  handlers: PhoneSchemaHandler<TArgs, TResult>[],
  db: PhoneDb,
): PhoneSchemaHandler<TArgs, TResult> | null {
  return handlers.find((h) => h.canHandle(db)) ?? null;
}

export function schemaId(platform: PhonePlatformId, category: PhoneDbKey, handlerId: string): string {
  return `${platform}.${category}.${handlerId}`;
}
