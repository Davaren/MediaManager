import type { PhoneCategory, PhoneCategoryIssue } from '../../../shared/types';

export const PHONE_CATEGORY_LABELS: Record<PhoneCategory, string> = {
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

export const PHONE_CATEGORY_ORDER: PhoneCategory[] = [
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

export function categoryIcon(category: PhoneCategory): string {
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
    case 'calls':
      return '📞';
    case 'voicemail':
      return '📩';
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

export function unavailableReasonFor(
  category: PhoneCategory,
  unavailable?: PhoneCategoryIssue[],
): string | undefined {
  return unavailable?.find((u) => u.category === category)?.reason;
}

export function initialsFromTitle(title: string): string {
  const parts = title.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
