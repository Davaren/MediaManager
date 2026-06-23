import type { PhoneDbKey } from '../../../../../src/shared/types';
import type { DbPathCandidate } from './types';

export const IOS_DB_CANDIDATES: Record<Exclude<PhoneDbKey, 'browser-history'>, DbPathCandidate[]> = {
  sms: [{ relativePath: 'Library/SMS/sms.db' }],
  contacts: [
    { relativePath: 'Library/AddressBook/AddressBook.sqlitedb' },
    { relativePath: 'Library/AddressBook/AddressBook-v22.abcddb', minProductVersion: '10.0' },
  ],
  calendar: [{ relativePath: 'Library/Calendar/Calendar.sqlitedb' }],
  notes: [
    { relativePath: 'Library/Notes/notes.db', maxProductVersion: '4.0' },
    { relativePath: 'Library/Notes/notes.sqlite' },
    { relativePath: 'Library/Notes/notes.db' },
    { relativePath: 'Library/Notes/NoteStore.sqlite' },
    { relativePath: '%NoteStore.sqlite', wildcard: true },
  ],
  mail: [
    { relativePath: 'Library/Mail/Envelope Index' },
    { relativePath: 'Library/Mail/V2/MailData/Envelope Index' },
    { relativePath: 'Library/Mail/V3/MailData/Envelope Index' },
    { relativePath: 'Library/Mail/V4/MailData/Envelope Index' },
    { relativePath: 'Library/Mail/V5/MailData/Envelope Index' },
    { relativePath: 'Library/Mail/V6/MailData/Envelope Index' },
    { relativePath: 'Library/Mail/V7/MailData/Envelope Index' },
    { relativePath: '%Envelope Index', wildcard: true },
  ],
  'call-history': [
    {
      relativePath: 'Library/CallHistory/call_history.db',
      maxProductVersion: '3.0',
    },
    { relativePath: 'Library/CallHistoryDB/CallHistory.storedata' },
    { relativePath: 'Library/CallHistoryDB/CallHistoryTemp.storedata' },
  ],
  voicemail: [{ relativePath: 'Library/Voicemail/voicemail.db' }],
};

export type IosPhoneDbKey = keyof typeof IOS_DB_CANDIDATES;

export function iosDbCandidatePaths(key: Exclude<PhoneDbKey, 'browser-history'>): string[] {
  return IOS_DB_CANDIDATES[key].map((c) => c.relativePath);
}
