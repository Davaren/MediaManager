import type { PhotoAnalysisSummary } from '../../../src/shared/types';
import { bumpAiRevision } from './aiRevision';
import {
  deleteCachedAiSummary,
  getCachedAiSummary,
  setCachedAiSummary,
} from './aiSummaryCache';
import { getAnalysisStore } from './analysisStore';
import { getFacesStore } from './facesStore';
import { getPeopleStore } from './peopleStore';

function computeAiSummary(photoId: string): PhotoAnalysisSummary | null {
  const analysisStore = getAnalysisStore();
  const facesStore = getFacesStore();
  const peopleStore = getPeopleStore();

  const analysisEntry = analysisStore.get(photoId);
  const faces = facesStore.getByPhoto(photoId);
  const personIds = [
    ...new Set(faces.map((f) => f.personId).filter((id): id is string => !!id)),
  ];
  const personNames = personIds
    .map((id) => peopleStore.get(id)?.name)
    .filter((n): n is string => !!n);

  const sceneTags = analysisEntry
    ? analysisEntry.sceneTags
        .slice()
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map((t) => t.tag)
    : [];

  if (!analysisEntry && faces.length === 0) return null;

  return {
    sceneTags,
    faceCount: faces.length,
    personNames,
    status: analysisEntry?.status ?? 'pending',
    analyzedAt: analysisEntry?.analyzedAt,
    hasAiCaption: !!analysisEntry?.ollamaCaption,
    isNsfw: analysisEntry?.isNsfw,
    nsfwMethod: analysisEntry?.nsfwMethod,
  };
}

/** Rebuild cache after store mutation; bumps AI revision. */
export function rebuildAiSummaryForPhoto(photoId: string): PhotoAnalysisSummary | null {
  const summary = computeAiSummary(photoId);
  if (summary) setCachedAiSummary(photoId, summary);
  else deleteCachedAiSummary(photoId);
  bumpAiRevision(photoId);
  return summary;
}

/** Lazy cache fill during reads; does not bump revision. */
export function ensureCachedAiSummary(photoId: string): PhotoAnalysisSummary | null {
  const cached = getCachedAiSummary(photoId);
  if (cached !== undefined) return cached;
  const summary = computeAiSummary(photoId);
  if (summary) setCachedAiSummary(photoId, summary);
  return summary;
}
