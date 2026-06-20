import { openReadonlyDatabase } from '../../../sqlite/readonlyDb';
import type { PhoneDbKey, PhonePlatformId } from '../../../../../src/shared/types';
import { androidPhonePlatform } from './android';
import { iosPhonePlatform } from './ios';
import type { PhoneDataPlatform } from './types';

const PLATFORMS: Record<PhonePlatformId, PhoneDataPlatform> = {
  ios: iosPhonePlatform,
  android: androidPhonePlatform,
};

export function getPhonePlatform(id: PhonePlatformId): PhoneDataPlatform {
  return PLATFORMS[id];
}

export function detectPhoneSchema(
  platformId: PhonePlatformId,
  dbPath: string,
  category: PhoneDbKey,
): string | null {
  return getPhonePlatform(platformId).detectSchema(dbPath, category);
}

export function detectPhoneSchemasForPaths(
  platformId: PhonePlatformId,
  paths: Partial<Record<PhoneDbKey, string | null>>,
): Partial<Record<PhoneDbKey, string>> {
  const platform = getPhonePlatform(platformId);
  const schemas: Partial<Record<PhoneDbKey, string>> = {};
  for (const [key, dbPath] of Object.entries(paths) as [PhoneDbKey, string | null | undefined][]) {
    if (!dbPath) continue;
    const schemaId = platform.detectSchema(dbPath, key);
    if (schemaId) schemas[key] = schemaId;
  }
  return schemas;
}

export async function openPhoneDbForDetect(dbPath: string) {
  try {
    return openReadonlyDatabase(dbPath);
  } catch {
    return null;
  }
}

export type { PhoneDataPlatform, DetectedPhoneSchema, PhoneSchemaHandler } from './types';
export { pickSchemaHandler, schemaId } from './types';
