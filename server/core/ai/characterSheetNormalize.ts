import * as fs from 'fs';
import { randomUUID } from 'crypto';
import type {
  CharacterSheetNormalizationOptions,
  CharacterSheetNormalizeProgress,
  PersonCharacterReferenceSheet,
} from '../../../src/shared/characterSheet';
import { getCharacterSheetSlotDefinition } from './characterSheetSlots';
import { buildCharacterSheetSlotPrompt } from './characterSheetSlotPrompt';
import { readSheet, writeSheet, panelPath, panelRelPath, panelSourcePath } from './characterSheetStorage';
import { materializeSlotPanel, type CharacterSheetQueryDeps } from './characterReferenceSheet';

type TaskState = CharacterSheetNormalizeProgress & { cancelled?: boolean };

const tasks = new Map<string, TaskState>();

export function getNormalizeTask(taskId: string): CharacterSheetNormalizeProgress | null {
  const task = tasks.get(taskId);
  if (!task) return null;
  const { cancelled: _c, ...rest } = task;
  return rest;
}

export function cancelNormalizeTask(taskId: string): boolean {
  const task = tasks.get(taskId);
  if (!task || task.status !== 'running') return false;
  task.cancelled = true;
  task.status = 'cancelled';
  return true;
}

export async function startCharacterSheetNormalize(
  personId: string,
  eraKey: PersonCharacterReferenceSheet['eraKey'],
  options: CharacterSheetNormalizationOptions & { useCurrentSlots?: boolean; fillMissingOnly?: boolean },
  deps: CharacterSheetQueryDeps,
): Promise<{ taskId: string } | { error: string }> {
  const sheet = readSheet(personId, eraKey);
  if (!sheet) return { error: 'Character sheet not found.' };

  const taskId = randomUUID();
  const stillSlots = sheet.slots.filter((s) => {
    const def = getCharacterSheetSlotDefinition(s.key);
    if (!def || def.category === 'video') return false;
    if (options.fillMissingOnly) {
      return s.source === 'empty' || !s.cropRelPath || (s.confidence ?? 0) < (options.minLibraryConfidence ?? 0.35);
    }
    return true;
  });

  tasks.set(taskId, {
    taskId,
    status: 'running',
    done: 0,
    total: stillSlots.length,
  });

  void runNormalizeBatch(taskId, personId, eraKey, sheet, stillSlots, options, deps);

  return { taskId };
}

async function runNormalizeBatch(
  taskId: string,
  personId: string,
  eraKey: PersonCharacterReferenceSheet['eraKey'],
  sheet: PersonCharacterReferenceSheet,
  slotKeys: PersonCharacterReferenceSheet['slots'],
  options: CharacterSheetNormalizationOptions,
  deps: CharacterSheetQueryDeps,
): Promise<void> {
  const task = tasks.get(taskId);
  if (!task) return;

  try {
    for (const slot of slotKeys) {
      if (task.cancelled) break;
      task.currentSlotKey = slot.key;

      const def = getCharacterSheetSlotDefinition(slot.key);
      if (!def) continue;

      if (slot.cropRelPath && slot.source === 'library') {
        try {
          const src = panelPath(personId, eraKey, slot.key);
          if (fs.existsSync(src)) {
            fs.copyFileSync(src, panelSourcePath(personId, eraKey, slot.key));
          }
        } catch {}
      }

      const { prompt } = buildCharacterSheetSlotPrompt(def, options);
      slot.normalizePrompt = prompt;
      slot.source = 'ai_normalized';
      slot.autoMatched = false;
      slot.cropRelPath = panelRelPath(slot.key);

      if (slot.photoId && slot.faceId) {
        await materializeSlotPanel(personId, eraKey, { ...slot, source: 'library' }, deps);
      }

      task.done += 1;
    }

    sheet.updatedAt = Date.now();
    sheet.buildMode = 'ai_normalized';
    sheet.normalization = options;
    writeSheet(sheet);
    task.status = task.cancelled ? 'cancelled' : 'done';
    task.currentSlotKey = undefined;
  } catch (err) {
    task.status = 'failed';
    task.error = err instanceof Error ? err.message : String(err);
  }
}

export async function regenerateCharacterSheetSlot(
  personId: string,
  eraKey: PersonCharacterReferenceSheet['eraKey'],
  slotKey: string,
  options: CharacterSheetNormalizationOptions,
  deps: CharacterSheetQueryDeps,
): Promise<{ sheet: PersonCharacterReferenceSheet } | { error: string }> {
  const sheet = readSheet(personId, eraKey);
  if (!sheet) return { error: 'Character sheet not found.' };
  const slot = sheet.slots.find((s) => s.key === slotKey);
  if (!slot) return { error: 'Slot not found.' };
  const def = getCharacterSheetSlotDefinition(slotKey);
  if (!def || def.category === 'video') return { error: 'Cannot regenerate video slot with AI normalize.' };

  const { prompt } = buildCharacterSheetSlotPrompt(def, options);
  slot.normalizePrompt = prompt;
  slot.source = 'ai_normalized';
  if (slot.photoId && slot.faceId) {
    await materializeSlotPanel(personId, eraKey, { ...slot, source: 'library' }, deps);
  }
  sheet.updatedAt = Date.now();
  writeSheet(sheet);
  return { sheet };
}
