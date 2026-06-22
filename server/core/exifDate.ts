import * as path from 'path';
import { parseExif } from './exifrRead';
import { supportsExifDate } from '../../src/shared/mediaExtensions';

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

/** Read capture date from EXIF when present. */
export async function readExifDateTakenMs(filePath: string, ext?: string): Promise<number | undefined> {
  const lower = (ext ?? path.extname(filePath)).toLowerCase();
  if (!supportsExifDate(lower)) return undefined;

  try {
    const data = (await parseExif(filePath, {
      pick: ['DateTimeOriginal', 'CreateDate', 'ModifyDate'],
      reviveValues: true,
    })) as Record<string, unknown> | undefined;
    return (
      dateToMs(data?.DateTimeOriginal) ??
      dateToMs(data?.CreateDate) ??
      dateToMs(data?.ModifyDate)
    );
  } catch {
    return undefined;
  }
}
