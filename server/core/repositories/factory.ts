import type { PhotoIndex } from '../store';
import type { MetadataStoreSqlite } from '../library/metadataStoreSqlite';
import type { PlannerBuildDeps } from '../query/queryPlanner';
import { useSqliteCatalog } from '../library/storePlan';
import type { PhotoCatalogRepository } from './interfaces/photoCatalogRepository';
import type { MetadataRepository } from './interfaces/metadataRepository';
import type { PhotoQueryRepository } from './interfaces/photoQueryRepository';
import type { TagReviewRepository } from './interfaces/tagReviewRepository';
import type { FacesStatsRepository } from './interfaces/facesStatsRepository';
import {
  SqlitePhotoCatalogRepository,
  SqliteMetadataRepository,
  SqlitePhotoQueryRepository,
  SqliteTagReviewRepository,
  SqliteFacesStatsRepository,
} from './sqlite';
import {
  InMemoryPhotoCatalogRepository,
  InMemoryMetadataRepository,
  InMemoryPhotoQueryRepository,
  InMemoryTagReviewRepository,
  InMemoryFacesStatsRepository,
} from './memory';

export interface Repositories {
  catalog: PhotoCatalogRepository;
  metadata: MetadataRepository;
  photoQuery: PhotoQueryRepository;
  tagReview: TagReviewRepository;
  facesStats: FacesStatsRepository;
}

export interface RepositoryFactoryInput {
  index: PhotoIndex;
  metadataStore: MetadataStoreSqlite;
  getPlannerDeps: () => PlannerBuildDeps;
}

let sharedRepositories: Repositories | null = null;

export function createRepositories(input: RepositoryFactoryInput): Repositories {
  const { index, metadataStore, getPlannerDeps } = input;

  if (useSqliteCatalog()) {
    const metadata = new SqliteMetadataRepository(metadataStore);
    return {
      catalog: new SqlitePhotoCatalogRepository(index),
      metadata,
      photoQuery: new SqlitePhotoQueryRepository(getPlannerDeps, index, metadata),
      tagReview: new SqliteTagReviewRepository(),
      facesStats: new SqliteFacesStatsRepository(),
    };
  }

  const catalog = new InMemoryPhotoCatalogRepository(index);
  const metadata = new InMemoryMetadataRepository({}, catalog, metadataStore);
  return {
    catalog,
    metadata,
    photoQuery: new InMemoryPhotoQueryRepository(getPlannerDeps, index, metadata),
    tagReview: new InMemoryTagReviewRepository(),
    facesStats: new InMemoryFacesStatsRepository(),
  };
}

export function initRepositories(input: RepositoryFactoryInput): Repositories {
  sharedRepositories = createRepositories(input);
  return sharedRepositories;
}

export function getRepositories(): Repositories {
  if (!sharedRepositories) {
    throw new Error('Repositories not initialized — call initRepositories first');
  }
  return sharedRepositories;
}

export function resetRepositoriesForTests(): void {
  sharedRepositories = null;
}
