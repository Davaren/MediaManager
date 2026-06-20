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
  detectAndroidSmsSchema,
  readAndroidCalendar,
  readAndroidChats,
  readAndroidContacts,
  readAndroidMail,
  readAndroidMessages,
  readAndroidNotes,
} from '../../../handlers/phone/android/index';
import type { PhoneDataPlatform } from '../types';
import { schemaId } from '../types';

export const androidPhonePlatform: PhoneDataPlatform = {
  id: 'android',

  detectSchema(dbPath, category) {
    if (category === 'sms') {
      const id = detectAndroidSmsSchema(dbPath);
      return id ? schemaId('android', 'sms', id) : null;
    }
    let db;
    try {
      db = openReadonlyDatabase(dbPath);
    } catch {
      return null;
    }
    try {
      if (category === 'contacts' && tableExists(db, 'raw_contacts')) {
        return schemaId('android', 'contacts', 'contacts2');
      }
      if (category === 'notes') {
        if (tableExists(db, 'tree_entity')) return schemaId('android', 'notes', 'keep');
        if (tableExists(db, 'note')) return schemaId('android', 'notes', 'generic');
      }
      if (category === 'mail') {
        if (tableExists(db, 'Message')) return schemaId('android', 'mail', 'message');
        if (tableExists(db, 'messages')) return schemaId('android', 'mail', 'messages');
        if (tableExists(db, 'message')) return schemaId('android', 'mail', 'message_lower');
      }
      if (category === 'calendar' && tableExists(db, 'Events')) {
        return schemaId('android', 'calendar', 'calendar');
      }
      if (category === 'call-history' && tableExists(db, 'calls')) {
        return schemaId('android', 'call-history', 'calllog');
      }
      if (category === 'voicemail' && tableExists(db, 'calls')) {
        return schemaId('android', 'voicemail', 'calllog');
      }
    } finally {
      db.close();
    }
    return null;
  },

  readChats(dbPath: string, search?: string): PhoneChatSummary[] {
    return readAndroidChats(dbPath, search);
  },
  readMessages(dbPath: string, query: PhoneMessagesQuery): PhoneMessagesResult {
    return readAndroidMessages(dbPath, query);
  },
  readContacts(dbPath: string, search?: string): PhoneContact[] {
    return readAndroidContacts(dbPath, search);
  },
  readCalendar(dbPath: string, query: PhoneCalendarQuery): PhoneCalendarEvent[] {
    return readAndroidCalendar(dbPath, query);
  },
  readNotes(dbPath: string, search?: string): PhoneNote[] {
    return readAndroidNotes(dbPath, search);
  },
  readMail(dbPath: string, search?: string): PhoneEmail[] {
    return readAndroidMail(dbPath, search);
  },
};
