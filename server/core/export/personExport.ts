import type { PersonDetail, PersonExportResult } from '../../../src/shared/types';
import { exportPhotosToFolder, type PhotosExportDeps } from './photosExport';

export type { PhotosExportDeps } from './photosExport';

export async function exportPersonToFolder(
  personId: string,
  destDir: string,
  deps: PhotosExportDeps & {
    getPersonDetail: (personId: string) => PersonDetail;
  },
): Promise<PersonExportResult> {
  const detail = deps.getPersonDetail(personId);
  const { person, photoIds } = detail;
  const result = await exportPhotosToFolder(
    {
      photoIds,
      destDir,
      collectionTitle: person.name,
      highlightPersonId: personId,
    },
    deps,
  );
  return {
    rootDir: result.rootDir,
    personName: person.name,
    photos: result.photos,
    errors: result.errors,
  };
}
