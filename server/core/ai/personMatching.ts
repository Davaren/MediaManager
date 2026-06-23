import type {
  FaceRecord,
  Person,
  FaceReviewItem,
  FaceReviewKind,
  PersonMatchCandidate,
} from '../../../src/shared/types';
import {
  CURRENT_EMBEDDING_VERSION,
  CLOUD_FACE_EMBEDDING_VERSION,
  DEFAULT_FACE_AUTO_ASSIGN_MIN_MARGIN,
  DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE,
  DEFAULT_FACE_MATCH_MIN_MARGIN,
  DEFAULT_FACE_MATCH_MIN_SCORE,
  DEFAULT_CLUSTER_THRESHOLD,
} from '../../../src/shared/types';
import { getFacesStore } from './facesStore';
import { getPeopleStore } from './peopleStore';

type FacesStoreHandle = ReturnType<typeof getFacesStore>;
type PeopleStoreHandle = ReturnType<typeof getPeopleStore>;
import { avatarFaceId, syntheticAvatarFace } from './personAvatarEmbedding';

/** Minimum faces in a similar-unknown cluster before creating a placeholder person. */
export const PLACEHOLDER_CLUSTER_MIN_SIZE = 5;

/** Below this average intra-cluster similarity, review UI warns the cluster may be mixed. */
export { LOW_CLUSTER_COHESION_THRESHOLD } from '../../../src/shared/types';

const MIN_REFERENCE_CONFIDENCE = 0.6;
export const PROFILE_OUTLIER_THRESHOLD = 0.5;
/** Diverse subset size for cohesion / UI warnings only — scoring uses all references. */
const GALLERY_MAX_SIZE = 8;
export const MIN_MATCH_RATIO_REVIEW = 1.08;
export const MIN_MATCH_RATIO_AUTO_ASSIGN = 1.18;
export const COHESION_GATE_FACTOR = 0.75;
/** Max person name suggestions shown on the face review screen. */
export const REVIEW_TOP_MATCH_LIMIT = 5;
/** How far below faceMatchMinScore review may still list name suggestions. */
export const REVIEW_SUGGESTION_SCORE_RELAXATION = 0.15;
export const REVIEW_SUGGESTION_MIN_SCORE_FLOOR = 0.28;

function getReviewSuggestionMinScore(matchOptions: MatchOptions): number {
  const minScore = matchOptions.minScore ?? DEFAULT_FACE_MATCH_MIN_SCORE;
  return Math.max(
    REVIEW_SUGGESTION_MIN_SCORE_FLOOR,
    minScore - REVIEW_SUGGESTION_SCORE_RELAXATION,
  );
}
const ESTIMATED_DECODE_MAX_PX = 1280;
const MIN_FACE_PX = 40;

export interface MatchOptions {
  minScore?: number;
  minMargin?: number;
  minMatchRatio?: number;
  requireCohesionGate?: boolean;
}

export interface PersonProfile {
  personId: string;
  personName: string;
  embedding: number[];
  referenceEmbeddings: number[][];
  /** Average pairwise similarity within the reference gallery. */
  cohesion?: number;
}

