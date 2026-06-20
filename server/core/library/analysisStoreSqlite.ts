import type { PhotoAnalysis, PhotoAnalysisStatus, SceneTagScore, Settings } from '../../../src/shared/types';
import { DEFAULT_AI_SETTINGS } from '../../../src/shared/types';
import { rebuildAiSummaryForPhoto } from '../ai/aiSummaryCompute';
import {
  buildSuggestedTags,
  mergeNsfwSuggestedTag,
  NSFW_SUGGESTED_TAG,
} from '../ai/analysisStore';
import { normalizeAiSettings } from '../ai/aiSettingsMigration';
import { readJson } from '../../../src/shared/jsonStore';
import { userDataFile } from '../paths';
import { getLibraryDb, scheduleLibraryFlush, flushLibraryDb } from './libraryDb';
import { ensurePhotoRow } from './ensurePhotoRow';
import { rebuildPhotoSearch } from './queryIndex';

function loadMinSceneTagConfidence(): number {
  const settings = readJson<Settings>(userDataFile('settings.json'), {
    theme: 'system',
    locations: [],
    ai: DEFAULT_AI_SETTINGS,
  });
  return normalizeAiSettings(settings.ai).minSceneTagConfidence;
}

function faceIdsForPhoto(photoId: string): string[] {
  const faceRows = getLibraryDb()
    .prepare('SELECT id FROM faces WHERE photo_id = ?')
    .all(photoId) as Array<{ id: string }>;
  return faceRows.map((r) => String(r.id));
}

function rowToAnalysis(photoId: string): PhotoAnalysis | null {
  const row = getLibraryDb()
    .prepare('SELECT * FROM photo_analysis WHERE photo_id = ?')
    .get(photoId) as Record<string, unknown> | undefined;
  if (!row) return null;

  const sceneRows = getLibraryDb()
    .prepare('SELECT tag, score FROM scene_tag_scores WHERE photo_id = ?')
    .all(photoId) as Array<{ tag: string; score: number }>;
  const sceneTags: SceneTagScore[] = sceneRows.map((r) => ({
    tag: String(r.tag),
    score: Number(r.score),
  }));

  const llmRows = getLibraryDb()
    .prepare(`SELECT tag FROM photo_tags WHERE photo_id = ? AND kind = 'llm'`)
    .all(photoId) as Array<{ tag: string }>;
  const llmTags = llmRows.map((r) => String(r.tag));

  const minConf = loadMinSceneTagConfidence();
  const suggestedFromScene = buildSuggestedTags(sceneTags, minConf);
  const nsfwDismissed = !!row.nsfw_dismissed;
  const suggestedTags = mergeNsfwSuggestedTag(
    [...new Set([...suggestedFromScene, ...llmTags])],
    row.is_nsfw ? true : row.is_nsfw === 0 ? false : undefined,
    nsfwDismissed,
  );

  return {
    photoId,
    sceneTags,
    suggestedTags,
    faceIds: faceIdsForPhoto(photoId),
    analyzedAt: row.analyzed_at != null ? Number(row.analyzed_at) : Date.now(),
    sourceMtimeMs: row.source_mtime_ms != null ? Number(row.source_mtime_ms) : undefined,
    ollamaCaption: row.ollama_caption != null ? String(row.ollama_caption) : undefined,
    status: String(row.status) as PhotoAnalysisStatus,
    error: row.error != null ? String(row.error) : undefined,
    isNsfw: row.is_nsfw && !nsfwDismissed ? true : undefined,
    nsfwScore: row.nsfw_score != null ? Number(row.nsfw_score) : undefined,
    nsfwMethod: row.nsfw_method != null ? (String(row.nsfw_method) as PhotoAnalysis['nsfwMethod']) : undefined,
    nsfwDismissed: nsfwDismissed || undefined,
  };
}

export class AnalysisStoreSqlite {
  get(photoId: string): PhotoAnalysis | null {
    return rowToAnalysis(photoId);
  }

  getAll(): PhotoAnalysis[] {
    const rows = getLibraryDb()
      .prepare('SELECT photo_id FROM photo_analysis')
      .all() as Array<{ photo_id: string }>;
    return rows.map((r) => rowToAnalysis(String(r.photo_id))).filter(Boolean) as PhotoAnalysis[];
  }

