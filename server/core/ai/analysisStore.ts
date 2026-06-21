import type { PhotoAnalysis, PhotoAnalysisStatus, SceneTagScore } from '../../../src/shared/types';
import { initLibraryStore } from '../library/init';
import { AnalysisStoreSqlite } from '../library/analysisStoreSqlite';

export type AnalysisStore = AnalysisStoreSqlite;

let shared: AnalysisStoreSqlite | null = null;

export function getAnalysisStore(): AnalysisStoreSqlite {
  initLibraryStore();
  if (!shared) shared = new AnalysisStoreSqlite();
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

export function topSceneTags(entry: PhotoAnalysis | null, limit = 3): string[] {
  if (!entry) return [];
  return entry.sceneTags
    .slice()
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((t) => t.tag);
}

export function suggestedTags(entry: PhotoAnalysis | null): string[] {
  return entry?.suggestedTags ?? [];
}
