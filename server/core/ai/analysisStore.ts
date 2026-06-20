import type { PhotoAnalysis, PhotoAnalysisStatus, SceneTagScore } from '../../../src/shared/types';
import {
  flushJsonWrite,
  readJson,
  scheduleJsonWrite,
  userDataJsonFile,
} from './jsonStore';
import { rebuildAiSummaryForPhoto } from './aiSummaryCompute';
import { useSqliteAnalysis } from '../library/storePlan';
import { initLibraryStore } from '../library/init';
import { AnalysisStoreSqlite } from '../library/analysisStoreSqlite';

interface AnalysisFile {
  entries: Record<string, PhotoAnalysis>;
}

export class AnalysisStore {
  private file = userDataJsonFile('analysis.json');
  private data: AnalysisFile;

  constructor() {
    this.data = readJson(this.file, { entries: {} });
  }

  private sqlite(): AnalysisStoreSqlite | null {
    if (!useSqliteAnalysis()) return null;
    initLibraryStore();
    return new AnalysisStoreSqlite();
  }

  get(photoId: string): PhotoAnalysis | null {
    const sql = this.sqlite();
    if (sql) return sql.get(photoId);
    return this.data.entries[photoId] ?? null;
  }

  getAll(): PhotoAnalysis[] {
    const sql = this.sqlite();
    if (sql) return sql.getAll();
    return Object.values(this.data.entries);
  }

  upsert(analysis: PhotoAnalysis, options?: { skipSummaryRebuild?: boolean }): PhotoAnalysis {
    const sql = this.sqlite();
    if (sql) return sql.upsert(analysis, options);
    this.data.entries[analysis.photoId] = analysis;
    this.scheduleSave();
    if (!options?.skipSummaryRebuild) {
      rebuildAiSummaryForPhoto(analysis.photoId);
    }
    return analysis;
  }

  setStatus(photoId: string, status: PhotoAnalysisStatus, error?: string): void {
    const sql = this.sqlite();
    if (sql) {
      sql.setStatus(photoId, status, error);
      return;
    }
    const existing = this.data.entries[photoId];
    if (existing) {
      existing.status = status;
      if (error) existing.error = error;
      else delete existing.error;
      this.scheduleSave();
      rebuildAiSummaryForPhoto(photoId);
    }
  }

  delete(photoId: string): void {
    const sql = this.sqlite();
    if (sql) {
      sql.delete(photoId);
      return;
    }
    delete this.data.entries[photoId];
    this.scheduleSave();
    rebuildAiSummaryForPhoto(photoId);
  }

  rekey(oldId: string, newId: string): void {
    const sql = this.sqlite();
    if (sql) {
      sql.rekey(oldId, newId);
      return;
    }
    const entry = this.data.entries[oldId];
    if (!entry) return;
    delete this.data.entries[oldId];
    entry.photoId = newId;
    this.data.entries[newId] = entry;
    this.scheduleSave();
    rebuildAiSummaryForPhoto(oldId);
    rebuildAiSummaryForPhoto(newId);
  }

  needsAnalysis(photoId: string, mtimeMs: number, force = false): boolean {
    const sql = this.sqlite();
    if (sql) return sql.needsAnalysis(photoId, mtimeMs, force);
    if (force) return true;
    const entry = this.data.entries[photoId];
    if (!entry) return true;
    if (entry.status === 'failed' || entry.status === 'pending') return true;
    if (entry.sourceMtimeMs !== undefined && entry.sourceMtimeMs !== mtimeMs) return true;
    return false;
  }

  async flush(): Promise<void> {
    const sql = this.sqlite();
    if (sql) {
      await sql.flush();
      return;
    }
    await flushJsonWrite(this.file);
  }

  static topSceneTags(entry: PhotoAnalysis | null, limit = 3): string[] {
    if (!entry) return [];
    return entry.sceneTags
      .slice()
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((t) => t.tag);
  }

  static suggestedTags(entry: PhotoAnalysis | null): string[] {
    return entry?.suggestedTags ?? [];
  }

  private scheduleSave(): void {
    scheduleJsonWrite(this.file, this.data);
  }
}

let shared: AnalysisStore | null = null;

export function getAnalysisStore(): AnalysisStore {
  if (!shared) shared = new AnalysisStore();
  return shared;
}

export function rekeyAnalysis(oldId: string, newId: string): void {
  getAnalysisStore().rekey(oldId, newId);
}

export async function flushAnalysisStore(): Promise<void> {
  await getAnalysisStore().flush();
}

export function buildSuggestedTags(sceneTags: SceneTagScore[], minConfidence: number): string[] {
  return sceneTags.filter((t) => t.score >= minConfidence).map((t) => t.tag);
}

export const NSFW_SUGGESTED_TAG = 'nsfw';

export function mergeNsfwSuggestedTag(
  tags: string[],
  isNsfw: boolean | undefined,
  nsfwDismissed?: boolean,
): string[] {
  if (nsfwDismissed || !isNsfw) {
    return tags.filter((t) => t.toLowerCase() !== NSFW_SUGGESTED_TAG);
  }
  return tags.includes(NSFW_SUGGESTED_TAG) ? tags : [...tags, NSFW_SUGGESTED_TAG];
}

export function clearNsfwFlagOnAnalysis(analysis: PhotoAnalysis): PhotoAnalysis {
  return {
    ...analysis,
    isNsfw: false,
    nsfwDismissed: true,
    nsfwScore: undefined,
    nsfwMethod: undefined,
    suggestedTags: analysis.suggestedTags.filter(
      (t) => t.toLowerCase() !== NSFW_SUGGESTED_TAG,
    ),
  };
}

/** Wipe NSFW classification so photos can be re-analyzed (unlike clear, which dismisses). */
export function resetNsfwOnAnalysis(analysis: PhotoAnalysis): PhotoAnalysis {
  return {
    ...analysis,
    isNsfw: undefined,
    nsfwDismissed: undefined,
    nsfwScore: undefined,
    nsfwMethod: undefined,
    suggestedTags: analysis.suggestedTags.filter(
      (t) => t.toLowerCase() !== NSFW_SUGGESTED_TAG,
    ),
  };
}

export function photoHasNsfwState(analysis: PhotoAnalysis): boolean {
  return (
    analysis.isNsfw === true ||
    analysis.nsfwDismissed === true ||
    analysis.nsfwScore !== undefined ||
    analysis.nsfwMethod !== undefined ||
    analysis.suggestedTags.some((t) => t.toLowerCase() === NSFW_SUGGESTED_TAG)
  );
}

export function photoHasActiveNsfwFlag(analysis: PhotoAnalysis): boolean {
  if (analysis.nsfwDismissed) return false;
  return (
    analysis.isNsfw === true ||
    analysis.suggestedTags.some((t) => t.toLowerCase() === NSFW_SUGGESTED_TAG)
  );
}
