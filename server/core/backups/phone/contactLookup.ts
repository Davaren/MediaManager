import type { PhoneContact } from '../../../../src/shared/types';

export type ContactNameIndex = Map<string, string>;

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function phoneLookupKeys(phone: string): string[] {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return [];
  const keys = new Set<string>([digits]);
  if (digits.length === 11 && digits.startsWith('1')) keys.add(digits.slice(1));
  if (digits.length >= 10) keys.add(digits.slice(-10));
  return [...keys];
}

function indexPhone(index: ContactNameIndex, phone: string, name: string): void {
  for (const key of phoneLookupKeys(phone)) {
    if (!index.has(key)) index.set(key, name);
  }
}

function indexEmail(index: ContactNameIndex, email: string, name: string): void {
  const key = normalizeEmail(email);
  if (key && !index.has(key)) index.set(key, name);
}

export function buildContactNameIndex(contacts: PhoneContact[]): ContactNameIndex {
  const index: ContactNameIndex = new Map();
  for (const contact of contacts) {
    const name = contact.displayName?.trim();
    if (!name || name === 'Unknown') continue;
    for (const phone of contact.phones ?? []) indexPhone(index, phone, name);
    for (const email of contact.emails ?? []) indexEmail(index, email, name);
  }
  return index;
}

export function contactHandleKeys(contact: PhoneContact): Set<string> {
  const keys = new Set<string>();
  for (const phone of contact.phones ?? []) {
    for (const key of phoneLookupKeys(phone)) keys.add(key);
  }
  for (const email of contact.emails ?? []) {
    const key = normalizeEmail(email);
    if (key) keys.add(key);
  }
  return keys;
}

export function handleMatchesContactKeys(
  handle: string | undefined,
  keys: Set<string>,
): boolean {
  if (!handle?.trim() || keys.size === 0) return false;

  const trimmed = handle.trim();
  if (trimmed.includes('@')) {
    return keys.has(normalizeEmail(trimmed));
  }

  for (const key of phoneLookupKeys(trimmed)) {
    if (keys.has(key)) return true;
  }
  return false;
}

export function resolveHandleToName(handle: string, index: ContactNameIndex): string | undefined {
  const trimmed = handle.trim();
  if (!trimmed || index.size === 0) return undefined;

  if (trimmed.includes('@')) {
    return index.get(normalizeEmail(trimmed));
  }

  for (const key of phoneLookupKeys(trimmed)) {
    const name = index.get(key);
    if (name) return name;
  }
  return undefined;
}

function looksLikeHandle(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.includes('@')) return true;
  return /^\+?[\d\s().-]{7,}$/.test(trimmed);
}

/** Resolve a chat title or group label using contact names when handles are recognized. */
export function resolvePartyLabel(label: string, index: ContactNameIndex): string {
  const trimmed = label.trim();
  if (!trimmed || index.size === 0) return label;

  if (trimmed.includes(',')) {
    const parts = trimmed.split(',').map((part) => part.trim()).filter(Boolean);
    const resolved = parts.map((part) =>
      looksLikeHandle(part) ? (resolveHandleToName(part, index) ?? part) : part,
    );
    return resolved.join(', ');
  }

  if (!looksLikeHandle(trimmed)) return label;
  return resolveHandleToName(trimmed, index) ?? label;
}
