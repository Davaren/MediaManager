import type {
  FaceAssignPatch,
  FaceAssignBatchPayload,
  PersonUpdatePatch,
  FaceBox,
  PhotoAnalysisDetail,
  PhotoSummary,
  Person,
  PersonWithStats,
  PersonDetail,
  PersonMatchCandidate,
  PersonExportResult,
  PersonFaceOption,
  ReviewDeltaEvent,
} from '../../../src/shared/types';
import { normalizeAiSettings, getExpectedEmbeddingVersion } from '../ai/aiSettingsMigration';
import { getFacesStore, batchGetFacesForReview } from '../ai/facesStore';
import { getPeopleStore } from '../ai/peopleStore';
import type { PersonStoreUpdatePatch } from '../library/peopleStoreSqlite';
import { isValidFaceBox } from '../ai/faceBox';
import { toSummary } from '../photosQuery';
import { avatarCropPhotoId } from '../../../src/shared/livePhotoView';
import {
  buildTopMatches,
  getMatchOptionsFromSettings,
  buildPersonProfiles,
  type PersonProfile,
} from '../ai/personMatching';
import {
  copyPersonAvatar,
  deletePersonAvatar,
  generatePersonAvatar,
  hasPersonAvatar,
  persistPersonAvatarFromRepresentativeFace,
} from '../ai/personAvatar';
import { isValidAvatarCropBox } from '../../../src/shared/avatarCrop';
import { copyAvatarEmbeddingFromFace } from '../ai/personAvatarEmbedding';
import { exportPersonToFolder } from '../export/personExport';
import type { MediaManagerDeps } from './deps';
import type { ScanService } from './ScanService';
import type { ReviewQueueService } from './ReviewQueueService';

export class PersonService {
  private cachedPersonProfiles: PersonProfile[] | null = null;

  constructor(
    private deps: MediaManagerDeps,
    private scan: ScanService,
    private review: ReviewQueueService,
    private getPhotoAnalysis: (photoId: string) => PhotoAnalysisDetail | null,
  ) {}

  private getActiveLocationIds(): string[] {
    return this.deps.settings.get().locations.map((location) => location.id);
  }

  listPeopleBasic(): PersonWithStats[] {
    const peopleStore = getPeopleStore();
    const locationIds = this.getActiveLocationIds();
    const statsByPerson = this.deps.repositories.facesStats.getPersonStatsMap(locationIds);
    return peopleStore.getAll().map((person) => {
      const stats = statsByPerson.get(person.id);
      return {
        ...person,
        photoCount: stats?.photoCount ?? 0,
        faceCount: stats?.faceCount ?? 0,
        thumbnailFaceId: person.representativeFaceId ?? stats?.firstFaceId,
      };
    });
  }

  listPeople(): PersonWithStats[] {
    const peopleStore = getPeopleStore();
    const locationIds = this.getActiveLocationIds();
    const statsByPerson = this.deps.repositories.facesStats.getPersonStatsMap(locationIds);
    const result = peopleStore.getAll().map((person) => {
      const stats = statsByPerson.get(person.id);
      const sampleFaceIds = this.deps.repositories.facesStats.getIndexedFaceSampleIds(
        person.id,
        locationIds,
        person.representativeFaceId,
      );
      const thumbnailFaceId = sampleFaceIds[0] ?? person.representativeFaceId ?? stats?.firstFaceId;
      return {
        ...person,
        photoCount: stats?.photoCount ?? 0,
        faceCount: stats?.faceCount ?? 0,
        thumbnailFaceId,
        sampleFaceIds,
      };
    });
    setImmediate(() => this.syncPersonAvatars(result));
    return result;
  }