interface WeightedFace {
  face: FaceRecord;
  weight: number;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function embeddingNorm(vec: number[]): number {
  let sum = 0;
  for (const v of vec) sum += v * v;
  return Math.sqrt(sum);
}

export function isUsableReferenceFace(face: FaceRecord, forEmbeddingVersion?: number): boolean {
  const version = face.embeddingVersion ?? CURRENT_EMBEDDING_VERSION;
  if (version === CLOUD_FACE_EMBEDDING_VERSION) return false;
  if (forEmbeddingVersion !== undefined && version !== forEmbeddingVersion) return false;
  // Confirmed person tags are user-validated; only gate unknown faces on detector confidence.
  if (!face.personId && (face.confidence ?? 0) < MIN_REFERENCE_CONFIDENCE) return false;
  if (embeddingNorm(face.embedding) < 1e-6) return false;
  const minSide = Math.min(face.box.w, face.box.h) * ESTIMATED_DECODE_MAX_PX;
  if (minSide < MIN_FACE_PX) return false;
  return true;
}

export function l2Normalize(vec: number[]): number[] {
  const norm = embeddingNorm(vec);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

export function meanEmbedding(embeddings: number[][]): number[] {
  if (embeddings.length === 0) return [];
  const dim = embeddings[0].length;
  const mean = new Array(dim).fill(0);
  for (const emb of embeddings) {
    for (let i = 0; i < dim; i++) mean[i] += emb[i];
  }
  for (let i = 0; i < dim; i++) mean[i] /= embeddings.length;
  return l2Normalize(mean);
}

function faceReferenceWeight(face: FaceRecord): number {
  const area = Math.max(face.box.w * face.box.h, 1e-6);
  return (face.confidence ?? 0.7) * Math.sqrt(area);
}

function weightedMedoidEmbedding(weighted: WeightedFace[]): number[] {
  if (weighted.length === 0) return [];
  if (weighted.length === 1) return weighted[0].face.embedding;

  let best = weighted[0];
  let bestScore = -1;
  for (const candidate of weighted) {
    let weightedSum = 0;
    let totalWeight = 0;
    for (const other of weighted) {
      weightedSum +=
        cosineSimilarity(candidate.face.embedding, other.face.embedding) * other.weight;
      totalWeight += other.weight;
    }
    const score = totalWeight > 0 ? weightedSum / totalWeight : 0;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best.face.embedding;
}

export function computePersonCohesion(embeddings: number[][]): number | undefined {
  if (embeddings.length < 2) return undefined;
  let sum = 0;
  let pairs = 0;
  for (let i = 0; i < embeddings.length; i++) {
    for (let j = i + 1; j < embeddings.length; j++) {
      sum += cosineSimilarity(embeddings[i], embeddings[j]);
      pairs++;
    }
  }
  return pairs > 0 ? sum / pairs : undefined;
}

function selectDiverseGallery(
  weighted: WeightedFace[],
  representativeFaceId: string | undefined,
  maxSize: number,
): FaceRecord[] {
  if (weighted.length <= maxSize) return weighted.map((w) => w.face);

  const byId = new Map(weighted.map((w) => [w.face.id, w]));
  const selected: WeightedFace[] = [];
  const rep = representativeFaceId ? byId.get(representativeFaceId) : undefined;
  if (rep) {
    selected.push(rep);
  } else {
    const top = [...weighted].sort((a, b) => b.weight - a.weight)[0];
    if (top) selected.push(top);
  }

  const remaining = weighted.filter((w) => !selected.some((s) => s.face.id === w.face.id));
  while (selected.length < maxSize && remaining.length > 0) {
    let bestIdx = 0;
    let bestDiversity = -1;
    let bestWeight = -1;
    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i]!;
      let maxSim = 0;
      for (const picked of selected) {
        maxSim = Math.max(
          maxSim,
          cosineSimilarity(candidate.face.embedding, picked.face.embedding),
        );
      }
      const diversity = 1 - maxSim;
      if (diversity > bestDiversity || (diversity === bestDiversity && candidate.weight > bestWeight)) {
        bestDiversity = diversity;
        bestWeight = candidate.weight;
        bestIdx = i;
      }
    }
    selected.push(remaining.splice(bestIdx, 1)[0]!);
  }

  return selected.map((w) => w.face);
}

export function buildPersonProfiles(
  faces: FaceRecord[],
  people: Person[],
  forEmbeddingVersion?: number,
): PersonProfile[] {
  const confirmedIds = new Set(people.filter((p) => !p.isPlaceholder).map((p) => p.id));
  const byPerson = new Map<string, FaceRecord[]>();

  for (const face of faces) {
    if (!face.personId || !confirmedIds.has(face.personId)) continue;
    if (!isUsableReferenceFace(face, forEmbeddingVersion)) continue;
    const list = byPerson.get(face.personId) ?? [];
    list.push(face);
    byPerson.set(face.personId, list);
  }

  for (const person of people) {
    if (person.isPlaceholder || !confirmedIds.has(person.id)) continue;
    const avatarFace = syntheticAvatarFace(person, forEmbeddingVersion);
    if (!avatarFace || !isUsableReferenceFace(avatarFace, forEmbeddingVersion)) continue;
    const list = byPerson.get(person.id) ?? [];
    if (!list.some((f) => f.id === avatarFaceId(person.id))) {
      list.push(avatarFace);
      byPerson.set(person.id, list);
    }
  }

  const profiles: PersonProfile[] = [];
  for (const person of people) {
    if (person.isPlaceholder) continue;
    const personFaces = byPerson.get(person.id);
    if (!personFaces?.length) continue;

    const weighted = personFaces.map((face) => ({ face, weight: faceReferenceWeight(face) }));
    let galleryWeighted = weighted;

    if (weighted.length >= 2) {
      const medoid = weightedMedoidEmbedding(weighted);
      galleryWeighted = weighted.filter(
        (w) => cosineSimilarity(w.face.embedding, medoid) >= PROFILE_OUTLIER_THRESHOLD,
      );
      if (galleryWeighted.length === 0) galleryWeighted = weighted;
    }

    const repId = person.representativeFaceId;
    if (repId) {
      const rep = weighted.find((w) => w.face.id === repId);
      if (rep && !galleryWeighted.some((w) => w.face.id === repId)) {
        galleryWeighted = [...galleryWeighted, rep];
      }
    }

    const scoringEmbeddings = galleryWeighted.map((w) => w.face.embedding);
    const diverseFaces = selectDiverseGallery(galleryWeighted, repId, GALLERY_MAX_SIZE);
    const diverseEmbeddings = diverseFaces.map((f) => f.embedding);
    profiles.push({
      personId: person.id,
      personName: person.name,
      embedding: meanEmbedding(scoringEmbeddings),
      referenceEmbeddings: scoringEmbeddings,
      cohesion: computePersonCohesion(diverseEmbeddings),
    });
  }
  return profiles;
}

/** Best-of-gallery cosine similarity — standard 1:N face identification. */
export function scoreAgainstProfile(query: number[], profile: PersonProfile): number {
  if (profile.referenceEmbeddings.length === 0) {
    return cosineSimilarity(query, profile.embedding);
  }
  let best = -1;
  for (const ref of profile.referenceEmbeddings) {
    const score = cosineSimilarity(query, ref);
    if (score > best) best = score;
  }
  return best;
}

function passesMatchRatio(
  best: PersonMatchResult,
  runnerUp: PersonMatchResult | undefined,
  minRatio: number,
): boolean {
  if (!runnerUp || runnerUp.score <= 0) return true;
  return best.score / runnerUp.score >= minRatio;
}

export interface PersonMatchResult {
  personId: string;
  personName: string;
  score: number;
  margin: number;
  runnerUpPersonId?: string;
  runnerUpPersonName?: string;
  runnerUpScore?: number;
}

export function rankPersonMatches(
  embedding: number[],
  profiles: PersonProfile[],
): PersonMatchResult[] {
  const ranked: PersonMatchResult[] = [];
  for (const profile of profiles) {
    const score = scoreAgainstProfile(embedding, profile);
    ranked.push({
      personId: profile.personId,
      personName: profile.personName,
      score,
      margin: 0,
    });
  }
  ranked.sort((a, b) => b.score - a.score);
  if (ranked.length >= 2) {
    ranked[0]!.margin = ranked[0]!.score - ranked[1]!.score;
    ranked[0]!.runnerUpPersonId = ranked[1]!.personId;
    ranked[0]!.runnerUpPersonName = ranked[1]!.personName;
    ranked[0]!.runnerUpScore = ranked[1]!.score;
  } else if (ranked.length === 1) {
    ranked[0]!.margin = ranked[0]!.score;
  }
  return ranked;
}

export function findBestPersonMatchWithMargin(
  embedding: number[],
  profiles: PersonProfile[],
  options: MatchOptions = {},
): PersonMatchResult | null {
  const minScore = options.minScore ?? DEFAULT_FACE_MATCH_MIN_SCORE;
  const minMargin = options.minMargin ?? DEFAULT_FACE_MATCH_MIN_MARGIN;
  const minMatchRatio = options.minMatchRatio ?? MIN_MATCH_RATIO_REVIEW;
  const ranked = rankPersonMatches(embedding, profiles);
  if (ranked.length === 0) return null;
  const best = ranked[0]!;
  if (best.score < minScore) return null;
  if (best.margin < minMargin) return null;
  if (!passesMatchRatio(best, ranked[1], minMatchRatio)) return null;

  if (options.requireCohesionGate) {
    const profile = profiles.find((p) => p.personId === best.personId);
    if (
      profile?.cohesion !== undefined &&
      best.score < profile.cohesion * COHESION_GATE_FACTOR
    ) {
      return null;
    }
  }

  return best;
}

export type ClusterWithCentroid = {
  clusterId: string;
  faceIds: string[];
  photoIds: string[];
  representativeFaceId: string;
  centroid: number[];
  faces: FaceRecord[];
};

/** Faces processed between incremental cluster batch emissions. */
export const CLUSTER_FACE_BATCH_SIZE = 150;

export type ClusterBatchCallback = (
  changedClusters: ClusterWithCentroid[],
  progress: import('../../../src/shared/types').ClusterProgress,
) => void | Promise<void>;

import { yieldEventLoop } from '../asyncUtils';
import { getLibraryDb } from '../library/libraryDb';

/** Quality score for cluster seed ordering — confidence × face area. */
export function faceClusterQualityScore(face: FaceRecord): number {
  const area = face.box.w * face.box.h;
  return (face.confidence ?? 0) * area;
}

export function sortFacesForClustering(
  faces: FaceRecord[],
  photoDateMs: (photoId: string) => number = () => 0,
): FaceRecord[] {
  return [...faces].sort((a, b) => {
    const dateDiff = photoDateMs(b.photoId) - photoDateMs(a.photoId);
    if (dateDiff !== 0) return dateDiff;
    const qualityDiff = faceClusterQualityScore(b) - faceClusterQualityScore(a);
    if (qualityDiff !== 0) return qualityDiff;
    return b.id.localeCompare(a.id);
  });
}

function loadPhotoDateMap(photoIds: string[]): Map<string, number> {
  const map = new Map<string, number>();
  if (photoIds.length === 0) return map;
  const BATCH = 400;
  for (let i = 0; i < photoIds.length; i += BATCH) {
    const chunk = photoIds.slice(i, i + BATCH);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = getLibraryDb()
      .prepare(
        `SELECT id, effective_date_taken_ms FROM photos WHERE id IN (${placeholders})`,
      )
      .all(...chunk) as Array<{ id: string; effective_date_taken_ms: number }>;
    for (const row of rows) {
      map.set(String(row.id), Number(row.effective_date_taken_ms));
    }
  }
  return map;
}

function tryLoadPhotoDateMap(photoIds: string[]): Map<string, number> {
  if (photoIds.length === 0) return new Map();
  try {
    return loadPhotoDateMap(photoIds);
  } catch {
    return new Map();
  }
}

interface MutableFaceCluster {
  faceIds: string[];
  photoIds: string[];
  faces: FaceRecord[];
}

function averageLinkageSimilarity(a: MutableFaceCluster, b: MutableFaceCluster): number {
  let sum = 0;
  let count = 0;
  for (const fa of a.faces) {
    if (!isUsableReferenceFace(fa) || fa.embedding.length === 0) continue;
    for (const fb of b.faces) {
      if (!isUsableReferenceFace(fb) || fb.embedding.length === 0) continue;
      sum += cosineSimilarity(fa.embedding, fb.embedding);
      count++;
    }
  }
  return count > 0 ? sum / count : -1;
}

function mergeFaceClusters(a: MutableFaceCluster, b: MutableFaceCluster): MutableFaceCluster {
  const photoIds = [...a.photoIds];
  for (const photoId of b.photoIds) {
    if (!photoIds.includes(photoId)) photoIds.push(photoId);
  }
  return {
    faceIds: [...a.faceIds, ...b.faceIds],
    photoIds,
    faces: [...a.faces, ...b.faces],
  };
}

function toClusterWithCentroid(cluster: MutableFaceCluster): ClusterWithCentroid {
  const representativeFaceId = cluster.faces[0]!.id;
  const base: ClusterWithCentroid = {
    clusterId: representativeFaceId,
    faceIds: cluster.faceIds,
    photoIds: cluster.photoIds,
    representativeFaceId,
    centroid: [],
    faces: cluster.faces,
  };
  const centroid = computeClusterQueryEmbedding(base);
  return { ...base, centroid: [...centroid] };
}

/** Order-independent average-linkage agglomerative clustering. */
export function clusterUnknownFacesAgglomerative(
  unknown: FaceRecord[],
  clusterThreshold: number,
): ClusterWithCentroid[] {
  const lowQuality: FaceRecord[] = [];
  const usable: FaceRecord[] = [];
  for (const face of unknown) {
    if (isUsableReferenceFace(face) && face.embedding.length > 0) {
      usable.push(face);
    } else {
      lowQuality.push(face);
    }
  }

  let clusters: MutableFaceCluster[] = usable.map((face) => ({
    faceIds: [face.id],
    photoIds: [face.photoId],
    faces: [face],
  }));

  while (clusters.length > 1) {
    let bestI = -1;
    let bestJ = -1;
    let bestSim = -1;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const sim = averageLinkageSimilarity(clusters[i]!, clusters[j]!);
        if (sim > bestSim) {
          bestSim = sim;
          bestI = i;
          bestJ = j;
        }
      }
    }
    if (bestSim < clusterThreshold || bestI < 0 || bestJ < 0) break;

