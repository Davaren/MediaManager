import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import type {
  CharacterSheetBuildRequest,
  CharacterSheetEraKey,
  CharacterSheetNormalizeRequest,
  CharacterSheetSlotAssignRequest,
  PersonCharacterReferenceSheet,
  PersonCharacterSheetManifest,
} from '../../../src/shared/characterSheet';
import {
  readManifest,
  readSheet,
  writeManifest,
  deleteEraVariant,
  upsertManifestEntry,
  createEmptySheet,
  panelAbsolutePath,
  eraDir,
} from './characterSheetStorage';
import { defaultLabelForEraKey, validateSamplingScope } from './characterSheetEraKey';
import {
  assignCharacterSheetSlot,
  buildCharacterReferenceSheet,
  type CharacterSheetQueryDeps,
} from './characterReferenceSheet';
import {
  cancelNormalizeTask,
  getNormalizeTask,
  regenerateCharacterSheetSlot,
  startCharacterSheetNormalize,
} from './characterSheetNormalize';
import { CHARACTER_SHEET_SLOT_DEFINITIONS } from './characterSheetSlots';
import { pullCharacterSheetManifestFromDb, pushCharacterSheetManifestToDb } from './characterSheetSync';

export type { CharacterSheetQueryDeps };

export class CharacterSheetService {
  constructor(private deps: CharacterSheetQueryDeps) {}

  listManifest(personId: string): PersonCharacterSheetManifest {
    this.syncManifestFromDb(personId);
    return readManifest(personId);
  }

  getSheet(personId: string, eraKey: CharacterSheetEraKey): PersonCharacterReferenceSheet | null {
    return readSheet(personId, eraKey);
  }

  setActiveEra(personId: string, eraKey: CharacterSheetEraKey): PersonCharacterSheetManifest {
    const manifest = readManifest(personId);
    if (!manifest.sheets.some((s) => s.eraKey === eraKey)) {
      throw new Error(`No sheet variant "${eraKey}" for this person.`);
    }
    const next = writeManifest({ ...manifest, activeEraKey: eraKey });
    pushCharacterSheetManifestToDb(next);
    return next;
  }

  renameLabel(personId: string, eraKey: CharacterSheetEraKey, label: string): PersonCharacterSheetManifest {
    const manifest = readManifest(personId);
    const trimmed = label.trim();
    if (!trimmed) throw new Error('Label cannot be empty.');
    const sheets = manifest.sheets.map((s) =>
      s.eraKey === eraKey ? { ...s, label: trimmed } : s,
    );
    if (!sheets.some((s) => s.eraKey === eraKey)) {
      throw new Error(`No sheet variant "${eraKey}" for this person.`);
    }
    const next = writeManifest({ ...manifest, sheets });
    pushCharacterSheetManifestToDb(next);
    return next;
  }

  deleteVariant(personId: string, eraKey: CharacterSheetEraKey): PersonCharacterSheetManifest {
    const manifest = readManifest(personId);
    deleteEraVariant(personId, eraKey);
    const sheets = manifest.sheets.filter((s) => s.eraKey !== eraKey);
    const activeEraKey =
      manifest.activeEraKey === eraKey ? undefined : manifest.activeEraKey;
    const next = writeManifest({ personId, sheets, activeEraKey });
    pushCharacterSheetManifestToDb(next);
    return next;
  }

  async build(personId: string, request: CharacterSheetBuildRequest) {
    const result = await buildCharacterReferenceSheet(personId, request, this.deps);
    if ('error' in result) return result;
    const manifest = readManifest(personId);
    pushCharacterSheetManifestToDb(manifest);
    return result;
  }

  async assignSlot(
    personId: string,
    eraKey: CharacterSheetEraKey,
    slotKey: string,
    assign: CharacterSheetSlotAssignRequest,
  ) {
    const result = await assignCharacterSheetSlot(personId, eraKey, slotKey, assign, this.deps);
    if ('error' in result) return result;
    const manifest = readManifest(personId);
    pushCharacterSheetManifestToDb(manifest);
    return result;
  }