  private buildPersonWithStats(person: Person): PersonWithStats {
    const locationIds = this.getActiveLocationIds();
    const statsByPerson = this.deps.repositories.facesStats.getPersonStatsMap(locationIds);
    const stats = statsByPerson.get(person.id);
    const sampleFaceIds = this.deps.repositories.facesStats.getIndexedFaceSampleIds(
      person.id,
      locationIds,
      person.representativeFaceId,
    );
    const thumbnailFaceId = sampleFaceIds[0] ?? person.representativeFaceId ?? stats?.firstFaceId;
    return {
      ...person,
      photoCount: stats?.photoCount ?? 0,
      faceCount: stats?.faceCount ?? 0,
      thumbnailFaceId,
      sampleFaceIds,
    };
  }

  /** Bump photo index revisions so query search picks up updated person names. */
  private refreshSearchIndexForPhotos(photoIds: Iterable<string>): void {
    const ids = [...new Set(photoIds)];
    if (ids.length > 0) this.scan.refreshPhotosInIndex(ids);
  }

  private syncPersonAvatars(people: PersonWithStats[]): void {
    const peopleStore = getPeopleStore();
    for (const person of people) {
      const thumbnailFaceId = person.thumbnailFaceId;
      if (
        thumbnailFaceId &&
        person.representativeFaceId &&
        thumbnailFaceId !== person.representativeFaceId &&
        !hasPersonAvatar(person.id)
      ) {
        peopleStore.update(person.id, { representativeFaceId: thumbnailFaceId });
        persistPersonAvatarFromRepresentativeFace(person.id, thumbnailFaceId);
      } else if (person.representativeFaceId && !hasPersonAvatar(person.id)) {
        persistPersonAvatarFromRepresentativeFace(person.id, person.representativeFaceId);
      }
    }
  }

  createPerson(name: string, representativeFaceId?: string) {
    const person = getPeopleStore().create(name, representativeFaceId);
    if (representativeFaceId) {
      persistPersonAvatarFromRepresentativeFace(person.id, representativeFaceId);
    }
    return person;
  }

  listPersonFaces(personId: string) {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const person = peopleStore.get(personId);
    if (!person) throw new Error('Person not found.');
    const { index } = this.deps;
    const resolvePhoto = (id: string): PhotoSummary | undefined => {
      const record = index.get(id);
      return record ? toSummary(record) : undefined;
    };
    const allFaceIds = facesStore.getFaceIdsByPerson(personId);
    const personWithStats = this.buildPersonWithStats(person);
    const preferredFaceId = personWithStats.thumbnailFaceId ?? person.representativeFaceId;
    const faceIds = this.review.pickIndexedFaceIds(allFaceIds, preferredFaceId, allFaceIds.length);
    const faces = faceIds
      .map((faceId) => {
        const face = facesStore.get(faceId);
        if (!face || !face.photoId || !isValidFaceBox(face.box)) return null;
        const cropPhotoId = avatarCropPhotoId(resolvePhoto(face.photoId), resolvePhoto) ?? face.photoId;
        return {
          faceId,
          photoId: face.photoId,
          ...(cropPhotoId !== face.photoId ? { cropPhotoId } : {}),
          box: face.box,
        };
      })
      .filter((row): row is PersonFaceOption => !!row);
    return {
      representativeFaceId: person.representativeFaceId,
      faceIds,
      faces,
    };
  }

  getPersonDetail(personId: string): PersonDetail {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const person = peopleStore.get(personId);
    if (!person) throw new Error('Person not found.');

    const personWithStats = this.buildPersonWithStats(person);

    const faces = facesStore
      .getFaceIdsByPerson(personId)
      .map((faceId) => {
        const meta = facesStore.getFaceCropMeta(faceId);
        return meta ? { faceId, photoId: meta.photoId } : null;
      })
      .filter(
        (row): row is { faceId: string; photoId: string } =>
          !!row && this.review.isPhotoIndexedCached(row.photoId),
      );

    const photoIds = [...new Set(faces.map((f) => f.photoId))];
    const { index } = this.deps;
    photoIds.sort((a, b) => {
      const aMtime = index.get(a)?.mtimeMs ?? 0;
      const bMtime = index.get(b)?.mtimeMs ?? 0;
      return bMtime - aMtime;
    });

    return {
      person: personWithStats,
      photoIds,
      faces,
    };
  }

