import * as path from 'path';
import { captureDateFromExifRecord } from './capture/imageEmbedded';
import { parseExif } from './exifrRead';
import { supportsExifDate } from '../../src/shared/mediaExtensions';

/** @deprecated Use captureDateFromExifRecord — returns ms only for legacy callers. */
export function earliestExifDateMsFromRecord(
  data: Record<string, unknown> | undefined,
): number | undefined {
  return captureDateFromExifRecord(data)?.ms;
}

/** Read capture date from EXIF when present (DateTimeOriginal hierarchy). */
export async function readExifDateTakenMs(filePath: string, ext?: string): Promise<number | undefined> {
  const lower = (ext ?? path.extname(filePath)).toLowerCase();
  if (!supportsExifDate(lower)) return undefined;

  try {
    const data = (await parseExif(filePath, {
      pick: ['DateTimeOriginal', 'SubSecTimeOriginal', 'CreateDate'],
      reviveValues: true,
    })) as Record<string, unknown> | undefined;
    return captureDateFromExifRecord(data)?.ms;
  } catch {
    return undefined;
  }
}
