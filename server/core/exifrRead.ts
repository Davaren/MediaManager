import exifr from 'exifr';

type ExifrParseOptions = NonNullable<Parameters<typeof exifr.parse>[1]>;

/** Whole-file reads avoid exifr's chunked fs FileHandle (DEP0137 when close is not awaited). */
const WHOLE_FILE_READ = { chunked: false } as ExifrParseOptions & { chunked: boolean };

export function parseExif(
  filePath: string,
  options?: ExifrParseOptions,
): ReturnType<typeof exifr.parse> {
  return exifr.parse(filePath, { ...WHOLE_FILE_READ, ...options });
}

export function readExifGps(
  filePath: string,
): Promise<{ latitude?: number; longitude?: number } | undefined> {
  return exifr.parse(filePath, {
    ...WHOLE_FILE_READ,
    gps: true,
    pick: ['latitude', 'longitude'],
  }) as Promise<{ latitude?: number; longitude?: number } | undefined>;
}