  upsert(analysis: PhotoAnalysis, options?: { skipSummaryRebuild?: boolean }): PhotoAnalysis {
    ensurePhotoRow(analysis.photoId, 'unknown');
    getLibraryDb()
      .prepare(
        `INSERT INTO photo_analysis (photo_id, status, analyzed_at, source_mtime_ms, ollama_caption, error,
          is_nsfw, nsfw_score, nsfw_method, nsfw_dismissed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(photo_id) DO UPDATE SET
           status = excluded.status,
           analyzed_at = excluded.analyzed_at,
           source_mtime_ms = excluded.source_mtime_ms,
           ollama_caption = excluded.ollama_caption,
           error = excluded.error,
           is_nsfw = excluded.is_nsfw,
           nsfw_score = excluded.nsfw_score,
           nsfw_method = excluded.nsfw_method,
           nsfw_dismissed = excluded.nsfw_dismissed`,
      )
      .run(
        analysis.photoId,
        analysis.status,
        analysis.analyzedAt,
        analysis.sourceMtimeMs ?? null,
        analysis.ollamaCaption ?? null,
        analysis.error ?? null,
        analysis.isNsfw ? 1 : 0,
        analysis.nsfwScore ?? null,
        analysis.nsfwMethod ?? null,
        analysis.nsfwDismissed ? 1 : 0,
      );

    getLibraryDb().prepare('DELETE FROM scene_tag_scores WHERE photo_id = ?').run(analysis.photoId);
    getLibraryDb()
      .prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND kind IN ('scene', 'llm')`)
      .run(analysis.photoId);

    for (const st of analysis.sceneTags) {
      getLibraryDb()
        .prepare('INSERT OR REPLACE INTO scene_tag_scores (photo_id, tag, score) VALUES (?, ?, ?)')
        .run(analysis.photoId, st.tag.toLowerCase(), st.score);
      getLibraryDb()
        .prepare(`INSERT OR IGNORE INTO photo_tags (photo_id, tag, kind) VALUES (?, ?, 'scene')`)
        .run(analysis.photoId, st.tag.toLowerCase());
    }

    const sceneSet = new Set(analysis.sceneTags.map((s) => s.tag.toLowerCase()));
    for (const tag of analysis.suggestedTags) {
      const lower = tag.toLowerCase();
      if (lower === NSFW_SUGGESTED_TAG) continue;
      if (sceneSet.has(lower)) continue;
      getLibraryDb()
        .prepare(`INSERT OR IGNORE INTO photo_tags (photo_id, tag, kind) VALUES (?, ?, 'llm')`)
        .run(analysis.photoId, lower);
    }

    scheduleLibraryFlush();
    rebuildPhotoSearch(analysis.photoId);

    if (!options?.skipSummaryRebuild) {
      rebuildAiSummaryForPhoto(analysis.photoId);
    }
    return analysis;
  }

  setStatus(photoId: string, status: PhotoAnalysisStatus, error?: string): void {
    const existing = this.get(photoId);
    if (!existing) return;
    existing.status = status;
    if (error) existing.error = error;
    else delete existing.error;
    this.upsert(existing);
  }

  delete(photoId: string): void {
    getLibraryDb().prepare('DELETE FROM photo_analysis WHERE photo_id = ?').run(photoId);
    getLibraryDb().prepare('DELETE FROM scene_tag_scores WHERE photo_id = ?').run(photoId);
    getLibraryDb()
      .prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND kind IN ('scene', 'llm')`)
      .run(photoId);
    scheduleLibraryFlush();
    rebuildAiSummaryForPhoto(photoId);
  }

  rekey(oldId: string, newId: string): void {
    const entry = this.get(oldId);
    if (!entry) return;
    this.delete(oldId);
    entry.photoId = newId;
    this.upsert(entry);
    rebuildAiSummaryForPhoto(oldId);
    rebuildAiSummaryForPhoto(newId);
  }

  needsAnalysis(photoId: string, mtimeMs: number, force = false): boolean {
    if (force) return true;
    const row = getLibraryDb()
      .prepare('SELECT status, source_mtime_ms FROM photo_analysis WHERE photo_id = ?')
      .get(photoId) as { status: string; source_mtime_ms: number | null } | undefined;
    if (!row) return true;
    if (row.status === 'failed' || row.status === 'pending') return true;
    if (row.source_mtime_ms != null && Number(row.source_mtime_ms) !== mtimeMs) return true;
    return false;
  }

  async flush(): Promise<void> {
    flushLibraryDb();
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
}