  exportPerson(personId: string, destDir: string): Promise<PersonExportResult> {
    const { index, settings, metadataStore } = this.deps;
    return exportPersonToFolder(personId, destDir, {
      getPersonDetail: (id) => this.getPersonDetail(id),
      getPhoto: (id) => index.get(id),
      getPhotoAnalysis: (id) => this.getPhotoAnalysis(id),
      getMetadata: (id) => metadataStore.get(id),
      getLocation: (locationId) => settings.get().locations.find((l) => l.id === locationId),
    });
  }

  updatePerson(personId: string, patch: PersonUpdatePatch) {
    const { emit } = this.deps;
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const existing = peopleStore.get(personId);
    if (!existing) throw new Error('Person not found.');

    const faceChanging =
      patch.representativeFaceId !== undefined &&
      patch.representativeFaceId !== existing.representativeFaceId;
    const repFaceId = patch.representativeFaceId ?? existing.representativeFaceId;

    if (patch.representativeFaceId !== undefined) {
      const face = facesStore.get(patch.representativeFaceId);
      if (!face || face.personId !== personId) {
        throw new Error('Face does not belong to this person.');
      }
    }

    if (patch.avatarCropBox !== undefined && patch.avatarCropBox !== null && repFaceId) {
      const face = facesStore.get(repFaceId);
      const photo = face ? this.deps.index.get(face.photoId) : undefined;
      if (!face || !photo?.width || !photo?.height) {
        throw new Error('Cannot validate avatar crop for this face.');
      }
      if (!isValidAvatarCropBox(patch.avatarCropBox, photo.width, photo.height)) {
        throw new Error('Invalid avatar crop region.');
      }
    }

    const storePatch: PersonStoreUpdatePatch = {};
    if (patch.name !== undefined) storePatch.name = patch.name;
    if (patch.representativeFaceId !== undefined) {
      storePatch.representativeFaceId = patch.representativeFaceId;
    }
    if (patch.confirmPlaceholder || (patch.name !== undefined && existing.isPlaceholder)) {
      storePatch.isPlaceholder = false;
    }

    if (faceChanging && patch.avatarCropBox === undefined) {
      storePatch.avatarCropBox = null;
    } else if (patch.avatarCropBox !== undefined) {
      storePatch.avatarCropBox = patch.avatarCropBox;
    }

    const updated = peopleStore.update(personId, storePatch);

    const shouldRegenerateAvatar =
      patch.representativeFaceId !== undefined ||
      patch.avatarCropBox !== undefined;
    if (shouldRegenerateAvatar && repFaceId) {
      if (patch.representativeFaceId !== undefined) {
        copyAvatarEmbeddingFromFace(personId, repFaceId);
      }
      const cropForGenerate =
        patch.avatarCropBox !== undefined
          ? patch.avatarCropBox
          : faceChanging
            ? null
            : updated.avatarCropBox;
      void generatePersonAvatar(personId, repFaceId, cropForGenerate).catch(() => undefined);
    }

    if (patch.name !== undefined || patch.confirmPlaceholder) {
      this.refreshSearchIndexForPhotos(facesStore.getPhotoIdsByPerson(personId));
    }
    this.review.invalidateFaceReviewCache();
    emit('photos:changed', null);
    return updated;
  }

  deletePerson(personId: string): void {
    const { emit } = this.deps;
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    if (!peopleStore.get(personId)) throw new Error('Person not found.');
    const photoIds = new Set(facesStore.reassignAllFromPerson(personId));
    peopleStore.delete(personId);
    deletePersonAvatar(personId);
    for (const photoId of this.reconcileFacePersonAssignments()) {
      photoIds.add(photoId);
    }
    this.scan.refreshPhotosInIndex(photoIds);
    this.review.invalidateFaceReviewCache();
    emit('photos:changed', null);
  }

