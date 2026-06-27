import { describe, it, expect } from 'vitest';
import { filterAnalyzableIds, filterStraightenableIds } from './contextMenuScope';
import type { PhotoSummary } from './types';

describe('filterAnalyzableIds', () => {
  const photo: PhotoSummary = {
    id: 'p1',
    name: 'still.jpg',
    ext: '.jpg',
    kind: 'photo',
    locationId: 'loc',
    path: '/a/still.jpg',
    size: 1,
    mtimeMs: 1,
    birthtimeMs: 1,
  };
  const video: PhotoSummary = {
    id: 'v1',
    name: 'clip.mp4',
    ext: '.mp4',
    kind: 'video',
    locationId: 'loc',
    path: '/a/clip.mp4',
    size: 1,
    mtimeMs: 1,
    birthtimeMs: 1,
  };

  it('includes photos and videos', () => {
    const getPhoto = (id: string) => (id === 'p1' ? photo : id === 'v1' ? video : undefined);
    const ids = filterAnalyzableIds(['p1', 'v1'], getPhoto);
    expect(ids).toEqual(['p1', 'v1']);
  });

  it('includes live companion video when the still is selected', () => {
    const still: PhotoSummary = {
      ...photo,
      id: 'still',
      isLivePhoto: true,
      livePhotoCompanionId: 'mov',
    };
    const mov: PhotoSummary = {
      ...video,
      id: 'mov',
      name: 'clip.MOV',
      ext: '.mov',
      livePhotoRole: 'companion',
      livePhotoCompanionId: 'still',
    };
    const getPhoto = (id: string) => (id === 'still' ? still : id === 'mov' ? mov : undefined);
    expect(filterAnalyzableIds(['still'], getPhoto)).toEqual(['still']);
    expect(filterAnalyzableIds(['mov'], getPhoto)).toEqual(['mov']);
  });

  it('maps companion rows to primary still for straighten', () => {
    const still: PhotoSummary = {
      ...photo,
      id: 'still',
      isLivePhoto: true,
      livePhotoCompanionId: 'mov',
    };
    const mov: PhotoSummary = {
      ...video,
      id: 'mov',
      name: 'clip.MOV',
      ext: '.mov',
      livePhotoRole: 'companion',
      livePhotoCompanionId: 'still',
    };
    const getPhoto = (id: string) => (id === 'still' ? still : id === 'mov' ? mov : undefined);
    expect(filterStraightenableIds(['mov'], getPhoto)).toEqual(['still']);
    expect(filterStraightenableIds(['still'], getPhoto)).toEqual(['still']);
  });
});
