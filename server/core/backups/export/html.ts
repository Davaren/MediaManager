import * as fs from 'fs';
import * as path from 'path';
import type {
  PhoneBrowserHistoryEntry,
  PhoneCalendarEvent,
  PhoneCategory,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessage,
  PhoneNote,
  PhonePlatformId,
} from '../../../../src/shared/types';
import { escapeHtml } from '../../export/html';
import type { AttachmentRef } from './markdown';
import { sanitizePathSegment } from './sanitize';

const PHONE_CATEGORY_LABELS: Record<PhoneCategory, string> = {
  messages: 'Messages',
  contacts: 'Contacts',
  calendar: 'Calendar',
  notes: 'Notes',
  mail: 'Email',
  calls: 'Calls',
  voicemail: 'Voicemail',
  'browser-history': 'Web History',
  music: 'Music',
  'camera-roll': 'Camera roll',
  apps: 'Apps',
};

const PHONE_CATEGORY_ORDER: PhoneCategory[] = [
  'messages',
  'contacts',
  'calendar',
  'notes',
  'mail',
  'calls',
  'voicemail',
  'browser-history',
  'apps',
  'music',
  'camera-roll',
];

function categoryIcon(category: PhoneCategory): string {
  switch (category) {
    case 'messages':
      return '💬';
    case 'contacts':
      return '👤';
    case 'calendar':
      return '📅';
    case 'notes':
      return '📝';
    case 'mail':
      return '✉️';
    case 'browser-history':
      return '🌐';
    case 'music':
      return '🎵';
    case 'camera-roll':
      return '📷';
    case 'apps':
      return '📱';
    default:
      return '•';
  }
}

function categoryBrowsePath(category: PhoneCategory): string {
  switch (category) {
    case 'messages':
      return 'messages/index.html';
    case 'notes':
      return 'notes/index.html';
    case 'apps':
      return 'apps/index.html';
    default:
      return `${category}.html`;
  }
}

export interface PhoneBrowseDevice {
  name: string;
  platform: PhonePlatformId;
  osVersion?: string;
  lastBackupDate?: number;
}

export interface PhoneBrowseMediaItem {
  fileName: string;
  relativePath: string;
}

export interface PhoneBrowseConversation {
  chat: PhoneChatSummary;
  chatDirName: string;
  messages: PhoneMessage[];
  attachmentRefs: Map<string, AttachmentRef[]>;
}

export interface PhoneBrowseExportData {
  device: PhoneBrowseDevice;
  exportedAt: Date;
  categories: PhoneCategory[];
  chats: PhoneChatSummary[];
  conversations: PhoneBrowseConversation[];
  contacts: PhoneContact[];
  calendar: PhoneCalendarEvent[];
  notes: PhoneNote[];
  mail: PhoneEmail[];
  browserHistory: PhoneBrowserHistoryEntry[];
  cameraRoll: PhoneBrowseMediaItem[];
  music: PhoneBrowseMediaItem[];
}

