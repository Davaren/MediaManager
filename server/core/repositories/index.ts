export type {
  PhotoCatalogRepository,
  LocationCounts,
  MetadataRepository,
  MetadataBackfillFilter,
  PhotoQueryRepository,
  PhotoQueryPageResult,
  TagReviewRepository,
  TagReviewScope,
  FacesStatsRepository,
  PersonStats,
} from './interfaces';

export {
  createRepositories,
  initRepositories,
  getRepositories,
  resetRepositoriesForTests,
  type Repositories,
  type RepositoryFactoryInput,
} from './factory';

export * from './sqlite';
export {
  InMemoryPhotoCatalogRepository,
  InMemoryMetadataRepository,
  InMemoryPhotoQueryRepository,
  InMemoryTagReviewRepository,
  InMemoryFacesStatsRepository,
} from './memory';
export type { InMemoryMetadataStore } from './memory';