  mergePeople(sourceId: string, targetId: string): Person {
    const { emit } = this.deps;
    if (sourceId === targetId) throw new Error('Cannot merge a person with themselves.');
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const source = peopleStore.get(sourceId);
    const target = peopleStore.get(targetId);
    if (!source || !target) throw new Error('Person not found.');

    const photoIds = facesStore.reassignAllFromPerson(sourceId, targetId);

    let repFaceId = target.representativeFaceId;
    if (!repFaceId || !this.review.isFaceIndexed(repFaceId)) {
      if (source.representativeFaceId && this.review.isFaceIndexed(source.representativeFaceId)) {
        repFaceId = source.representativeFaceId;
      } else {
        repFaceId = facesStore.getByPerson(targetId).find((f) => this.review.isFaceIndexed(f.id))?.id;
      }
      if (repFaceId) {
        peopleStore.update(targetId, { representativeFaceId: repFaceId });
        persistPersonAvatarFromRepresentativeFace(targetId, repFaceId);
      }
    }

    if (!hasPersonAvatar(targetId) && hasPersonAvatar(sourceId)) {
      copyPersonAvatar(sourceId, targetId);
    }
    const refreshedTarget = peopleStore.get(targetId);
    const refreshedSource = peopleStore.get(sourceId);
    if (
      refreshedTarget &&
      !refreshedTarget.avatarEmbedding?.length &&
      refreshedSource?.avatarEmbedding?.length
    ) {
      peopleStore.update(targetId, {
        avatarEmbedding: [...refreshedSource.avatarEmbedding],
        avatarEmbeddingVersion: refreshedSource.avatarEmbeddingVersion,
      });
    }

    peopleStore.merge(sourceId, targetId);
    deletePersonAvatar(sourceId);

    const affectedPhotoIds = new Set(photoIds);
    for (const photoId of this.reconcileFacePersonAssignments()) {
      affectedPhotoIds.add(photoId);
    }
    this.scan.refreshPhotosInIndex(affectedPhotoIds);
    this.review.invalidateFaceReviewCache();
    emit('photos:changed', null);
    return peopleStore.get(targetId)!;
  }

  assignFace(faceId: string, patch: FaceAssignPatch) {
    const { index, emit } = this.deps;
    const facesStore = getFacesStore();
    const peopleStore = getPeopleStore();
    const face = facesStore.get(faceId);
    if (!face) throw new Error('Face not found');

    let personId = patch.personId ?? undefined;
    if (patch.createPersonName) {
      const person = peopleStore.create(patch.createPersonName, faceId);
      personId = person.id;
      persistPersonAvatarFromRepresentativeFace(person.id, faceId);
    } else if (patch.personId === null) {
      personId = undefined;
    }

    const updated = facesStore.assignPerson(faceId, personId);
    if (!updated) throw new Error('Face not found');

    if (personId) {
      const person = peopleStore.get(personId);
      if (person && this.review.isFaceIndexed(faceId)) {
        if (!person.representativeFaceId || !this.review.isFaceIndexed(person.representativeFaceId)) {
          peopleStore.update(personId, { representativeFaceId: faceId });
          persistPersonAvatarFromRepresentativeFace(personId, faceId);
        }
      }
    }

    const photo = index.get(face.photoId);
    if (photo) index.upsert(photo);
    this.review.applyAssignmentFeedback([faceId], {
      personId,
      unassign: patch.personId === null,
    });
    emit('photos:changed', null);
    return updated;
  }

