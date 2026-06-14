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
  DEFAULT_FACE_MATCH_MIN_MARGIN,
  DEFAULT_FACE_MATCH_MIN_SCORE,
  DEFAULT_CLUSTER_THRESHOLD,
} from '../../../src/shared/types';
import type { FacesStore } from './facesStore';
import type { PeopleStore } from './peopleStore';

/** Minimum faces in a similar-unknown cluster before creating a placeholder person. */
export const PLACEHOLDER_CLUSTER_MIN_SIZE = 5;

/** Below this average intra-cluster similarity, review UI warns the cluster may be mixed. */
export { LOW_CLUSTER_COHESION_THRESHOLD } from '../../../src/shared/types';

const MIN_REFERENCE_CONFIDENCE = 0.6;
const PROFILE_OUTLIER_THRESHOLD = 0.45;
const TOP_MATCH_LIMIT = 3;
const MIN_MATCH_RATIO = 1.08;
const ESTIMATED_DECODE_MAX_PX = 1280;
const MIN_FACE_PX = 40;

export interface MatchOptions {
  minScore?: number;
  minMargin?: number;
}

export interface PersonProfile {
  personId: string;
  personName: string;
  embedding: number[];
  referenceEmbeddings: number[][];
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
  if ((face.confidence ?? 0) < MIN_REFERENCE_CONFIDENCE) return false;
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

  const profiles: PersonProfile[] = [];
  for (const person of people) {
    if (person.isPlaceholder) continue;
    const personFaces = byPerson.get(person.id);
    if (!personFaces?.length) continue;

    let embeddings = personFaces.map((f) => f.embedding);
    if (embeddings.length >= 2) {
      const mean = meanEmbedding(embeddings);
      const filteredFaces = personFaces.filter(
        (f) => cosineSimilarity(f.embedding, mean) >= PROFILE_OUTLIER_THRESHOLD,
      );
      if (filteredFaces.length > 0) {
        embeddings = filteredFaces.map((f) => f.embedding);
      }
    }

    profiles.push({
      personId: person.id,
      personName: person.name,
      embedding: meanEmbedding(embeddings),
      referenceEmbeddings: embeddings,
    });
  }
  return profiles;
}

function scoreAgainstProfile(query: number[], profile: PersonProfile): number {
  if (profile.referenceEmbeddings.length === 0) {
    return cosineSimilarity(query, profile.embedding);
  }
  if (profile.referenceEmbeddings.length === 1) {
    return cosineSimilarity(query, profile.referenceEmbeddings[0]);
  }
  let maxScore = 0;
  for (const ref of profile.referenceEmbeddings) {
    maxScore = Math.max(maxScore, cosineSimilarity(query, ref));
  }
  return maxScore;
}

function passesMatchRatio(best: PersonMatchResult, runnerUp?: PersonMatchResult): boolean {
  if (!runnerUp || runnerUp.score <= 0) return true;
  return best.score / runnerUp.score >= MIN_MATCH_RATIO;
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
    ranked[0].margin = ranked[0].score - ranked[1].score;
    ranked[0].runnerUpPersonId = ranked[1].personId;
    ranked[0].runnerUpPersonName = ranked[1].personName;
    ranked[0].runnerUpScore = ranked[1].score;
  } else if (ranked.length === 1) {
    ranked[0].margin = ranked[0].score;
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
  const ranked = rankPersonMatches(embedding, profiles);
  if (ranked.length === 0) return null;
  const best = ranked[0];
  if (best.score < minScore) return null;
  if (best.margin < minMargin) return null;
  if (!passesMatchRatio(best, ranked[1])) return null;
  return best;
}