    const merged = mergeFaceClusters(clusters[bestI]!, clusters[bestJ]!);
    clusters = clusters.filter((_, idx) => idx !== bestI && idx !== bestJ);
    clusters.push(merged);
  }

  const mergedClusters = clusters.map(toClusterWithCentroid);
  const singletonClusters = lowQuality.map(
    (face): ClusterWithCentroid => ({
      clusterId: face.id,
      faceIds: [face.id],
      photoIds: [face.photoId],
      representativeFaceId: face.id,
      centroid: face.embedding.length > 0 ? [...face.embedding] : [],
      faces: [face],
    }),
  );

  return [...mergedClusters, ...singletonClusters].sort(
    (a, b) => b.faceIds.length - a.faceIds.length,
  );
}

export async function clusterUnknownFaces(
  faces: FaceRecord[],
  profiles: PersonProfile[],
  options: MatchOptions & {
    clusterThreshold?: number;
    batchSize?: number;
    onClusterBatch?: ClusterBatchCallback;
    photoDateMs?: (photoId: string) => number;
  } = {},
): Promise<ClusterWithCentroid[]> {
  void profiles;
  const clusterThreshold = options.clusterThreshold ?? DEFAULT_CLUSTER_THRESHOLD;
  const unknown = faces.filter((f) => !f.personId && !f.reviewSkipped);
  if (unknown.length === 0) return [];

  const photoIds = [...new Set(unknown.map((f) => f.photoId))];
  const photoDates = options.photoDateMs ? null : tryLoadPhotoDateMap(photoIds);
  const resolveDate =
    options.photoDateMs ?? ((photoId: string) => photoDates?.get(photoId) ?? 0);
  const ordered = sortFacesForClustering(unknown, resolveDate);
  const batchSize = options.batchSize ?? CLUSTER_FACE_BATCH_SIZE;
  const clusters = clusterUnknownFacesAgglomerative(ordered, clusterThreshold);

  if (options.onClusterBatch) {
    let done = 0;
    let batch: ClusterWithCentroid[] = [];
    for (let i = 0; i < clusters.length; i++) {
      const cluster = clusters[i]!;
      batch.push(cluster);
      done += cluster.faceIds.length;
      const isLast = i === clusters.length - 1;
      if (done >= batchSize || isLast) {
        await options.onClusterBatch(batch, {
          phase: 'clustering',
          done: Math.min(done, unknown.length),
          total: unknown.length,
          clustersReady: i + 1,
        });
        batch = [];
        await yieldEventLoop();
      }
    }
    await options.onClusterBatch([], {
      phase: 'done',
      done: unknown.length,
      total: unknown.length,
      clustersReady: clusters.length,
    });
  }

  return clusters;
}

