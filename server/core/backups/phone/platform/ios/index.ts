import { openReadonlyDatabase } from '../../../../sqlite/readonlyDb';
import type {
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
  PhoneDbKey,
} from '../../../../../../src/shared/types';
import {
  detectIosSmsSchema,
  readIosCalendar,
  readIosChats,
  readIosContacts,
  readIosMail,
  readIosMessages,
  readIosNotes,
} from '../../../handlers/phone/ios/index';
import type { PhoneDataPlatform } from '../types';
import { schemaId } from '../types';

export const iosPhonePlatform: PhoneDataPlatform = {
  id: 'ios',

  detectSchema(dbPath, category) {
    if (category === 'sms') {
      const id = detectIosSmsSchema(dbPath);
      return id ? schemaId('ios', 'sms', id) : null;
    }
    let db;
    try {
      db = openReadonlyDatabase(dbPath);
    } catch {
      return null;
    }
    try {
      if (category === 'contacts' && db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ABPerson'").get()) {
        return schemaId('ios', 'contacts', 'abperson');
      }
      if (category === 'notes') {
        if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ZICCLOUDSYNCINGOBJECT'").get()) {
          return schemaId('ios', 'notes', 'ziccloud');
        }
        if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ZNOTE'").get()) {
          return schemaId('ios', 'notes', 'znote');
        }
        if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='note'").get()) {
          return schemaId('ios', 'notes', 'note');
        }
      }
      if (category === 'mail') {
        if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='messages'").get()) {
          return schemaId('ios', 'mail', 'envelope');
        }
      }
      if (category === 'calendar') {
        return schemaId('ios', 'calendar', 'calendar');
      }
    } finally {
      db.close();
    }
    return null;
  },

  readChats(dbPath: string, search?: string): PhoneChatSummary[] {
    return readIosChats(dbPath, search);
  },
  readMessages(dbPath: string, query: PhoneMessagesQuery): PhoneMessagesResult {
    return readIosMessages(dbPath, query);
  },
  readContacts(dbPath: string, search?: string): PhoneContact[] {
    return readIosContacts(dbPath, search);
  },
  readCalendar(dbPath: string, query: PhoneCalendarQuery): PhoneCalendarEvent[] {
    return readIosCalendar(dbPath, query);
  },
  readNotes(dbPath: string, search?: string): PhoneNote[] {
    return readIosNotes(dbPath, search);
  },
  readMail(dbPath: string, search?: string): PhoneEmail[] {
    return readIosMail(dbPath, search);
  },
};
