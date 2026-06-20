import * as crypto from 'crypto';
import type {
  ManagedLocation,
  PhoneBrowserHistoryEntry,
  PhoneCalendarEvent,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessage,
  PhoneNote,
} from '../../../../src/shared/types';

export function hashText(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

export function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

export function contactDedupKey(contact: PhoneContact): string {
  const phones = (contact.phones ?? []).map(normalizePhone).filter(Boolean).sort().join(',');
  const emails = (contact.emails ?? [])
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(',');
  const name = contact.displayName.trim().toLowerCase();
  return `${phones}|${emails}|${name}`;
}

export function calendarEventDedupKey(event: PhoneCalendarEvent): string {
  return `${event.title.trim().toLowerCase()}|${event.startMs}|${event.endMs ?? ''}|${event.allDay ? 1 : 0}`;
}

export function noteDedupKey(note: PhoneNote): string {
  const title = (note.title || 'Untitled').trim().toLowerCase();
  const bodyHash = hashText(note.body ?? '');
  return `${title}|${bodyHash}`;
}

export function mailDedupKey(email: PhoneEmail): string {
  const from = (email.from ?? '').trim().toLowerCase();
  const subject = email.subject.trim().toLowerCase();
  const previewHash = hashText(email.preview ?? '');
  return `${email.dateMs ?? 0}|${from}|${subject}|${previewHash}`;
}

export function browserHistoryDedupKey(entry: PhoneBrowserHistoryEntry): string {
  return `${entry.url}|${entry.visitedMs}`;
}

export function chatDedupKey(chat: PhoneChatSummary, messages: PhoneMessage[]): string {
  const title = chat.title.trim().toLowerCase();
  const handles = [
    ...new Set(
      messages
        .map((m) => (m.handle ?? '').trim().toLowerCase())
        .filter(Boolean),
    ),
  ]
    .sort()
    .join(',');
  return `${title}|${handles}`;
}

export function messageDedupKey(
  chatKey: string,
  msg: PhoneMessage,
  attachmentSha256s: string[],
): string {
  const textHash = hashText(msg.text ?? '');
  const attHashes = [...attachmentSha256s].sort().join(',');
  return `${chatKey}|${msg.dateMs}|${textHash}|${msg.isFromMe ? 1 : 0}|${attHashes}`;
}

export function parseBackupDate(location: ManagedLocation): number {
  const raw = location.backupMeta?.lastBackupDate;
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function sortBackupsNewestFirst(locations: ManagedLocation[]): ManagedLocation[] {
  return [...locations].sort((a, b) => {
    const dateDiff = parseBackupDate(b) - parseBackupDate(a);
    if (dateDiff !== 0) return dateDiff;
    return (a.label ?? a.path).localeCompare(b.label ?? b.path);
  });
}
