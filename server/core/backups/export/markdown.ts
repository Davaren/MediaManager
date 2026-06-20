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

function formatDate(ms: number): string {
  return new Date(ms).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function escapeMd(text: string): string {
  return text.replace(/([\\`*_{}[\]()#+\-.!|>])/g, '\\$1');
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

export interface AttachmentRef {
  attachmentId?: number;
  fileName?: string;
  mimeType?: string;
  relativePath?: string;
  notIndexed?: boolean;
}

export function formatExportReadme(options: {
  mode: 'single' | 'merge';
  primaryLocation?: ManagedLocation;
  sources?: { deviceName?: string; lastBackupDate?: string }[];
  exportedAt: Date;
  counts: { category: string; count: number }[];
  media?: { saved: number; skippedDupes: number; failed: number };
}): string {
  const { mode, primaryLocation, sources, exportedAt, counts, media } = options;
  const isMerge = mode === 'merge';

  const lines: string[] = [
    '---',
    isMerge
      ? `sources: ${sources?.length ?? 0}`
      : `device: ${primaryLocation?.backupMeta?.deviceName ?? primaryLocation?.label ?? 'Phone backup'}`,
    `exported: ${exportedAt.toISOString()}`,
    '---',
    '',
    isMerge ? '# Merged Phone Backup Export' : '# Phone Backup Export',
    '',
    isMerge
      ? 'Merged and deduplicated by Media Manager.'
      : 'Exported by Media Manager.',
    '',
    'Open `index.html` in a web browser to browse this export interactively.',
    '',
  ];

  if (isMerge && sources?.length) {
    lines.push('## Source backups', '');
    for (const source of sources) {
      const label = source.deviceName ?? 'Phone backup';
      const date = source.lastBackupDate ? ` (${source.lastBackupDate})` : '';
      lines.push(`- ${label}${date}`);
    }
    lines.push('');
  } else if (primaryLocation) {
    const meta = primaryLocation.backupMeta;
    if (meta?.deviceName) lines.push(`- **Device:** ${meta.deviceName}`);
    if (meta?.productVersion) lines.push(`- **OS version:** ${meta.productVersion}`);
    if (meta?.lastBackupDate) lines.push(`- **Last backup:** ${meta.lastBackupDate}`);
  }

  lines.push(`- **Export date:** ${formatDate(exportedAt.getTime())}`, '');

  if (counts.length > 0) {
    lines.push('## Contents', '', '| Category | Count |', '| --- | ---: |');
    for (const { category, count } of counts) {
      lines.push(`| ${category} | ${count} |`);
    }
    lines.push('');
  }

  if (isMerge && media) {
    lines.push(
      '## Media deduplication',
      '',
      `- **Copied:** ${media.saved}`,
      `- **Skipped (duplicate content):** ${media.skippedDupes}`,
      `- **Failed:** ${media.failed}`,
      '',
    );
  }

  lines.push(
    '## Notes',
    '',
    ...(isMerge
      ? [
          '- Duplicate media files (identical content) were copied once.',
          '- Phone-data records were merged using content-based keys; newer backups take precedence when keys match.',
        ]
      : []),
    '- Mail entries include headers and preview/snippet text only; full email bodies are not available from the backup readers.',
    '- Message attachments that were not indexed during scan are listed by filename but not copied.',
    '',
  );

  return lines.join('\n');
}

export function formatConversationMd(
  chat: PhoneChatSummary,
  messages: PhoneMessage[],
  attachmentRefs: Map<string, AttachmentRef[]>,
): string {
  const lines: string[] = [`# ${escapeMd(chat.title)}`, ''];

  if (chat.lastMessageAt) {
    lines.push(`*Last message: ${formatDate(chat.lastMessageAt)}*`, '');
  }

  for (const msg of messages) {
    const sender = msg.isFromMe
      ? 'Me'
      : msg.partyName ?? msg.handle ?? 'Unknown';
    const senderLabel = msg.handle && !msg.isFromMe && msg.partyName
      ? `${msg.partyName} (${msg.handle})`
      : sender;

    lines.push(`## ${formatDate(msg.dateMs)} — ${escapeMd(senderLabel)}`, '');

    if (msg.text?.trim()) {
      lines.push(msg.text.trim(), '');
    }

    const refs = attachmentRefs.get(String(msg.id)) ?? [];
    for (const ref of refs) {
      if (ref.relativePath) {
        const isImage = ref.mimeType?.startsWith('image/');
        const label = ref.fileName ?? pathBasename(ref.relativePath);
        if (isImage) {
          lines.push(`![${escapeMd(label)}](${ref.relativePath})`, '');
        } else {
          lines.push(`[${escapeMd(label)}](${ref.relativePath})`, '');
        }
      } else if (ref.notIndexed) {
        const label = ref.fileName ?? 'attachment';
        lines.push(`> Attachment: ${escapeMd(label)} (not indexed)`, '');
      }
    }
  }

  return lines.join('\n');
}

function pathBasename(p: string): string {
  const parts = p.split(/[/\\]/);
  return parts[parts.length - 1] ?? p;
}

export function formatContactsMd(contacts: PhoneContact[]): string {
  const lines: string[] = ['# Contacts', '', `*${contacts.length} contact(s)*`, ''];

  for (const contact of contacts) {
    lines.push(`## ${escapeMd(contact.displayName)}`, '');
    if (contact.phones?.length) {
      lines.push('**Phone:**');
      for (const phone of contact.phones) lines.push(`- ${phone}`);
      lines.push('');
    }
    if (contact.emails?.length) {
      lines.push('**Email:**');
      for (const email of contact.emails) lines.push(`- ${email}`);
      lines.push('');
    }
    if (contact.organization) {
      lines.push(`**Organization:** ${contact.organization}`, '');
    }
  }

  return lines.join('\n');
}

export function formatCalendarMd(events: PhoneCalendarEvent[]): string {
  const lines: string[] = ['# Calendar', '', `*${events.length} event(s)*`, ''];

  for (const event of events) {
    lines.push(`## ${escapeMd(event.title)}`, '');
    lines.push(`**When:** ${formatDateRange(event.startMs, event.endMs, event.allDay)}`);
    if (event.location) lines.push(`**Location:** ${event.location}`);
    if (event.notes) {
      lines.push('', event.notes);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function formatNoteMd(note: PhoneNote): string {
  const lines: string[] = [`# ${escapeMd(note.title || 'Untitled')}`, ''];
  if (note.modifiedMs) {
    lines.push(`*Modified: ${formatDate(note.modifiedMs)}*`, '');
  }
  if (note.body?.trim()) {
    lines.push(note.body.trim(), '');
  }
  return lines.join('\n');
}

export function formatMailMd(emails: PhoneEmail[]): string {
  const lines: string[] = ['# Email', '', `*${emails.length} message(s)*`, ''];

  for (const email of emails) {
    lines.push(`## ${escapeMd(email.subject)}`, '');
    if (email.from) lines.push(`**From:** ${email.from}`);
    if (email.to) lines.push(`**To:** ${email.to}`);
    if (email.dateMs) lines.push(`**Date:** ${formatDate(email.dateMs)}`);
    if (email.preview) {
      lines.push('', email.preview);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function formatBrowserHistoryMd(entries: PhoneBrowserHistoryEntry[]): string {
  const lines: string[] = ['# Browser history', '', `*${entries.length} visit(s)*`, ''];

  for (const entry of entries) {
    const title = entry.title?.trim() || entry.url;
    lines.push(`## ${escapeMd(title)}`, '');
    lines.push(`**URL:** ${entry.url}`);
    lines.push(`**Visited:** ${formatDate(entry.visitedMs)}`);
    lines.push(`**Browser:** ${entry.sourceLabel}`);
    if (entry.visitCount !== undefined) {
      lines.push(`**Visit count:** ${entry.visitCount}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
