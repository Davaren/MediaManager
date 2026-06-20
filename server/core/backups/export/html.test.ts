import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type {
  PhoneChatSummary,
  PhoneContact,
  PhoneMessage,
} from '../../../src/shared/types';
import {
  formatConversationPage,
  formatPhoneIndex,
  formatPhoneShell,
  makeBrowseSlug,
  resolveBrowsePlatform,
  type PhoneBrowseExportData,
} from './html';

function sampleData(overrides: Partial<PhoneBrowseExportData> = {}): PhoneBrowseExportData {
  return {
    device: {
      name: 'Test iPhone',
      platform: 'ios',
      osVersion: '17.2',
    },
    exportedAt: new Date('2024-06-01T12:00:00Z'),
    categories: ['messages', 'contacts'],
    chats: [],
    conversations: [],
    contacts: [],
    calendar: [],
    notes: [],
    mail: [],
    browserHistory: [],
    cameraRoll: [],
    music: [],
    ...overrides,
  };
}

describe('makeBrowseSlug', () => {
  it('sanitizes special characters in titles', () => {
    assert.equal(makeBrowseSlug('Family: Group'), 'Family_ Group');
    assert.equal(makeBrowseSlug(''), 'untitled');
  });
});

describe('resolveBrowsePlatform', () => {
  it('prefers explicit platform from capabilities', () => {
    assert.equal(resolveBrowsePlatform({ kind: 'ios-backup' }, 'android'), 'android');
  });

  it('infers android from location kind', () => {
    assert.equal(resolveBrowsePlatform({ kind: 'android-backup' }), 'android');
  });

  it('defaults to ios', () => {
    assert.equal(resolveBrowsePlatform({ kind: 'folder' }), 'ios');
  });
});

describe('formatPhoneShell', () => {
  it('includes platform data attribute', () => {
    const html = formatPhoneShell({
      pageTitle: 'Messages',
      device: { name: 'Pixel', platform: 'android' },
      categories: ['messages'],
      activeCategory: 'messages',
      depth: 'browse-nested',
      bodyHtml: '<div>body</div>',
    });
    assert.match(html, /data-platform="android"/);
    assert.match(html, /Pixel/);
    assert.match(html, /href="\.\.\/\.\.\/browse\/messages\/index\.html" class="active"/);
  });
});

describe('formatPhoneIndex', () => {
  it('lists available categories with counts', () => {
    const contact: PhoneContact = {
      id: 'c1',
      displayName: 'Alice',
      phones: ['555-0100'],
    };
    const html = formatPhoneIndex(
      sampleData({
        contacts: [contact],
        categories: ['contacts'],
      }),
    );
    assert.match(html, /Browse backup/);
    assert.match(html, /Contacts/);
    assert.match(html, /1 item/);
    assert.match(html, /browse\/contacts\.html/);
  });
});

describe('formatConversationPage', () => {
  it('escapes message text and renders sent bubble class', () => {
    const chat: PhoneChatSummary = { id: 1, title: 'Alice' };
    const messages: PhoneMessage[] = [
      {
        id: 10,
        chatId: 1,
        text: '<script>alert("x")</script>',
        dateMs: 1_700_000_000_000,
        isFromMe: true,
      },
      {
        id: 11,
        chatId: 1,
        text: 'Hello there',
        dateMs: 1_700_000_100_000,
        isFromMe: false,
        partyName: 'Alice',
      },
    ];
    const html = formatConversationPage(
      sampleData({ categories: ['messages'] }),
      {
        chat,
        chatDirName: 'Alice',
        messages,
        attachmentRefs: new Map(),
      },
    );
    assert.match(html, /phone-bubble from-me/);
    assert.match(html, /phone-bubble from-me/);
    assert.doesNotMatch(html, /<script>alert/);
    assert.match(html, /&lt;script&gt;alert/);
    assert.match(html, /phone-bubble-handle/);
    assert.match(html, /Alice/);
  });

  it('renders image attachment paths relative to conversation page', () => {
    const chat: PhoneChatSummary = { id: 2, title: 'Photos' };
    const messages: PhoneMessage[] = [
      { id: 20, chatId: 2, dateMs: 1_700_000_000_000, isFromMe: false },
    ];
    const attachmentRefs = new Map([
      [
        '20',
        [
          {
            fileName: 'pic.jpg',
            mimeType: 'image/jpeg',
            relativePath: 'attachments/pic.jpg',
          },
        ],
      ],
    ]);
    const html = formatConversationPage(
      sampleData({ categories: ['messages'] }),
      {
        chat,
        chatDirName: 'Photos',
        messages,
        attachmentRefs,
      },
    );
    assert.match(html, /src="\.\.\/\.\.\/messages\/Photos\/attachments\/pic\.jpg"/);
  });
});