  assignFacesBatch(payload: FaceAssignBatchPayload): { updated: number; reviewDelta?: ReviewDeltaEvent } {
    const { emit } = this.deps;
    const { faceIds } = payload;
    if (!faceIds.length) throw new Error('No faces specified.');

    const facesStore = getFacesStore();
    const peopleStore = getPeopleStore();

    const existingFaces = batchGetFacesForReview(faceIds);
    for (const faceId of faceIds) {
      if (!existingFaces.has(faceId)) throw new Error(`Face not found: ${faceId}`);
    }

    let personId = payload.personId ?? undefined;
    if (payload.createPersonName) {
      const repFaceId = faceIds.find((id) => this.review.isFaceIndexed(id)) ?? faceIds[0];
      const person = peopleStore.create(payload.createPersonName, repFaceId);
      personId = person.id;
      persistPersonAvatarFromRepresentativeFace(person.id, repFaceId);
    } else if (payload.personId === null) {
      personId = undefined;
    } else if (personId && !peopleStore.get(personId)) {
      throw new Error('Person not found.');
    }

    const { faces, photoIds } = facesStore.assignPersonBatch(faceIds, personId);
    this.refreshSearchIndexForPhotos(photoIds);

    const reviewDelta = this.review.applyAssignmentFeedback(faceIds, {
      personId,
      unassign: payload.personId === null,
    });

    const deferredPersonId = personId;
    setImmediate(() => {
      if (deferredPersonId) {
        const person = peopleStore.get(deferredPersonId);
        if (person) {
          const repCandidate = faces.find((f) => this.review.isFaceIndexed(f.id))?.id;
          if (
            repCandidate &&
            (!person.representativeFaceId || !this.review.isFaceIndexed(person.representativeFaceId))
          ) {
            peopleStore.update(deferredPersonId, { representativeFaceId: repCandidate });
            persistPersonAvatarFromRepresentativeFace(deferredPersonId, repCandidate);
          }
        }
      }
      void this.reconcileFacePersonAssignments();
    });

    emit('photos:changed', null);
    return { updated: faces.length, ...(reviewDelta ? { reviewDelta } : {}) };
  }

  getFaceMatchSuggestions(faceId: string): PersonMatchCandidate[] {
    const facesStore = getFacesStore();
    const face = facesStore.get(faceId);
    if (!face) throw new Error('Face not found');
    if (!face.embedding.length) return [];

    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    if (ai.faceTier === 'cloud') return [];

    const profiles = this.getOrBuildPersonProfiles();
    return buildTopMatches(face.embedding, profiles, getMatchOptionsFromSettings(ai));
  }

  reconcileFacePersonAssignmentsOnStartup(): void {
    const photoIds = this.reconcileFacePersonAssignments();
    if (photoIds.length > 0) {
      this.scan.refreshPhotosInIndex(new Set(photoIds));
    }
  }

  getOrBuildPersonProfiles(): PersonProfile[] {
    const ai = normalizeAiSettings(this.deps.settings.get().ai);
    if (ai.faceTier === 'cloud') {
      this.cachedPersonProfiles = [];
      return [];
    }
    if (this.cachedPersonProfiles !== null) {
      return this.cachedPersonProfiles;
    }
    const confirmedPeople = getPeopleStore().getAll().filter((p) => !p.isPlaceholder);
    const embeddingVersion = getExpectedEmbeddingVersion(ai);
    this.cachedPersonProfiles = buildPersonProfiles(
      this.deps.repositories.facesStats.loadAssignedFaces(
        this.getActiveLocationIds(),
        embeddingVersion,
      ),
      confirmedPeople,
      embeddingVersion,
    );
    return this.cachedPersonProfiles;
  }

  getCachedPersonProfiles(): PersonProfile[] | null {
    return this.cachedPersonProfiles;
  }

  setCachedPersonProfiles(profiles: PersonProfile[] | null): void {
    this.cachedPersonProfiles = profiles;
  }

  clearCachedPersonProfiles(): void {
    this.cachedPersonProfiles = null;
  }

  private reconcileFacePersonAssignments(): string[] {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const validPersonIds = new Set(peopleStore.getAll().map((p) => p.id));
    return facesStore.clearOrphanPersonIds(validPersonIds);
  }
}
