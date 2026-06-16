import type { PhotoAnalysis, PhotoAnalysisStatus, SceneTagScore } from '../../../src/shared/types';
import {
  flushJsonWrite,
  readJson,
  scheduleJsonWrite,
  userDataJsonFile,
} from './jsonStore';
import { rebuildAiSummaryForPhoto } from './aiSummaryCompute';

interface AnalysisFile {
  entries: Record<string, PhotoAnalysis>;
}

export class AnalysisStore {
  private file = userDataJsonFile('analysis.json');
  private data: AnalysisFile;

  constructor() {
    this.data = readJson(this.file, { entries: {} });
  }

  get(photoId: string): PhotoAnalysis | null {
    return this.data.entries[photoId] ?? null;
  }

  getAll(): PhotoAnalysis[] {
    return Object.values(this.data.entries);
  }

  upsert(analysis: PhotoAnalysis, options?: { skipSummaryRebuild?: boolean }): PhotoAnalysis {
    this.data.entries[analysis.photoId] = analysis;
    this.scheduleSave();
    if (!options?.skipSummaryRebuild) {
      rebuildAiSummaryForPhoto(analysis.photoId);
    }
    return analysis;
  }

  setStatus(photoId: string, status: PhotoAnalysisStatus, error?: string): void {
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
    delete this.data.entries[photoId];
    this.scheduleSave();
    rebuildAiSummaryForPhoto(photoId);
  }

  rekey(oldId: string, newId: string): void {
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
    if (force) return true;
    const entry = this.data.entries[photoId];
    if (!entry) return true;
    if (entry.status === 'failed' || entry.status === 'pending') return true;
    if (entry.sourceMtimeMs !== undefined && entry.sourceMtimeMs !== mtimeMs) return true;
    return false;
  }

  async flush(): Promise<void> {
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
