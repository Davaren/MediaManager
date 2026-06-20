import type { PhotoRecord, PhotoMetadata, PhotoAnalysis, FaceRecord, Person } from '../../../src/shared/types';
import { readJson } from '../../../src/shared/jsonStore';
import { userDataFile } from '../paths';
import { embeddingToBlob } from './embeddingCodec';
import { getLibraryDb, markLibraryMigrationComplete, isLibraryMigrationComplete } from './libraryDb';
import { ensurePhotoRow } from './ensurePhotoRow';
import { rebuildPhotoSearch } from './queryIndex';

interface AnalysisFile {
  entries: Record<string, PhotoAnalysis>;
}

interface FacesFile {
  faces: Record<string, FaceRecord>;
  byPhoto: Record<string, string[]>;
}

interface PeopleFile {
  people: Record<string, Person>;
}

interface MetadataFile {
  entries: Record<string, PhotoMetadata>;
}

interface IndexData {
  photos: Record<string, PhotoRecord>;
}

export function migrateLibraryFromJsonIfNeeded(): void {
  if (isLibraryMigrationComplete()) return;

  const db = getLibraryDb();
  db.transaction(() => {
    migratePhotosAndMetadata();
    migrateAnalysis();
    migrateFaces();
    migratePeople();
    migrateHashes();
  });
  markLibraryMigrationComplete();
}

function migratePhotosAndMetadata(): void {
  const index = readJson<IndexData>(userDataFile('index.json'), { photos: {} });
  const metadata = readJson<MetadataFile>(userDataFile('metadata.json'), { entries: {} });

  for (const record of Object.values(index.photos)) {
    const meta = metadata.entries[record.id] ?? null;
    ensurePhotoRow(record.id, record.locationId, record, meta);

    if (meta) {
      getLibraryDb()
        .prepare(
          `INSERT INTO photo_metadata (photo_id, caption, notes, rating, date_override_ms, updated_at,
            caption_source, rating_source, notes_source)
           VALUES (?, ?, ?, ?, ?, ?, 'user', ?, 'user')
           ON CONFLICT(photo_id) DO UPDATE SET
             caption = excluded.caption,
             notes = excluded.notes,
             rating = excluded.rating,
             date_override_ms = excluded.date_override_ms,
             updated_at = excluded.updated_at`,
        )
        .run(
          record.id,
          meta.caption ?? null,
          meta.notes ?? null,
          meta.rating ?? null,
          meta.dateTakenMs ?? null,
          meta.updatedAt ?? Date.now(),
          meta.tags?.length ? 'user' : null,
        );

      getLibraryDb().prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND kind = 'user'`).run(record.id);
      for (const tag of meta.tags ?? []) {
        getLibraryDb()
          .prepare(`INSERT OR IGNORE INTO photo_tags (photo_id, tag, kind) VALUES (?, ?, 'user')`)
          .run(record.id, tag.toLowerCase());
      }
    }

    rebuildPhotoSearch(record.id);
  }
}

function migrateAnalysis(): void {
  const data = readJson<AnalysisFile>(userDataFile('analysis.json'), { entries: {} });
  for (const entry of Object.values(data.entries)) {
    ensurePhotoRow(entry.photoId, 'unknown');

    getLibraryDb()
      .prepare(
        `INSERT INTO photo_analysis (photo_id, status, analyzed_at, source_mtime_ms, ollama_caption, error,
          is_nsfw, nsfw_score, nsfw_method)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(photo_id) DO UPDATE SET
           status = excluded.status,
           analyzed_at = excluded.analyzed_at,
           source_mtime_ms = excluded.source_mtime_ms,
           ollama_caption = excluded.ollama_caption,
           error = excluded.error,
           is_nsfw = excluded.is_nsfw,
           nsfw_score = excluded.nsfw_score,
           nsfw_method = excluded.nsfw_method`,
      )
      .run(
        entry.photoId,
        entry.status,
        entry.analyzedAt ?? null,
        entry.sourceMtimeMs ?? null,
        entry.ollamaCaption ?? null,
        entry.error ?? null,
        entry.isNsfw ? 1 : 0,
        entry.nsfwScore ?? null,
        entry.nsfwMethod ?? null,
      );

    getLibraryDb().prepare(`DELETE FROM scene_tag_scores WHERE photo_id = ?`).run(entry.photoId);
    getLibraryDb().prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND kind IN ('scene', 'llm')`).run(entry.photoId);

    for (const st of entry.sceneTags ?? []) {
      getLibraryDb()
        .prepare(`INSERT OR REPLACE INTO scene_tag_scores (photo_id, tag, score) VALUES (?, ?, ?)`)
        .run(entry.photoId, st.tag.toLowerCase(), st.score);
      getLibraryDb()
        .prepare(`INSERT OR IGNORE INTO photo_tags (photo_id, tag, kind) VALUES (?, ?, 'scene')`)
        .run(entry.photoId, st.tag.toLowerCase());
    }
    for (const tag of entry.suggestedTags ?? []) {
      if (entry.sceneTags?.some((s) => s.tag.toLowerCase() === tag.toLowerCase())) continue;
      getLibraryDb()
        .prepare(`INSERT OR IGNORE INTO photo_tags (photo_id, tag, kind) VALUES (?, ?, 'llm')`)
        .run(entry.photoId, tag.toLowerCase());
    }
  }
}

function migrateFaces(): void {
  const data = readJson<FacesFile>(userDataFile('faces.json'), { faces: {}, byPhoto: {} });
  for (const face of Object.values(data.faces)) {
    ensurePhotoRow(face.photoId, 'unknown');
    getLibraryDb()
      .prepare(
        `INSERT INTO faces (id, photo_id, person_id, box_x, box_y, box_w, box_h, embedding, confidence,
          embedding_version, review_skipped, external_face_id, external_provider)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           photo_id = excluded.photo_id,
           person_id = excluded.person_id,
           embedding = excluded.embedding`,
      )
      .run(
        face.id,
        face.photoId,
        face.personId ?? null,
        face.box.x,
        face.box.y,
        face.box.w,
        face.box.h,
        face.embedding?.length ? embeddingToBlob(face.embedding) : null,
        face.confidence,
        face.embeddingVersion ?? null,
        face.reviewSkipped ? 1 : 0,
        face.externalFaceId ?? null,
        face.externalProvider ?? null,
      );
  }
}

function migratePeople(): void {
  const data = readJson<PeopleFile>(userDataFile('people.json'), { people: {} });
  for (const person of Object.values(data.people)) {
    getLibraryDb()
      .prepare(
        `INSERT INTO people (id, name, created_at, is_placeholder, representative_face_id,
          external_person_id, external_provider)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name`,
      )
      .run(
        person.id,
        person.name,
        person.createdAt,
        person.isPlaceholder ? 1 : 0,
        person.representativeFaceId ?? null,
        person.externalPersonId ?? null,
        person.externalProvider ?? null,
      );
  }
}

function migrateHashes(): void {
  // hashes.db (HashStore) is the canonical runtime store for content hashes.
  // Legacy library.db photo_hashes mirror removed — avoids stale duplicate copies.
}
