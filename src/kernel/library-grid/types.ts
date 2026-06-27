import type { SectionBoundary } from '../../shared/types';

export interface PhotosSessionMeta {
  sectionBoundaries: SectionBoundary[];
}

export const EMPTY_PHOTOS_SESSION_META: PhotosSessionMeta = {
  sectionBoundaries: [],
};
