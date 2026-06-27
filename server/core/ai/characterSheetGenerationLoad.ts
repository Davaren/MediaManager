import * as fs from 'fs';
import type { CharacterSheetEraKey, CharacterSheetSlot } from '../../../src/shared/characterSheet';
import { sheetToGenerationLayout } from './sheetToGenerationLayout';
import {
  panelAbsolutePath,
  readManifest,
  readSheet,
  resolveActiveEraKey,
} from './characterSheetStorage';
import { getCharacterSheetSlotDefinition } from './characterSheetSlots';
import { upscalePortraitReferenceBuffer } from './faceCrop';

export async function loadSheetPanelBase64(
  personId: string,
  eraKey: CharacterSheetEraKey,
  slot: CharacterSheetSlot,
): Promise<string | undefined> {
  if (!slot.cropRelPath) return undefined;
  const abs = panelAbsolutePath(personId, eraKey, slot.cropRelPath);
  if (!fs.existsSync(abs)) return undefined;
  try {
    const def = getCharacterSheetSlotDefinition(slot.key);
    const buffer = await upscalePortraitReferenceBuffer(abs);
    const data = buffer ?? fs.readFileSync(abs);
    return data.toString('base64');
  } catch {
    return undefined;
  }
}

export async function loadCharacterSheetGenerationBuffers(
  personId: string,
  eraKey?: CharacterSheetEraKey,
): Promise<
  | {
      editImages: [string | undefined, string | undefined, string | undefined];
      ipAdapterImages: [string | undefined, string | undefined, string | undefined, string | undefined];
      eraLabel: string;
    }
  | { incomplete: true; notice: string }
  | null
> {
  const resolvedEra = resolveActiveEraKey(personId, eraKey);
  if (!resolvedEra) return null;
  const sheet = readSheet(personId, resolvedEra);
  if (!sheet) return null;

  const layout = sheetToGenerationLayout(sheet.slots);
  if (!layout) {
    return {
      incomplete: true,
      notice: 'Character sheet incomplete for generation — using library photos.',
    };
  }

  const slotMap = new Map(sheet.slots.map((s) => [s.key, s]));
  const ipAdapterImages = await Promise.all(
    layout.ipKeys.map(async (key) => {
      const slot = slotMap.get(key);
      if (!slot) return undefined;
      return loadSheetPanelBase64(personId, resolvedEra, slot);
    }),
  );
  const editImages = await Promise.all(
    layout.editKeys.map(async (key) => {
      const slot = slotMap.get(key);
      if (!slot) return undefined;
      return loadSheetPanelBase64(personId, resolvedEra, slot);
    }),
  );

  const manifest = readManifest(personId);
  const eraLabel =
    manifest.sheets.find((s) => s.eraKey === resolvedEra)?.label ?? resolvedEra;

  return {
    editImages: editImages as [string | undefined, string | undefined, string | undefined],
    ipAdapterImages: ipAdapterImages as [
      string | undefined,
      string | undefined,
      string | undefined,
      string | undefined,
    ],
    eraLabel,
  };
}
