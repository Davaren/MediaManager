import * as fs from 'fs';
import * as path from 'path';
import type {
  CharacterSheetEraKey,
  CharacterSheetSlot,
  PersonCharacterReferenceSheet,
  PersonCharacterSheetManifest,
  PersonCharacterSheetManifestEntry,
} from '../../../src/shared/characterSheet';
import { createEmptySheetSlots } from './characterSheetSlots';
import { defaultLabelForEraKey } from './characterSheetEraKey';
import { getUserDataDir } from '../paths';

function sheetsRoot(): string {
  const dir = path.join(getUserDataDir(), 'person-character-sheets');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function personSheetsDir(personId: string): string {
  const dir = path.join(sheetsRoot(), personId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function manifestPath(personId: string): string {
  return path.join(personSheetsDir(personId), 'manifest.json');
}

export function eraDir(personId: string, eraKey: CharacterSheetEraKey): string {
  const dir = path.join(personSheetsDir(personId), eraKey);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function sheetJsonPath(personId: string, eraKey: CharacterSheetEraKey): string {
  return path.join(eraDir(personId, eraKey), 'sheet.json');
}

export function panelPath(personId: string, eraKey: CharacterSheetEraKey, slotKey: string): string {
  const panelsDir = path.join(eraDir(personId, eraKey), 'panels');
  fs.mkdirSync(panelsDir, { recursive: true });
  return path.join(panelsDir, `${slotKey}.jpg`);
}

export function panelSourcePath(personId: string, eraKey: CharacterSheetEraKey, slotKey: string): string {
  return path.join(eraDir(personId, eraKey), 'panels', `${slotKey}.source.jpg`);
}

export function panelRelPath(slotKey: string): string {
  return `panels/${slotKey}.jpg`;
}

function readJsonFile<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmp = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

export function readManifest(personId: string): PersonCharacterSheetManifest {
  const existing = readJsonFile<PersonCharacterSheetManifest>(manifestPath(personId));
  if (existing?.personId === personId && Array.isArray(existing.sheets)) {
    return existing;
  }
  return { personId, sheets: [] };
}

export function writeManifest(manifest: PersonCharacterSheetManifest): PersonCharacterSheetManifest {
  const next: PersonCharacterSheetManifest = {
    ...manifest,
    revision: (manifest.revision ?? 0) + 1,
  };
  writeJsonAtomic(manifestPath(manifest.personId), next);
  return next;
}

export function readSheet(
  personId: string,
  eraKey: CharacterSheetEraKey,
): PersonCharacterReferenceSheet | null {
  return readJsonFile<PersonCharacterReferenceSheet>(sheetJsonPath(personId, eraKey));
}

export function writeSheet(sheet: PersonCharacterReferenceSheet): PersonCharacterReferenceSheet {
  writeJsonAtomic(sheetJsonPath(sheet.personId, sheet.eraKey), sheet);
  return sheet;
}

export function countFilledSlots(slots: CharacterSheetSlot[]): number {
  return slots.filter((s) => s.cropRelPath && s.source !== 'empty').length;
}

export function upsertManifestEntry(
  manifest: PersonCharacterSheetManifest,
  sheet: PersonCharacterReferenceSheet,
  label?: string,
): PersonCharacterSheetManifest {
  const entry: PersonCharacterSheetManifestEntry = {
    eraKey: sheet.eraKey,
    label: label?.trim() || defaultLabelForEraKey(sheet.eraKey, sheet.sampling),
    buildMode: sheet.buildMode,
    sampling: sheet.sampling,
    updatedAt: sheet.updatedAt,
    slotFillCount: countFilledSlots(sheet.slots),
  };
  const sheets = manifest.sheets.filter((s) => s.eraKey !== sheet.eraKey);
  sheets.push(entry);
  sheets.sort((a, b) => b.updatedAt - a.updatedAt);
  return writeManifest({ ...manifest, sheets });
}

export function createEmptySheet(
  personId: string,
  eraKey: CharacterSheetEraKey,
  sampling: PersonCharacterReferenceSheet['sampling'] = {},
  buildMode: PersonCharacterReferenceSheet['buildMode'] = 'library_only',
): PersonCharacterReferenceSheet {
  return {
    personId,
    eraKey,
    version: 1,
    buildMode,
    sampling,
    updatedAt: Date.now(),
    slots: createEmptySheetSlots(),
  };
}

export function deleteEraVariant(personId: string, eraKey: CharacterSheetEraKey): void {
  const dir = path.join(personSheetsDir(personId), eraKey);
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

export function listExistingEraKeys(personId: string): CharacterSheetEraKey[] {
  const manifest = readManifest(personId);
  return manifest.sheets.map((s) => s.eraKey);
}

export function resolveActiveEraKey(
  personId: string,
  explicit?: CharacterSheetEraKey,
): CharacterSheetEraKey | undefined {
  if (explicit) return explicit;
  const manifest = readManifest(personId);
  return manifest.activeEraKey;
}

export function panelAbsolutePath(
  personId: string,
  eraKey: CharacterSheetEraKey,
  cropRelPath: string,
): string {
  return path.join(eraDir(personId, eraKey), cropRelPath.replace(/^panels\//, 'panels/'));
}