  async ensureEmptySheet(
    personId: string,
    eraKey: CharacterSheetEraKey,
    sampling: CharacterSheetBuildRequest['sampling'] = {},
  ): Promise<PersonCharacterReferenceSheet> {
    const existing = readSheet(personId, eraKey);
    if (existing) return existing;
    const sheet = createEmptySheet(personId, eraKey, sampling);
    const manifest = readManifest(personId);
    upsertManifestEntry(manifest, sheet, sampling?.label);
    pushCharacterSheetManifestToDb(readManifest(personId));
    return sheet;
  }

  async normalize(
    personId: string,
    eraKey: CharacterSheetEraKey,
    request: CharacterSheetNormalizeRequest,
  ) {
    return startCharacterSheetNormalize(
      personId,
      eraKey,
      {
        backdrop: 'neutral_gray',
        clothingPreset: 'form_fitting_neutral',
        ...request.normalization,
        useCurrentSlots: request.useCurrentSlots ?? true,
        fillMissingOnly: request.fillMissingOnly,
      },
      this.deps,
    );
  }

  getNormalizeProgress(taskId: string) {
    return getNormalizeTask(taskId);
  }

  cancelNormalize(taskId: string) {
    return cancelNormalizeTask(taskId);
  }

  async regenerateSlot(
    personId: string,
    eraKey: CharacterSheetEraKey,
    slotKey: string,
    normalization: CharacterSheetNormalizeRequest['normalization'],
  ) {
    return regenerateCharacterSheetSlot(
      personId,
      eraKey,
      slotKey,
      {
        backdrop: 'neutral_gray',
        clothingPreset: 'form_fitting_neutral',
        ...normalization,
      },
      this.deps,
    );
  }

  async exportComposite(
    personId: string,
    eraKey: CharacterSheetEraKey,
    destPath: string,
  ): Promise<{ path: string }> {
    const sheet = readSheet(personId, eraKey);
    if (!sheet) throw new Error('Character sheet not found.');

    const cellSize = 256;
    const faceCols = 6;
    const bodyCols = 3;
    const exprCols = 4;
    const videoCols = 2;
    const rows = [
      { keys: CHARACTER_SHEET_SLOT_DEFINITIONS.filter((s) => s.category === 'face_angle').map((s) => s.key), cols: faceCols },
      { keys: CHARACTER_SHEET_SLOT_DEFINITIONS.filter((s) => s.category === 'body_pose').map((s) => s.key), cols: bodyCols },
      { keys: CHARACTER_SHEET_SLOT_DEFINITIONS.filter((s) => s.category === 'expression').map((s) => s.key), cols: exprCols },
      { keys: CHARACTER_SHEET_SLOT_DEFINITIONS.filter((s) => s.category === 'video').map((s) => s.key), cols: videoCols },
    ];

    const width = faceCols * cellSize;
    const height = rows.length * cellSize;
    const composites: sharp.OverlayOptions[] = [];

    for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
      const row = rows[rowIdx]!;
      for (let colIdx = 0; colIdx < row.keys.length; colIdx++) {
        const key = row.keys[colIdx]!;
        const slot = sheet.slots.find((s) => s.key === key);
        if (!slot?.cropRelPath) continue;
        const abs = panelAbsolutePath(personId, eraKey, slot.cropRelPath);
        if (!fs.existsSync(abs)) continue;
        const buf = await sharp(abs).resize(cellSize, cellSize, { fit: 'cover' }).jpeg().toBuffer();
        composites.push({
          input: buf,
          left: colIdx * cellSize,
          top: rowIdx * cellSize,
        });
      }
    }

    const base = sharp({
      create: {
        width,
        height,
        channels: 3,
        background: { r: 32, g: 32, b: 32 },
      },
    });

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    await base.composite(composites).jpeg({ quality: 92 }).toFile(destPath);
    return { path: destPath };
  }

  private syncManifestFromDb(personId: string): void {
    pullCharacterSheetManifestFromDb(personId);
  }
}

export function defaultLabelForSheet(
  eraKey: CharacterSheetEraKey,
  sampling?: CharacterSheetBuildRequest['sampling'],
): string {
  return defaultLabelForEraKey(eraKey, sampling);
}

export { validateSamplingScope };