/** Medoid face embedding for multi-face clusters; single face otherwise. */
export function computeClusterQueryEmbedding(cluster: ClusterWithCentroid): number[] {
  const usable = cluster.faces.filter(
    (f) => isUsableReferenceFace(f) && f.embedding.length > 0,
  );
  if (usable.length === 0) return cluster.centroid;
  if (usable.length === 1) return usable[0]!.embedding;

  let bestFace = usable[0]!;
  let bestAvg = -1;
  for (const candidate of usable) {
    let sum = 0;
    for (const other of usable) {
      if (other.id === candidate.id) continue;
      sum += cosineSimilarity(candidate.embedding, other.embedding);
    }
    const avg = sum / (usable.length - 1);
    if (avg > bestAvg) {
      bestAvg = avg;
      bestFace = candidate;
    }
  }
  return bestFace.embedding;
}

function computeClusterCohesion(cluster: ClusterWithCentroid): number | undefined {
  if (cluster.faces.length < 2) return undefined;
  const query =
    cluster.centroid.length > 0 ? cluster.centroid : computeClusterQueryEmbedding(cluster);
  if (query.length === 0) return undefined;
  let sum = 0;
  let count = 0;
  for (const face of cluster.faces) {
    if (!isUsableReferenceFace(face)) continue;
    sum += cosineSimilarity(face.embedding, query);
    count++;
  }
  return count > 0 ? sum / count : undefined;
}

