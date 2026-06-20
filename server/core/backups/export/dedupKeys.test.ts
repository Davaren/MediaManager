import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  ManagedLocation,
  PhoneCalendarEvent,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessage,
  PhoneNote,
} from '../../../../src/shared/types';
import {
  browserHistoryDedupKey,
  calendarEventDedupKey,
  chatDedupKey,
  contactDedupKey,
  mailDedupKey,
  messageDedupKey,
  noteDedupKey,
  sortBackupsNewestFirst,
} from './dedupKeys';

describe('dedupKeys', () => {
  it('contactDedupKey treats same phones/emails/name as duplicate', () => {
    const a: PhoneContact = {
      id: '1',
      displayName: 'Alice',
      phones: ['5551234567'],
      emails: ['alice@example.com'],
    };
    const b: PhoneContact = {
      id: '2',
      displayName: 'alice',
      phones: ['(555) 123-4567'],
      emails: ['Alice@Example.com'],
    };
    assert.equal(contactDedupKey(a), contactDedupKey(b));
  });

  it('contactDedupKey differs when phone numbers differ', () => {
    const a: PhoneContact = { id: '1', displayName: 'Alice', phones: ['5551111111'] };
    const b: PhoneContact = { id: '2', displayName: 'Alice', phones: ['5552222222'] };
    assert.notEqual(contactDedupKey(a), contactDedupKey(b));
  });

  it('noteDedupKey differs for same title but different body', () => {
    const a: PhoneNote = { id: '1', title: 'Shopping', body: 'Milk' };
    const b: PhoneNote = { id: '2', title: 'Shopping', body: 'Bread' };
    assert.notEqual(noteDedupKey(a), noteDedupKey(b));
  });

  it('calendarEventDedupKey matches identical events', () => {
    const event: PhoneCalendarEvent = {
      id: '1',
      title: 'Dentist',
      startMs: 1_700_000_000_000,
      endMs: 1_700_000_360_000,
    };
    assert.equal(calendarEventDedupKey(event), calendarEventDedupKey({ ...event, id: '2' }));
  });

  it('mailDedupKey matches same headers and preview', () => {
    const email: PhoneEmail = {
      id: '1',
      subject: 'Hello',
      from: 'bob@example.com',
      dateMs: 100,
      preview: 'Hi there',
    };
    assert.equal(mailDedupKey(email), mailDedupKey({ ...email, id: '2' }));
  });

  it('messageDedupKey includes attachment hashes', () => {
    const chatKey = 'family|';
    const msg: PhoneMessage = {
      id: 1,
      chatId: 1,
      text: 'Photo',
      dateMs: 100,
      isFromMe: false,
    };
    assert.notEqual(
      messageDedupKey(chatKey, msg, ['aaa']),
      messageDedupKey(chatKey, msg, ['bbb']),
    );
  });

  it('chatDedupKey normalizes participant handles', () => {
    const chat: PhoneChatSummary = { id: 1, title: 'Family' };
    const messages: PhoneMessage[] = [
      { id: 1, chatId: 1, dateMs: 1, isFromMe: false, handle: '+15551234567' },
      { id: 2, chatId: 1, dateMs: 2, isFromMe: true },
    ];
    const messagesReordered: PhoneMessage[] = [messages[1]!, messages[0]!];
    assert.equal(chatDedupKey(chat, messages), chatDedupKey(chat, messagesReordered));
  });

  it('browserHistoryDedupKey uses url and visit time', () => {
    const key = browserHistoryDedupKey({
      id: '1',
      url: 'https://example.com',
      visitedMs: 123,
      source: 'safari',
      sourceLabel: 'Safari',
    });
    assert.match(key, /example.com/);
  });

  it('sortBackupsNewestFirst orders by lastBackupDate', () => {
    const older: ManagedLocation = {
      id: 'a',
      path: '/a',
      addedAt: 1,
      kind: 'ios-backup',
      backupMeta: { lastBackupDate: '2024-01-01T00:00:00.000Z', locked: false },
    };
    const newer: ManagedLocation = {
      id: 'b',
      path: '/b',
      addedAt: 2,
      kind: 'ios-backup',
      backupMeta: { lastBackupDate: '2025-01-01T00:00:00.000Z', locked: false },
    };
    const sorted = sortBackupsNewestFirst([older, newer]);
    assert.equal(sorted[0]?.id, 'b');
  });
});