export function makeBrowseSlug(title: string, fallback = 'untitled'): string {
  return sanitizePathSegment(title.trim() || fallback);
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDateRange(startMs: number, endMs?: number, allDay?: boolean): string {
  if (allDay) {
    const start = new Date(startMs).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
    if (!endMs || endMs === startMs) return start;
    const end = new Date(endMs).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
    return `${start} – ${end}`;
  }
  if (!endMs || endMs === startMs) return formatDate(startMs);
  return `${formatDate(startMs)} – ${formatDate(endMs)}`;
}

function initialsFromTitle(title: string): string {
  const parts = title.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

type PageDepth = 'root' | 'browse' | 'browse-nested';

function relFromDepth(depth: PageDepth, segment: string): string {
  const prefix = depth === 'root' ? '' : depth === 'browse' ? '../' : '../../';
  return `${prefix}${segment}`;
}

function buildSearchScript(listSelector: string, itemSelector: string): string {
  return `(function(){
  var input=document.getElementById('phone-search');
  var list=document.querySelector('${listSelector}');
  var status=document.getElementById('search-status');
  if(!input||!list||!status)return;
  var items=Array.prototype.slice.call(list.querySelectorAll('${itemSelector}'));
  var total=items.length;
  function filter(){
    var q=input.value.trim().toLowerCase();
    var terms=q?q.split(/\\s+/).filter(Boolean):[];
    var visible=0;
    for(var i=0;i<items.length;i++){
      var item=items[i];
      var hay=item.getAttribute('data-search')||'';
      var match=!terms.length||terms.every(function(t){return hay.indexOf(t)!==-1;});
      item.style.display=match?'':'none';
      if(match)visible++;
    }
    status.textContent=terms.length?visible+' of '+total:'';
  }
  input.addEventListener('input',filter);
})();`;
}

export function formatPhoneBrowseScript(): string {
  return `(function(){
  document.querySelectorAll('[data-drill-back]').forEach(function(btn){
    btn.addEventListener('click',function(e){
      e.preventDefault();
      history.back();
    });
  });
})();`;
}

export function formatPhoneExportCss(): string {
  return `/* Media Manager phone backup export */
:root {
  color-scheme: light dark;
  --bg: #eef0f4;
  --surface: #fff;
  --surface-raised: #f7f8fa;
  --text: #1a1a22;
  --text-muted: #5c5c6e;
  --border: #d8d8e0;
  --accent: #007aff;
  --accent-text: #fff;
  --accent-soft: rgba(0, 122, 255, 0.12);
  --bubble-them: #e9e9eb;
  --frame-shadow: 0 24px 64px rgba(0, 0, 0, 0.18);
  --frame-radius: 36px;
  --status-bg: #f7f8fa;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0e0e14;
    --surface: #1c1c26;
    --surface-raised: #252532;
    --text: #ececf2;
    --text-muted: #9a9ab0;
    --border: #333348;
    --accent: #0a84ff;
    --accent-soft: rgba(10, 132, 255, 0.18);
    --bubble-them: #2c2c38;
    --status-bg: #1c1c26;
  }
}
[data-platform="android"] {
  --accent: #1b8a6b;
  --accent-soft: rgba(27, 138, 107, 0.14);
  --frame-radius: 28px;
  font-family: Roboto, system-ui, -apple-system, sans-serif;
}
[data-platform="ios"] {
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  background: var(--bg);
  color: var(--text);
  line-height: 1.5;
}
.phone-export-page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
}
.phone-device {
  width: min(960px, 100%);
  min-height: min(720px, calc(100vh - 48px));
  background: var(--surface);
  border-radius: var(--frame-radius);
  box-shadow: var(--frame-shadow);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.phone-status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 20px 6px;
  background: var(--status-bg);
  font-size: 12px;
  color: var(--text-muted);
  border-bottom: 1px solid var(--border);
}
.phone-status-dots { letter-spacing: 2px; }
.phone-device-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-raised);
  font-size: 13px;
  color: var(--text-muted);
}
.phone-device-banner-title {
  font-weight: 600;
  color: var(--text);
  font-size: 14px;
}
.phone-device-banner-chip {
  display: inline-flex;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--surface);
  border: 1px solid var(--border);
  font-size: 12px;
}
.phone-browser-body {
  display: flex;
  flex: 1;
  min-height: 0;
}
.phone-category-rail {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 152px;
  padding: 12px 8px;
  border-right: 1px solid var(--border);
  flex-shrink: 0;
  background: var(--surface-raised);
}
.phone-category-rail a {
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  padding: 9px 10px;
  min-height: 44px;
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  text-decoration: none;
  font-size: 13px;
  transition: background 0.15s ease;
}
.phone-category-rail a:hover { background: var(--surface); }
.phone-category-rail a.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}
.phone-category-icon {
  display: inline-flex;
  width: 20px;
  height: 20px;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.phone-browser-content {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.phone-pane {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.phone-pane-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}
.phone-search-field {
  flex: 1;
  max-width: 360px;
  min-width: 0;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-raised);
  color: var(--text);
  font-size: 14px;
}
.phone-pane-meta { font-size: 12px; color: var(--text-muted); white-space: nowrap; }
.phone-list {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
.phone-list-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  width: 100%;
  text-align: left;
  padding: 12px 16px;
  border: none;
  border-bottom: 1px solid var(--border);
  background: transparent;
  color: inherit;
  text-decoration: none;
  cursor: pointer;
}
.phone-list-row:hover { background: var(--surface-raised); }
.phone-list-avatar {
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 600;
  background: var(--accent-soft);
  color: var(--accent);
}
.phone-list-row-body { flex: 1; min-width: 0; }
.phone-list-title { font-weight: 600; margin-bottom: 4px; }
.phone-list-preview, .phone-list-meta { font-size: 12px; color: var(--text-muted); }
.phone-empty { padding: 32px 16px; color: var(--text-muted); text-align: center; }
.phone-detail-back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 12px 16px 0;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-raised);
  color: var(--text);
  text-decoration: none;
  font-size: 13px;
  width: fit-content;
}
.phone-thread {
  flex: 1;
  overflow: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: linear-gradient(180deg, color-mix(in srgb, var(--surface-raised) 60%, transparent), var(--surface));
}
.phone-thread-title {
  font-weight: 600;
  padding: 0 16px 8px;
  border-bottom: 1px solid var(--border);
  margin: 0 -16px 4px;
}
.phone-bubble {
  max-width: min(75%, 520px);
  padding: 10px 14px;
  border-radius: 18px;
  background: var(--bubble-them);
  box-shadow: 0 1px 2px rgba(0,0,0,0.06);
}
.phone-bubble.from-me {
  align-self: flex-end;
  background: var(--accent);
  color: var(--accent-text);
  border-bottom-right-radius: 6px;
}
.phone-bubble:not(.from-me) {
  align-self: flex-start;
  border-bottom-left-radius: 6px;
}
.phone-bubble-handle { font-size: 11px; color: var(--text-muted); margin-bottom: 4px; }
.phone-bubble.from-me .phone-bubble-handle,
.phone-bubble.from-me .phone-bubble-date {
  color: color-mix(in srgb, var(--accent-text) 75%, transparent);
}
.phone-bubble-text { white-space: pre-wrap; line-height: 1.45; }
.phone-bubble-date { font-size: 11px; color: var(--text-muted); margin-top: 6px; }
.phone-attachment-thumb img {
  max-width: 220px;
  max-height: 220px;
  border-radius: 10px;
  display: block;
  margin-top: 8px;
}
.phone-attachment-name { font-size: 12px; margin-top: 6px; }
.phone-detail {
  flex: 1;
  overflow: auto;
  padding: 16px;
}
.phone-detail-row { margin: 6px 0; }
.phone-note-body {
  white-space: pre-wrap;
  font-family: inherit;
  font-size: 13px;
  margin-top: 12px;
  line-height: 1.55;
}
.phone-hub {
  flex: 1;
  overflow: auto;
  padding: 20px 16px 24px;
}
.phone-hub h2 { margin: 0 0 16px; font-size: 1.1rem; }
.phone-hub-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 12px;
}
.phone-hub-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 16px 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface-raised);
  text-decoration: none;
  color: inherit;
  transition: box-shadow 0.15s;
}
.phone-hub-card:hover { box-shadow: 0 4px 12px rgba(0,0,0,0.08); }
.phone-hub-icon { font-size: 28px; }
.phone-hub-label { font-weight: 600; font-size: 13px; text-align: center; }
.phone-hub-count { font-size: 12px; color: var(--text-muted); }
.photo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 10px;
  padding: 16px;
  overflow: auto;
  flex: 1;
}
.photo-card {
  display: block;
  text-decoration: none;
  color: inherit;
  background: var(--surface-raised);
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
}
.photo-card img {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  object-fit: cover;
  background: var(--bg);
}
.photo-card-body { padding: 0.5rem 0.65rem 0.65rem; }
.photo-card-caption {
  font-size: 0.8rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.search-status { margin: 0; font-size: 12px; color: var(--text-muted); min-height: 1rem; padding: 0 16px 8px; }
@media (max-width: 720px) {
  .phone-export-page { padding: 0; align-items: stretch; }
  .phone-device {
    width: 100%;
    min-height: 100vh;
    border-radius: 0;
    box-shadow: none;
    border: none;
  }
  .phone-browser-body { flex-direction: column; }
  .phone-category-rail {
    flex-direction: row;
    width: 100%;
    overflow-x: auto;
    border-right: none;
    border-bottom: 1px solid var(--border);
    padding: 8px 12px;
    gap: 6px;
  }
  .phone-category-rail a {
    flex-shrink: 0;
    white-space: nowrap;
    border-radius: 999px;
    padding: 8px 14px;
    min-height: 36px;
  }
  .phone-search-field { max-width: none; }
}
`;
}

function renderCategoryRail(
  categories: PhoneCategory[],
  activeCategory: PhoneCategory | undefined,
  depth: PageDepth,
): string {
  const browseBase = relFromDepth(depth, 'browse/');
  return PHONE_CATEGORY_ORDER.filter((cat) => categories.includes(cat))
    .map((cat) => {
      const href = `${browseBase}${categoryBrowsePath(cat)}`;
      const active = cat === activeCategory ? ' active' : '';
      return (
        `<a href="${escapeHtml(href)}" class="${active.trim()}"` +
        `${active ? ' aria-current="page"' : ''}>` +
        `<span class="phone-category-icon" aria-hidden="true">${categoryIcon(cat)}</span>` +
        `${escapeHtml(PHONE_CATEGORY_LABELS[cat])}</a>`
      );
    })
    .join('\n');
}

function renderDeviceBanner(device: PhoneBrowseDevice): string {
  const platformLabel = device.platform === 'ios' ? 'iOS' : 'Android';
  const chips: string[] = [
    `<span class="phone-device-banner-chip">${escapeHtml(platformLabel)}</span>`,
  ];
  if (device.osVersion) {
    chips.push(
      `<span class="phone-device-banner-chip">${escapeHtml(platformLabel)} ${escapeHtml(device.osVersion)}</span>`,
    );
  }
  if (device.lastBackupDate != null) {
    chips.push(
      `<span class="phone-device-banner-chip">Backed up ${escapeHtml(formatDate(device.lastBackupDate))}</span>`,
    );
  }
  return (
    `<div class="phone-device-banner">` +
    `<span class="phone-device-banner-title">${escapeHtml(device.name)}</span>` +
    chips.join('') +
    `</div>`
  );
}

export function formatPhoneShell(opts: {
  pageTitle: string;
  device: PhoneBrowseDevice;
  categories: PhoneCategory[];
  activeCategory?: PhoneCategory;
  depth: PageDepth;
  bodyHtml: string;
}): string {
  const assetsRel = relFromDepth(opts.depth, 'assets/');
  const rail = renderCategoryRail(opts.categories, opts.activeCategory, opts.depth);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(opts.pageTitle)} – ${escapeHtml(opts.device.name)}</title>
  <link rel="stylesheet" href="${escapeHtml(assetsRel)}phone.css">
</head>
<body data-platform="${escapeHtml(opts.device.platform)}">
  <div class="phone-export-page">
    <div class="phone-device">
      <div class="phone-status-bar">
        <span class="phone-status-dots">●●●</span>
        <span>9:41</span>
        <span>100%</span>
      </div>
      ${renderDeviceBanner(opts.device)}
      <div class="phone-browser-body">
        <nav class="phone-category-rail" aria-label="Phone data categories">
${rail}
        </nav>
        <div class="phone-browser-content">
${opts.bodyHtml}
        </div>
      </div>
    </div>
  </div>
  <script src="${escapeHtml(assetsRel)}phone.js"></script>
</body>
</html>
`;
}

function wrapPage(
  data: PhoneBrowseExportData,
  depth: PageDepth,
  pageTitle: string,
  activeCategory: PhoneCategory | undefined,
  bodyHtml: string,
): string {
  return formatPhoneShell({
    pageTitle,
    device: data.device,
    categories: data.categories,
    activeCategory,
    depth,
    bodyHtml,
  });
}

function categoryCount(data: PhoneBrowseExportData, category: PhoneCategory): number {
  switch (category) {
    case 'messages':
      return data.chats.length;
    case 'contacts':
      return data.contacts.length;
    case 'calendar':
      return data.calendar.length;
    case 'notes':
      return data.notes.length;
    case 'mail':
      return data.mail.length;
    case 'browser-history':
      return data.browserHistory.length;
    case 'camera-roll':
      return data.cameraRoll.length;
    case 'music':
      return data.music.length;
    case 'apps':
      return 0;
    default:
      return 0;
  }
}

export function formatPhoneIndex(data: PhoneBrowseExportData): string {
  const cards = data.categories
    .map((cat) => {
      const count = categoryCount(data, cat);
      const href = `browse/${categoryBrowsePath(cat)}`;
      return (
        `<a class="phone-hub-card" href="${escapeHtml(href)}">` +
        `<span class="phone-hub-icon" aria-hidden="true">${categoryIcon(cat)}</span>` +
        `<span class="phone-hub-label">${escapeHtml(PHONE_CATEGORY_LABELS[cat])}</span>` +
        `<span class="phone-hub-count">${count.toLocaleString()} item${count === 1 ? '' : 's'}</span>` +
        `</a>`
      );
    })
    .join('\n');

  const body = `<main class="phone-hub">
    <h2>Browse backup</h2>
    <p style="margin:0 0 16px;color:var(--text-muted);font-size:14px;">
      Exported ${escapeHtml(formatDate(data.exportedAt.getTime()))}. Select a category to explore.
    </p>
    <div class="phone-hub-grid">
${cards}
    </div>
  </main>`;

  return wrapPage(data, 'root', data.device.name, undefined, body);
}

export function formatMessagesIndex(data: PhoneBrowseExportData): string {
  const rows = data.conversations
    .map((conversation) => {
      const { chat } = conversation;
      const slug = conversation.chatDirName;
      const search = escapeHtml(
        [chat.title, chat.preview ?? ''].join(' ').toLowerCase(),
      );
      const preview = chat.preview?.trim()
        ? escapeHtml(chat.preview)
        : '&nbsp;';
      const meta = chat.lastMessageAt
        ? escapeHtml(formatDate(chat.lastMessageAt))
        : '';
      return (
        `<a class="phone-list-row" href="${escapeHtml(slug)}.html" data-search="${search}">` +
        `<span class="phone-list-avatar" aria-hidden="true">${escapeHtml(initialsFromTitle(chat.title))}</span>` +
        `<span class="phone-list-row-body">` +
        `<div class="phone-list-title">${escapeHtml(chat.title)}</div>` +
        `<div class="phone-list-preview">${preview}</div>` +
        `${meta ? `<div class="phone-list-meta">${meta}</div>` : ''}` +
        `</span></a>`
      );
    })
    .join('\n');

  const body = `<div class="phone-pane">
    <div class="phone-pane-toolbar">
      <input type="search" id="phone-search" class="phone-search-field"
        placeholder="Search conversations…" autocomplete="off" aria-label="Search conversations">
      <span class="phone-pane-meta">${data.conversations.length.toLocaleString()} conversations</span>
    </div>
    <p class="search-status" id="search-status" aria-live="polite"></p>
    <div class="phone-list" id="phone-list">
${rows || '<div class="phone-empty">No conversations found.</div>'}
    </div>
  </div>
  <script>${buildSearchScript('#phone-list', '.phone-list-row')}</script>`;

  return wrapPage(data, 'browse-nested', 'Messages', 'messages', body);
}

function renderAttachment(
  ref: AttachmentRef,
  chatDirName: string,
  depth: PageDepth,
): string {
  if (ref.relativePath) {
    const messagesBase = relFromDepth(depth, `messages/${chatDirName}/`);
    const href = `${messagesBase}${ref.relativePath.replace(/\\/g, '/')}`;
    const label = escapeHtml(ref.fileName ?? path.basename(ref.relativePath));
    if (ref.mimeType?.startsWith('image/')) {
      return `<div class="phone-attachment-thumb"><img src="${escapeHtml(href)}" alt="${label}" loading="lazy"></div>`;
    }
    return `<div class="phone-attachment-name"><a href="${escapeHtml(href)}">${label}</a></div>`;
  }
  if (ref.notIndexed) {
    const label = escapeHtml(ref.fileName ?? 'attachment');
    return `<div class="phone-attachment-name">Attachment: ${label} (not indexed)</div>`;
  }
  return '';
}

export function formatConversationPage(
  data: PhoneBrowseExportData,
  conversation: PhoneBrowseConversation,
): string {
  const { chat, chatDirName, messages, attachmentRefs } = conversation;
  const bubbles = messages
    .map((msg) => {
      const fromMe = msg.isFromMe ? ' from-me' : '';
      const sender = msg.isFromMe
        ? 'Me'
        : msg.partyName ?? msg.handle ?? 'Unknown';
      const senderLabel =
        msg.handle && !msg.isFromMe && msg.partyName
          ? `${msg.partyName} (${msg.handle})`
          : sender;
      const handleLine =
        !msg.isFromMe && senderLabel
          ? `<div class="phone-bubble-handle">${escapeHtml(senderLabel)}</div>`
          : '';
      const textLine = msg.text?.trim()
        ? `<div class="phone-bubble-text">${escapeHtml(msg.text.trim())}</div>`
        : '';
      const refs = attachmentRefs.get(String(msg.id)) ?? [];
      const attachments = refs
        .map((ref) => renderAttachment(ref, chatDirName, 'browse-nested'))
        .join('');
      return (
        `<div class="phone-bubble${fromMe}">` +
        handleLine +
        textLine +
        attachments +
        `<div class="phone-bubble-date">${escapeHtml(formatDate(msg.dateMs))}</div>` +
        `</div>`
      );
    })
    .join('\n');

  const body = `<div class="phone-pane">
    <a class="phone-detail-back" href="index.html">← Conversations</a>
    <div class="phone-thread-title">${escapeHtml(chat.title)}</div>
    <div class="phone-thread">
${bubbles || '<div class="phone-empty">No messages in this conversation.</div>'}
    </div>
  </div>`;

  return wrapPage(data, 'browse-nested', chat.title, 'messages', body);
}

export function formatContactsPage(data: PhoneBrowseExportData): string {
  const rows = data.contacts
    .map((contact) => {
      const search = escapeHtml(
        [
          contact.displayName,
          ...(contact.phones ?? []),
          ...(contact.emails ?? []),
          contact.organization ?? '',
        ]
          .join(' ')
          .toLowerCase(),
      );
      const details: string[] = [];
      if (contact.phones?.length) {
        details.push(
          `<div class="phone-detail-row"><strong>Phone:</strong> ${contact.phones.map((p) => escapeHtml(p)).join(', ')}</div>`,
        );
      }
      if (contact.emails?.length) {
        details.push(
          `<div class="phone-detail-row"><strong>Email:</strong> ${contact.emails.map((e) => escapeHtml(e)).join(', ')}</div>`,
        );
      }
      if (contact.organization) {
        details.push(
          `<div class="phone-detail-row"><strong>Organization:</strong> ${escapeHtml(contact.organization)}</div>`,
        );
      }
      return (
        `<div class="phone-list-row static" data-search="${search}">` +
        `<span class="phone-list-avatar" aria-hidden="true">${escapeHtml(initialsFromTitle(contact.displayName))}</span>` +
        `<span class="phone-list-row-body">` +
        `<div class="phone-list-title">${escapeHtml(contact.displayName)}</div>` +
        details.join('') +
        `</span></div>`
      );
    })
    .join('\n');

  const body = `<div class="phone-pane">
    <div class="phone-pane-toolbar">
      <input type="search" id="phone-search" class="phone-search-field"
        placeholder="Search contacts…" autocomplete="off" aria-label="Search contacts">
      <span class="phone-pane-meta">${data.contacts.length.toLocaleString()} contacts</span>
    </div>
    <p class="search-status" id="search-status" aria-live="polite"></p>
    <div class="phone-list" id="phone-list">
${rows || '<div class="phone-empty">No contacts found.</div>'}
    </div>
  </div>
  <script>${buildSearchScript('#phone-list', '.phone-list-row')}</script>`;

  return wrapPage(data, 'browse', 'Contacts', 'contacts', body);
}

export function formatCalendarPage(data: PhoneBrowseExportData): string {
  const rows = data.calendar
    .map((event) => {
      const search = escapeHtml(
        [event.title, event.location ?? '', event.notes ?? ''].join(' ').toLowerCase(),
      );
      const when = escapeHtml(formatDateRange(event.startMs, event.endMs, event.allDay));
      const locationLine = event.location
        ? `<div class="phone-list-meta">${escapeHtml(event.location)}</div>`
        : '';
      const notesLine = event.notes?.trim()
        ? `<div class="phone-list-preview">${escapeHtml(event.notes.trim())}</div>`
        : '';
      return (
        `<div class="phone-list-item static" data-search="${search}">` +
        `<div class="phone-list-title">${escapeHtml(event.title)}</div>` +
        `<div class="phone-list-meta">${when}</div>` +
        locationLine +
        notesLine +
        `</div>`
      );
    })
    .join('\n');

  const body = `<div class="phone-pane">
    <div class="phone-pane-toolbar">
      <input type="search" id="phone-search" class="phone-search-field"
        placeholder="Search events…" autocomplete="off" aria-label="Search calendar">
      <span class="phone-pane-meta">${data.calendar.length.toLocaleString()} events</span>
    </div>
    <p class="search-status" id="search-status" aria-live="polite"></p>
    <div class="phone-list" id="phone-list">
${rows || '<div class="phone-empty">No calendar events found.</div>'}
    </div>
  </div>
  <script>${buildSearchScript('#phone-list', '.phone-list-item')}</script>`;

  return wrapPage(data, 'browse', 'Calendar', 'calendar', body);
}

export function formatMailPage(data: PhoneBrowseExportData): string {
  const rows = data.mail
    .map((email) => {
      const search = escapeHtml(
        [email.subject, email.from ?? '', email.to ?? '', email.preview ?? '']
          .join(' ')
          .toLowerCase(),
      );
      const metaParts: string[] = [];
      if (email.from) metaParts.push(`From: ${escapeHtml(email.from)}`);
      if (email.dateMs) metaParts.push(escapeHtml(formatDate(email.dateMs)));
      const preview = email.preview?.trim()
        ? `<div class="phone-list-preview">${escapeHtml(email.preview.trim())}</div>`
        : '';
      return (
        `<div class="phone-list-item static" data-search="${search}">` +
        `<div class="phone-list-title">${escapeHtml(email.subject)}</div>` +
        `<div class="phone-list-meta">${metaParts.join(' · ')}</div>` +
        preview +
        `</div>`
      );
    })
    .join('\n');

  const body = `<div class="phone-pane">
    <div class="phone-pane-toolbar">
      <input type="search" id="phone-search" class="phone-search-field"
        placeholder="Search email…" autocomplete="off" aria-label="Search email">
      <span class="phone-pane-meta">${data.mail.length.toLocaleString()} messages</span>
    </div>
    <p class="search-status" id="search-status" aria-live="polite"></p>
    <div class="phone-list" id="phone-list">
${rows || '<div class="phone-empty">No email found.</div>'}
    </div>
  </div>
  <script>${buildSearchScript('#phone-list', '.phone-list-item')}</script>`;

  return wrapPage(data, 'browse', 'Email', 'mail', body);
}

export function formatBrowserHistoryPage(data: PhoneBrowseExportData): string {
  const rows = data.browserHistory
    .map((entry) => {
      const title = entry.title?.trim() || entry.url;
      const search = escapeHtml(
        [title, entry.url, entry.sourceLabel].join(' ').toLowerCase(),
      );
      const visitMeta = [
        escapeHtml(formatDate(entry.visitedMs)),
        escapeHtml(entry.sourceLabel),
        entry.visitCount !== undefined ? `${entry.visitCount} visits` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return (
        `<div class="phone-list-item static" data-search="${search}">` +
        `<div class="phone-list-title">${escapeHtml(title)}</div>` +
        `<div class="phone-list-preview"><a href="${escapeHtml(entry.url)}" rel="noopener noreferrer">${escapeHtml(entry.url)}</a></div>` +
        `<div class="phone-list-meta">${visitMeta}</div>` +
        `</div>`
      );
    })
    .join('\n');

  const body = `<div class="phone-pane">
    <div class="phone-pane-toolbar">
      <input type="search" id="phone-search" class="phone-search-field"
        placeholder="Search history…" autocomplete="off" aria-label="Search browser history">
      <span class="phone-pane-meta">${data.browserHistory.length.toLocaleString()} visits</span>
    </div>
    <p class="search-status" id="search-status" aria-live="polite"></p>
    <div class="phone-list" id="phone-list">
${rows || '<div class="phone-empty">No browser history found.</div>'}
    </div>
  </div>
  <script>${buildSearchScript('#phone-list', '.phone-list-item')}</script>`;

  return wrapPage(data, 'browse', 'History', 'browser-history', body);
}

function assignUniqueSlugs(
  items: { key: string; base: string }[],
): Map<string, string> {
  const used = new Map<string, number>();
  const result = new Map<string, string>();
  for (const item of items) {
    let slug = item.base;
    const count = used.get(slug) ?? 0;
    if (count > 0) slug = `${slug}-${count + 1}`;
    used.set(item.base, count + 1);
    result.set(item.key, slug);
  }
  return result;
}

export function formatNotesIndex(
  data: PhoneBrowseExportData,
  noteSlugs: Map<string, string>,
): string {
  const rows = data.notes
    .map((note) => {
      const slug = noteSlugs.get(note.id) ?? makeBrowseSlug(note.title || 'Untitled', `note-${note.id}`);
      const search = escapeHtml(
        [note.title, note.body ?? ''].join(' ').toLowerCase(),
      );
      const meta = note.modifiedMs
        ? escapeHtml(formatDate(note.modifiedMs))
        : '';
      const preview = note.body?.trim()
        ? escapeHtml(note.body.trim().slice(0, 120))
        : '';
      return (
        `<a class="phone-list-row" href="${escapeHtml(slug)}.html" data-search="${search}">` +
        `<span class="phone-list-avatar" aria-hidden="true">📝</span>` +
        `<span class="phone-list-row-body">` +
        `<div class="phone-list-title">${escapeHtml(note.title || 'Untitled')}</div>` +
        `${preview ? `<div class="phone-list-preview">${preview}</div>` : ''}` +
        `${meta ? `<div class="phone-list-meta">${meta}</div>` : ''}` +
        `</span></a>`
      );
    })
    .join('\n');

  const body = `<div class="phone-pane">
    <div class="phone-pane-toolbar">
      <input type="search" id="phone-search" class="phone-search-field"
        placeholder="Search notes…" autocomplete="off" aria-label="Search notes">
      <span class="phone-pane-meta">${data.notes.length.toLocaleString()} notes</span>
    </div>
    <p class="search-status" id="search-status" aria-live="polite"></p>
    <div class="phone-list" id="phone-list">
${rows || '<div class="phone-empty">No notes found.</div>'}
    </div>
  </div>
  <script>${buildSearchScript('#phone-list', '.phone-list-row')}</script>`;

  return wrapPage(data, 'browse-nested', 'Notes', 'notes', body);
}

export function formatNotePage(data: PhoneBrowseExportData, note: PhoneNote): string {
  const modified = note.modifiedMs
    ? `<div class="phone-list-meta">Modified ${escapeHtml(formatDate(note.modifiedMs))}</div>`
    : '';
  const body = note.body?.trim()
    ? `<div class="phone-note-body">${escapeHtml(note.body.trim())}</div>`
    : '<div class="phone-empty">This note has no body text.</div>';

  const pageBody = `<div class="phone-pane">
    <a class="phone-detail-back" href="index.html">← Notes</a>
    <div class="phone-detail">
      <h2 style="margin:0 0 8px;">${escapeHtml(note.title || 'Untitled')}</h2>
      ${modified}
      ${body}
    </div>
  </div>`;

  return wrapPage(data, 'browse-nested', note.title || 'Untitled', 'notes', pageBody);
}

function isBrowserPlayableVideo(fileName: string): boolean {
  const ext = path.extname(fileName).toLowerCase();
  return ext === '.mp4' || ext === '.m4v' || ext === '.webm';
}

export function formatMediaGridPage(
  data: PhoneBrowseExportData,
  category: 'camera-roll' | 'music',
  items: PhoneBrowseMediaItem[],
): string {
  const title = PHONE_CATEGORY_LABELS[category];
  const cards = items
    .map((item) => {
      const rel = relFromDepth('browse', item.relativePath);
      const search = escapeHtml(item.fileName.toLowerCase());
      const ext = path.extname(item.fileName).toLowerCase();
      const isImage = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic', '.bmp'].includes(ext);
      const media = isImage
        ? `<img src="${escapeHtml(rel)}" alt="${escapeHtml(item.fileName)}" loading="lazy">`
        : isBrowserPlayableVideo(item.fileName)
          ? `<video src="${escapeHtml(rel)}" controls preload="metadata"></video>`
          : `<div class="photo-card-body"><div class="photo-card-caption">${escapeHtml(item.fileName)}</div></div>`;
      return (
        `<a class="photo-card" href="${escapeHtml(rel)}" data-search="${search}" target="_blank" rel="noopener">` +
        media +
        `<div class="photo-card-body"><div class="photo-card-caption">${escapeHtml(item.fileName)}</div></div>` +
        `</a>`
      );
    })
    .join('\n');

  const body = `<div class="phone-pane">
    <div class="phone-pane-toolbar">
      <input type="search" id="phone-search" class="phone-search-field"
        placeholder="Search files…" autocomplete="off" aria-label="Search media">
      <span class="phone-pane-meta">${items.length.toLocaleString()} files</span>
    </div>
    <p class="search-status" id="search-status" aria-live="polite"></p>
    <div class="photo-grid" id="phone-list">
${cards || '<div class="phone-empty">No media files found.</div>'}
    </div>
  </div>
  <script>${buildSearchScript('#phone-list', '.photo-card')}</script>`;

  return wrapPage(data, 'browse', title, category, body);
}

export function writePhoneBrowseHtml(rootDir: string, data: PhoneBrowseExportData): void {
  const assetsDir = path.join(rootDir, 'assets');
  const browseDir = path.join(rootDir, 'browse');
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.mkdirSync(browseDir, { recursive: true });

  fs.writeFileSync(path.join(assetsDir, 'phone.css'), formatPhoneExportCss(), 'utf8');
  fs.writeFileSync(path.join(assetsDir, 'phone.js'), formatPhoneBrowseScript(), 'utf8');
  fs.writeFileSync(path.join(rootDir, 'index.html'), formatPhoneIndex(data), 'utf8');

  if (data.categories.includes('messages')) {
    const messagesDir = path.join(browseDir, 'messages');
    fs.mkdirSync(messagesDir, { recursive: true });
    fs.writeFileSync(
      path.join(messagesDir, 'index.html'),
      formatMessagesIndex(data),
      'utf8',
    );
    for (const conversation of data.conversations) {
      fs.writeFileSync(
        path.join(messagesDir, `${conversation.chatDirName}.html`),
        formatConversationPage(data, conversation),
        'utf8',
      );
    }
  }

  if (data.categories.includes('contacts')) {
    fs.writeFileSync(
      path.join(browseDir, 'contacts.html'),
      formatContactsPage(data),
      'utf8',
    );
  }

  if (data.categories.includes('calendar')) {
    fs.writeFileSync(
      path.join(browseDir, 'calendar.html'),
      formatCalendarPage(data),
      'utf8',
    );
  }

  if (data.categories.includes('notes')) {
    const notesDir = path.join(browseDir, 'notes');
    fs.mkdirSync(notesDir, { recursive: true });
    const noteSlugs = assignUniqueSlugs(
      data.notes.map((note) => ({
        key: note.id,
        base: makeBrowseSlug(note.title || 'Untitled', `note-${note.id}`),
      })),
    );
    fs.writeFileSync(
      path.join(notesDir, 'index.html'),
      formatNotesIndex(data, noteSlugs),
      'utf8',
    );
    for (const note of data.notes) {
      const slug = noteSlugs.get(note.id)!;
      fs.writeFileSync(
        path.join(notesDir, `${slug}.html`),
        formatNotePage(data, note),
        'utf8',
      );
    }
  }

  if (data.categories.includes('mail')) {
    fs.writeFileSync(path.join(browseDir, 'mail.html'), formatMailPage(data), 'utf8');
  }

  if (data.categories.includes('browser-history')) {
    fs.writeFileSync(
      path.join(browseDir, 'browser-history.html'),
      formatBrowserHistoryPage(data),
      'utf8',
    );
  }

  if (data.categories.includes('camera-roll')) {
    fs.writeFileSync(
      path.join(browseDir, 'camera-roll.html'),
      formatMediaGridPage(data, 'camera-roll', data.cameraRoll),
      'utf8',
    );
  }

  if (data.categories.includes('music')) {
    fs.writeFileSync(
      path.join(browseDir, 'music.html'),
      formatMediaGridPage(data, 'music', data.music),
      'utf8',
    );
  }
}

export function resolveBrowsePlatform(
  location: { kind?: string },
  platform?: PhonePlatformId,
): PhonePlatformId {
  if (platform === 'ios' || platform === 'android') return platform;
  if (location.kind === 'android-backup') return 'android';
  return 'ios';
}