function classifyReviewKind(
  topMatches: PersonMatchCandidate[],
  matchOptions: MatchOptions,
): FaceReviewKind {
  const suggestionMinScore = getReviewSuggestionMinScore(matchOptions);
  const best = topMatches[0];
  if (!best || best.score < suggestionMinScore) return 'unassigned';
  return 'suggested_match';
}

export function buildTopMatches(
  embedding: number[],
  profiles: PersonProfile[],
  matchOptions: MatchOptions = {},
): PersonMatchCandidate[] {
  const minScore = matchOptions.minScore ?? DEFAULT_FACE_MATCH_MIN_SCORE;
  const minMargin = matchOptions.minMargin ?? DEFAULT_FACE_MATCH_MIN_MARGIN;
  const minMatchRatio = matchOptions.minMatchRatio ?? MIN_MATCH_RATIO_REVIEW;
  const suggestionMinScore = getReviewSuggestionMinScore(matchOptions);
  const ranked = rankPersonMatches(embedding, profiles);
  const runnerUp = ranked[1];
  return ranked
    .filter((m) => m.score >= suggestionMinScore)
    .slice(0, REVIEW_TOP_MATCH_LIMIT)
    .map((m, i) => ({
      personId: m.personId,
      personName: m.personName,
      score: m.score,
      margin: m.margin,
      certain:
        i === 0 &&
        m.score >= minScore &&
        m.margin >= minMargin &&
        passesMatchRatio(m, runnerUp, minMatchRatio),
    }));
}

