import type {
  CharacterSheetEraKey,
  CharacterSheetSamplingOptions,
} from '../../../src/shared/characterSheet';

export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'sheet';
}

export function compactIsoDate(dateArg: string): string {
  const trimmed = dateArg.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed.replace(/-/g, '');
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return trimmed.replace(/\D/g, '').slice(0, 8) || '00000000';
  const d = new Date(parsed);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

export function eraKeyFromSampling(
  sampling: CharacterSheetSamplingOptions = {},
  opts?: { customSlug?: string },
): CharacterSheetEraKey {
  if (opts?.customSlug?.trim()) {
    return `custom-${slugify(opts.customSlug)}`;
  }
  if (sampling.year !== undefined) return `year-${sampling.year}`;
  if (sampling.dateFrom && sampling.dateTo) {
    return `range-${compactIsoDate(sampling.dateFrom)}-${compactIsoDate(sampling.dateTo)}`;
  }
  return 'recent';
}

export function defaultLabelForEraKey(
  eraKey: CharacterSheetEraKey,
  sampling?: CharacterSheetSamplingOptions,
): string {
  if (sampling?.label?.trim()) return sampling.label.trim();
  if (eraKey === 'recent') return 'Most recent';
  if (eraKey.startsWith('year-')) return eraKey.slice('year-'.length);
  if (eraKey.startsWith('range-')) {
    const rest = eraKey.slice('range-'.length);
    const dash = rest.indexOf('-');
    if (dash > 0) {
      const from = rest.slice(0, dash);
      const to = rest.slice(dash + 1);
      return `${formatCompactDate(from)}–${formatCompactDate(to)}`;
    }
  }
  if (eraKey.startsWith('custom-')) {
    return eraKey
      .slice('custom-'.length)
      .split('-')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  return eraKey;
}

function formatCompactDate(compact: string): string {
  if (compact.length === 8) {
    return `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
  }
  return compact;
}

export function validateSamplingScope(
  sampling: CharacterSheetSamplingOptions = {},
  existingEraKeys: CharacterSheetEraKey[] = [],
  customSlug?: string,
  replaceExisting = false,
): { ok: true; eraKey: CharacterSheetEraKey } | { error: string } {
  const hasYear = sampling.year !== undefined;
  const hasRange = Boolean(sampling.dateFrom && sampling.dateTo);
  if (hasYear && hasRange) {
    return { error: 'Specify either calendar year or date range, not both.' };
  }
  if (customSlug?.trim() && !sampling.label?.trim()) {
    return { error: 'Custom era requires a display label.' };
  }
  const eraKey = eraKeyFromSampling(sampling, { customSlug });
  if (!replaceExisting && existingEraKeys.includes(eraKey)) {
    return { error: `A sheet already exists for era "${eraKey}". Set replaceExisting to overwrite.` };
  }
  return { ok: true, eraKey };
}

export function isValidEraKeySegment(value: string): boolean {
  return /^[a-z0-9-]+$/i.test(value) && value.length > 0 && value.length <= 128;
}
