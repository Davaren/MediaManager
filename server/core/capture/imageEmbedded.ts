import type { EmbeddedCaptureHint } from '../../../src/shared/captureTaken';

function dateToMs(value: unknown): number | undefined {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : undefined;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value > 1e12 ? Math.round(value) : Math.round(value * 1000);
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) && ms > 0 ? ms : undefined;
  }
  return undefined;
}

function applySubSec(baseMs: number, subSec: unknown): number {
  if (typeof subSec !== 'string' && typeof subSec !== 'number') return baseMs;
  const frac = parseFloat(String(subSec));
  if (!Number.isFinite(frac) || frac < 0 || frac >= 1) return baseMs;
  return baseMs + Math.round(frac * 1000);
}

function iptcDateMs(data: Record<string, unknown>): number | undefined {
  const date =
    data.DigitalCreationDate ??
    data.DateCreated ??
    data['Iptc.Application2.DateCreated'];
  const time =
    data.DigitalCreationTime ??
    data.TimeCreated ??
    data['Iptc.Application2.TimeCreated'];
  if (typeof date !== 'string' || !date.trim()) return undefined;
  const datePart = date.trim().replace(/-/g, ':').slice(0, 10);
  const timePart =
    typeof time === 'string' && time.trim()
      ? time.trim().replace(/^(\d{2})(\d{2})(\d{2})/, '$1:$2:$3')
      : '00:00:00';
  const ms = Date.parse(`${datePart.replace(/:/g, '-')}T${timePart}`);
  return Number.isFinite(ms) && ms > 0 ? ms : undefined;
}

function xmpDateMs(data: Record<string, unknown>): number | undefined {
  return dateToMs(
    data['photoshop:DateCreated'] ??
      data.DateCreated ??
      data.CreateDate ??
      data['xmp:CreateDate'],
  );
}

/**
 * Hierarchical capture date from EXIF/XMP/IPTC — never min() across unrelated tags.
 */
export function captureDateFromExifRecord(
  data: Record<string, unknown> | undefined,
): EmbeddedCaptureHint | undefined {
  if (!data) return undefined;

  const dto = dateToMs(data.DateTimeOriginal);
  if (dto !== undefined) {
    return {
      ms: applySubSec(dto, data.SubSecTimeOriginal),
      source: 'exif_datetime_original',
    };
  }

  const create = dateToMs(data.CreateDate);
  if (create !== undefined) {
    return { ms: create, source: 'exif_create_date' };
  }

  const xmp = xmpDateMs(data);
  if (xmp !== undefined) {
    return { ms: xmp, source: 'xmp_create_date' };
  }

  const iptc = iptcDateMs(data);
  if (iptc !== undefined) {
    return { ms: iptc, source: 'iptc_create_date' };
  }

  return undefined;
}

export const IMAGE_EMBEDDED_EXIF_PICK = [
  'DateTimeOriginal',
  'SubSecTimeOriginal',
  'CreateDate',
  'DigitalCreationDate',
  'DigitalCreationTime',
  'DateCreated',
  'TimeCreated',
  'photoshop:DateCreated',
  'xmp:CreateDate',
] as const;