export function enrichClusterForReview(
  cluster: ClusterWithCentroid,
  profiles: PersonProfile[],
  matchOptions: MatchOptions,
  sampleFaceIds: string[],
): FaceReviewItem {
  const queryEmbedding =
    cluster.centroid.length > 0 ? cluster.centroid : computeClusterQueryEmbedding(cluster);
  const topMatches = buildTopMatches(queryEmbedding, profiles, matchOptions);
  const kind = classifyReviewKind(topMatches, matchOptions);

  return {
    id: cluster.clusterId,
    kind,
    faceIds: cluster.faceIds,
    photoIds: cluster.photoIds,
    representativeFaceId: sampleFaceIds[0] ?? cluster.representativeFaceId,
    sampleFaceIds,
    topMatches,
    clusterCohesion: computeClusterCohesion(cluster),
  };
}

export function buildFaceReviewItems(
  clusters: ClusterWithCentroid[],
  profiles: PersonProfile[],
  matchOptions: MatchOptions,
  pickSampleFaceIds: (faceIds: string[], preferredId?: string) => string[],
): FaceReviewItem[] {
  return clusters.map((cluster) => {
    const sampleFaceIds = pickSampleFaceIds(cluster.faceIds, cluster.representativeFaceId);
    return enrichClusterForReview(cluster, profiles, matchOptions, sampleFaceIds);
  });
}

