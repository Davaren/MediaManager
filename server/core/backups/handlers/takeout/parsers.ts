import type { PhoneCalendarEvent, PhoneContact, PhoneEmail, PhoneNote } from '../../../../src/shared/types';

export function parseVcardFile(content: string): PhoneContact[] {
  const contacts: PhoneContact[] = [];
  const cards = content.split(/BEGIN:VCARD/i).slice(1);
  let id = 0;
  for (const block of cards) {
    const card = `BEGIN:VCARD${block}`;
    const fn = card.match(/^FN(?:;[^:]*)?:(.+)$/im)?.[1]?.trim();
    const n = card.match(/^N(?:;[^:]*)?:(.+)$/im)?.[1]?.trim();
    const org = card.match(/^ORG(?:;[^:]*)?:(.+)$/im)?.[1]?.trim();
    const phones = [...card.matchAll(/^TEL(?:;[^:]*)?:(.+)$/gim)].map((m) => m[1].trim());
    const emails = [...card.matchAll(/^EMAIL(?:;[^:]*)?:(.+)$/gim)].map((m) => m[1].trim());
    const name =
      fn ||
      (n
        ? n
            .split(';')
            .filter(Boolean)
            .reverse()
            .join(' ')
            .trim()
        : '');
    if (!name && phones.length === 0 && emails.length === 0) continue;
    contacts.push({
      id: String(++id),
      displayName: name || 'Unknown',
      phones: phones.length ? phones : undefined,
      emails: emails.length ? emails : undefined,
      organization: org || undefined,
    });
  }
  return contacts;
}

export function parseIcsFile(content: string): PhoneCalendarEvent[] {
  const events: PhoneCalendarEvent[] = [];
  const blocks = content.split(/BEGIN:VEVENT/i).slice(1);
  let id = 0;
  for (const block of blocks) {
    const get = (key: string) => block.match(new RegExp(`^${key}(?:;[^:]*)?:(.+)$`, 'im'))?.[1]?.trim();
    const dtStart = get('DTSTART');
    const dtEnd = get('DTEND');
    const summary = get('SUMMARY');
    const location = get('LOCATION');
    const description = get('DESCRIPTION');
    if (!dtStart) continue;
    const startMs = parseIcsDate(dtStart);
    events.push({
      id: String(++id),
      title: summary ?? 'Untitled',
      startMs,
      endMs: dtEnd ? parseIcsDate(dtEnd) : undefined,
      location: location ?? undefined,
      notes: description ?? undefined,
      allDay: dtStart.length === 8,
    });
  }
  return events;
}

function parseIcsDate(raw: string): number {
  if (/^\d{8}$/.test(raw)) {
    const y = parseInt(raw.slice(0, 4), 10);
    const m = parseInt(raw.slice(4, 6), 10) - 1;
    const d = parseInt(raw.slice(6, 8), 10);
    return Date.UTC(y, m, d);
  }
  if (/^\d{8}T\d{6}Z?$/.test(raw)) {
    const y = parseInt(raw.slice(0, 4), 10);
    const mo = parseInt(raw.slice(4, 6), 10) - 1;
    const d = parseInt(raw.slice(6, 8), 10);
    const h = parseInt(raw.slice(9, 11), 10);
    const mi = parseInt(raw.slice(11, 13), 10);
    const s = parseInt(raw.slice(13, 15), 10);
    return raw.endsWith('Z')
      ? Date.UTC(y, mo, d, h, mi, s)
      : new Date(y, mo, d, h, mi, s).getTime();
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseMboxHeaders(content: string, limit = 500): PhoneEmail[] {
  const emails: PhoneEmail[] = [];
  const messages = content.split(/^From /m).slice(1);
  let id = 0;
  for (const msg of messages) {
    if (emails.length >= limit) break;
    const headerEnd = msg.search(/\r?\n\r?\n/);
    const headers = headerEnd >= 0 ? msg.slice(0, headerEnd) : msg.slice(0, 2000);
    const subject = headers.match(/^Subject:(.+)$/im)?.[1]?.trim();
    const from = headers.match(/^From:(.+)$/im)?.[1]?.trim();
    const to = headers.match(/^To:(.+)$/im)?.[1]?.trim();
    const dateRaw = headers.match(/^Date:(.+)$/im)?.[1]?.trim();
    const body = headerEnd >= 0 ? msg.slice(headerEnd).trim() : '';
    const preview = body.slice(0, 200).replace(/\s+/g, ' ').trim();
    const dateMs = dateRaw ? Date.parse(dateRaw) : undefined;
    emails.push({
      id: String(++id),
      subject: subject ?? '(No subject)',
      from: from ?? undefined,
      to: to ?? undefined,
      dateMs: Number.isFinite(dateMs) ? dateMs : undefined,
      preview: preview || undefined,
    });
  }
  return emails;
}

export function parseKeepJson(content: string): PhoneNote[] {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return [];
  }
  const notes: PhoneNote[] = [];
  const items = Array.isArray(data) ? data : (data as { notes?: unknown[] })?.notes;
  if (!Array.isArray(items)) return [];
  let id = 0;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = String(rec.title ?? rec.name ?? 'Untitled');
    const body = rec.textContent ?? rec.text ?? rec.body;
    const modified = rec.userEditedTimestampUsec ?? rec.createdTimestampUsec ?? rec.modified;
    notes.push({
      id: String(rec.id ?? ++id),
      title,
      body: typeof body === 'string' ? body : undefined,
      modifiedMs:
        typeof modified === 'number'
          ? modified > 1e12
            ? Math.floor(modified / 1000)
            : modified * 1000
          : undefined,
    });
  }
  return notes;
}
