import { openReadonlyDatabase } from '../../../../sqlite/readonlyDb';
import { tableExists } from '../../../handlers/phone/dbUtils';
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
  detectIosContactsSchema,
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
    if (category === 'contacts') {
      const id = detectIosContactsSchema(dbPath);
      return id ? schemaId('ios', 'contacts', id) : null;
    }
    let db;
    try {
      db = openReadonlyDatabase(dbPath);
    } catch {
      return null;
    }
    try {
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
      if (category === 'call-history') {
        if (tableExists(db, 'ZCALLRECORD')) {
          return schemaId('ios', 'call-history', 'zcallrecord');
        }
        if (tableExists(db, 'call')) {
          return schemaId('ios', 'call-history', 'legacy');
        }
      }
      if (category === 'voicemail') {
        const vmTable = db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'Z%VOICE%' LIMIT 1",
          )
          .get() as { name?: string } | undefined;
        if (vmTable?.name) return schemaId('ios', 'voicemail', vmTable.name.toLowerCase());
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