export interface PlaceholderAssignResult {
  placeholdersCreated: number;
  facesAssigned: number;
}

export async function assignPlaceholderPersonsForUnknownClusters(
  facesStore: FacesStoreHandle,
  peopleStore: PeopleStoreHandle,
  options?: {
    clusterThreshold?: number;
    minClusterSize?: number;
    matchOptions?: MatchOptions;
  },
): Promise<PlaceholderAssignResult> {
  const clusterThreshold = options?.clusterThreshold ?? DEFAULT_CLUSTER_THRESHOLD;
  const minClusterSize = options?.minClusterSize ?? PLACEHOLDER_CLUSTER_MIN_SIZE;

  const allFaces = facesStore.getAll();
  const knownPeople = peopleStore.getAll().filter((p) => !p.isPlaceholder);
  const profiles = buildPersonProfiles(allFaces, knownPeople);

  const clusters = (
    await clusterUnknownFaces(allFaces, profiles, {
      clusterThreshold,
      ...options?.matchOptions,
    })
  ).filter((c) => c.faceIds.length >= minClusterSize);

  if (clusters.length === 0) {
    return { placeholdersCreated: 0, facesAssigned: 0 };
  }

  let placeholdersCreated = 0;
  let facesAssigned = 0;

  for (const cluster of clusters) {
    const unassigned = cluster.faceIds.filter((id) => !facesStore.get(id)?.personId);
    if (unassigned.length < minClusterSize) continue;

    const placeholderPeople = peopleStore.getPlaceholders();
    const placeholderProfiles: PersonProfile[] = [];
    for (const person of placeholderPeople) {
      const faces = facesStore.getByPerson(person.id).filter(isUsableReferenceFace);
      if (faces.length === 0) continue;
      const embeddings = faces.map((f) => f.embedding);
      placeholderProfiles.push({
        personId: person.id,
        personName: person.name,
        embedding: meanEmbedding(embeddings),
        referenceEmbeddings: embeddings,
        cohesion: computePersonCohesion(embeddings),
      });
    }

    const queryEmbedding = computeClusterQueryEmbedding(cluster);
    const existingMatch = findBestPersonMatchWithMargin(queryEmbedding, placeholderProfiles, {
      minScore: clusterThreshold,
      minMargin: 0,
    });

    let personId: string;
    if (existingMatch) {
      personId = existingMatch.personId;
    } else {
      const person = peopleStore.createPlaceholder(cluster.representativeFaceId);
      personId = person.id;
      placeholdersCreated++;
    }

    const { faces } = facesStore.assignPersonBatch(unassigned, personId);
    facesAssigned += faces.length;

    const person = peopleStore.get(personId);
    if (person && !person.representativeFaceId) {
      peopleStore.update(personId, { representativeFaceId: cluster.representativeFaceId });
    }
  }

  return { placeholdersCreated, facesAssigned };
}