/** @deprecated Use findBestPersonMatchWithMargin against person profiles. */
export function findBestPersonMatch(
  embedding: number[],
  knownFaces: FaceRecord[],
  peopleNames: Map<string, string>,
  threshold = DEFAULT_FACE_MATCH_MIN_SCORE,
): { personId: string; personName: string; score: number } | null {
  const people: Person[] = [...peopleNames.entries()].map(([id, name]) => ({
    id,
    name,
    createdAt: 0,
  }));
  const profiles = buildPersonProfiles(knownFaces, people);
  const match = findBestPersonMatchWithMargin(embedding, profiles, {
    minScore: threshold,
    minMargin: 0,
  });
  if (!match) return null;
  return { personId: match.personId, personName: match.personName, score: match.score };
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

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export async function clusterUnknownFaces(
  faces: FaceRecord[],
  profiles: PersonProfile[],
  options: MatchOptions & {
    clusterThreshold?: number;
    batchSize?: number;
    onClusterBatch?: ClusterBatchCallback;
  } = {},
): Promise<ClusterWithCentroid[]> {
  const clusterThreshold = options.clusterThreshold ?? DEFAULT_CLUSTER_THRESHOLD;
  const unknown = faces.filter((f) => !f.personId);
  if (unknown.length === 0) return [];

  const clusters: ClusterWithCentroid[] = [];
  const batchSize = options.batchSize ?? CLUSTER_FACE_BATCH_SIZE;
  const lastEmittedFaceCount = new Map<string, number>();

  const emitChangedClusters = async (done: number) => {
    if (!options.onClusterBatch) return;
    const sorted = [...clusters].sort((a, b) => b.faceIds.length - a.faceIds.length);
    const changed: ClusterWithCentroid[] = [];
    for (const cluster of sorted) {
      const prev = lastEmittedFaceCount.get(cluster.clusterId) ?? 0;
      if (cluster.faceIds.length > prev) {
        lastEmittedFaceCount.set(cluster.clusterId, cluster.faceIds.length);
        changed.push(cluster);
      }
    }
    if (changed.length > 0) {
      await options.onClusterBatch(changed, {
        phase: 'clustering',
        done,
        total: unknown.length,
        clustersReady: sorted.length,
      });
      await yieldEventLoop();
    }
  };

  for (let i = 0; i < unknown.length; i++) {
    const face = unknown[i];
    if (!isUsableReferenceFace(face)) {
      clusters.push({
        clusterId: face.id,
        faceIds: [face.id],
        photoIds: [face.photoId],
        representativeFaceId: face.id,
        centroid: face.embedding.length > 0 ? [...face.embedding] : [],
        faces: [face],
      });
    } else {
      let assigned = false;
      for (const cluster of clusters) {
        const query =
          cluster.centroid.length > 0 ? cluster.centroid : computeClusterQueryEmbedding(cluster);
        const score = cosineSimilarity(face.embedding, query);
        if (score >= clusterThreshold) {
          cluster.faceIds.push(face.id);
          cluster.faces.push(face);
          if (!cluster.photoIds.includes(face.photoId)) {
            cluster.photoIds.push(face.photoId);
          }
          cluster.centroid = computeClusterQueryEmbedding(cluster);
          assigned = true;
          break;
        }
      }
      if (!assigned) {
        clusters.push({
          clusterId: face.id,
          faceIds: [face.id],
          photoIds: [face.photoId],
          representativeFaceId: face.id,
          centroid: [...face.embedding],
          faces: [face],
        });
      }
    }

    if (options.onClusterBatch && ((i + 1) % batchSize === 0 || i === unknown.length - 1)) {
      await emitChangedClusters(i + 1);
    }
  }

  const result = clusters.sort((a, b) => b.faceIds.length - a.faceIds.length);

  if (options.onClusterBatch) {
    await options.onClusterBatch([], {
      phase: 'done',
      done: unknown.length,
      total: unknown.length,
      clustersReady: result.length,
    });
  }

  return result;
}

/** Medoid face embedding for multi-face clusters; single face otherwise. */
export function computeClusterQueryEmbedding(cluster: ClusterWithCentroid): number[] {
  const usable = cluster.faces.filter(
    (f) => isUsableReferenceFace(f) && f.embedding.length > 0,
  );
  if (usable.length === 0) return cluster.centroid;
  if (usable.length === 1) return usable[0].embedding;

  let bestFace = usable[0];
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
  const minScore = matchOptions.minScore ?? DEFAULT_FACE_MATCH_MIN_SCORE;
  const minMargin = matchOptions.minMargin ?? DEFAULT_FACE_MATCH_MIN_MARGIN;
  const best = topMatches[0];
  if (!best || best.score < minScore) return 'unassigned';
  if ((best.margin ?? 0) < minMargin * 0.5) return 'unassigned';
  return 'suggested_match';
}

export function buildTopMatches(
  embedding: number[],
  profiles: PersonProfile[],
  matchOptions: MatchOptions = {},
): PersonMatchCandidate[] {
  const minScore = matchOptions.minScore ?? DEFAULT_FACE_MATCH_MIN_SCORE;
  const minMargin = matchOptions.minMargin ?? DEFAULT_FACE_MATCH_MIN_MARGIN;
  const ranked = rankPersonMatches(embedding, profiles);
  const runnerUp = ranked[1];
  return ranked
    .filter((m) => m.score >= minScore)
    .slice(0, TOP_MATCH_LIMIT)
    .map((m, i) => ({
      personId: m.personId,
      personName: m.personName,
      score: m.score,
      margin: m.margin,
      certain:
        i === 0 &&
        m.score >= minScore &&
        m.margin >= minMargin &&
        passesMatchRatio(m, runnerUp),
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
  facesStore: FacesStore,
  peopleStore: PeopleStore,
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

export function getMatchOptionsFromSettings(ai: {
  faceMatchMinScore?: number;
  faceMatchMinMargin?: number;
}): MatchOptions {
  return {
    minScore: ai.faceMatchMinScore ?? DEFAULT_FACE_MATCH_MIN_SCORE,
    minMargin: ai.faceMatchMinMargin ?? DEFAULT_FACE_MATCH_MIN_MARGIN,
  };
}

export function getClusterThresholdFromSettings(ai: {
  faceClusterThreshold?: number;
}): number {
  return ai.faceClusterThreshold ?? DEFAULT_CLUSTER_THRESHOLD;
}