export function buildAutoAssignProfiles(
  peopleStore: PeopleStoreHandle,
  options?: {
    forEmbeddingVersion?: number;
    queryEmbeddingLength?: number;
    referenceFaces?: FaceRecord[];
  },
  facesStore?: FacesStoreHandle,
): PersonProfile[] {
  const confirmedPeople = peopleStore.getAll().filter((p) => !p.isPlaceholder);
  const confirmedIds = new Set(confirmedPeople.map((p) => p.id));
  const referenceFaces =
    options?.referenceFaces ??
    (facesStore ? facesStore.getAll() : []).filter(
      (f) => f.personId && confirmedIds.has(f.personId),
    );
  const filtered = referenceFaces.filter((f) => {
    if (
      options?.queryEmbeddingLength !== undefined &&
      f.embedding.length !== options.queryEmbeddingLength
    ) {
      return false;
    }
    return true;
  });

  let profiles = buildPersonProfiles(
    filtered,
    confirmedPeople,
    options?.forEmbeddingVersion,
  );
  if (profiles.length === 0 && options?.forEmbeddingVersion !== undefined) {
    profiles = buildPersonProfiles(filtered, confirmedPeople, undefined);
  }
  return profiles;
}

export function matchKnownPersonForAutoAssign(
  embedding: number[],
  ai: {
    faceAutoAssignMinScore?: number;
    faceAutoAssignMinMargin?: number;
  },
  peopleStore: PeopleStoreHandle,
  facesStore: FacesStoreHandle,
  options?: { forEmbeddingVersion?: number },
): string | undefined {
  if (embedding.length === 0) return undefined;
  const profiles = buildAutoAssignProfiles(
    peopleStore,
    {
      forEmbeddingVersion: options?.forEmbeddingVersion,
      queryEmbeddingLength: embedding.length,
    },
    facesStore,
  );
  return findBestPersonMatchWithMargin(
    embedding,
    profiles,
    getAutoAssignMatchOptionsFromSettings(ai),
  )?.personId;
}

export function getMatchOptionsFromSettings(ai: {
  faceMatchMinScore?: number;
  faceMatchMinMargin?: number;
}): MatchOptions {
  return {
    minScore: ai.faceMatchMinScore ?? DEFAULT_FACE_MATCH_MIN_SCORE,
    minMargin: ai.faceMatchMinMargin ?? DEFAULT_FACE_MATCH_MIN_MARGIN,
    minMatchRatio: MIN_MATCH_RATIO_REVIEW,
  };
}

export function getAutoAssignMatchOptionsFromSettings(
  ai: {
    faceAutoAssignMinScore?: number;
    faceAutoAssignMinMargin?: number;
  },
  override?: { minScore?: number; minMargin?: number },
): MatchOptions {
  return {
    minScore:
      override?.minScore ?? ai.faceAutoAssignMinScore ?? DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE,
    minMargin:
      override?.minMargin ?? ai.faceAutoAssignMinMargin ?? DEFAULT_FACE_AUTO_ASSIGN_MIN_MARGIN,
    minMatchRatio: MIN_MATCH_RATIO_AUTO_ASSIGN,
    requireCohesionGate: true,
  };
}

export function getClusterThresholdFromSettings(ai: {
  faceClusterThreshold?: number;
}): number {
  return ai.faceClusterThreshold ?? DEFAULT_CLUSTER_THRESHOLD;
}
