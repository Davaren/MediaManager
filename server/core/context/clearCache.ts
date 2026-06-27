import type { ClearCacheRequest, ClearCacheResult } from '../../../src/shared/types';
import { clearCacheCategories } from '../cacheManagement';
import type { createPhotoIndex } from '../catalogStores';

type PhotoIndex = ReturnType<typeof createPhotoIndex>;
import type { ManagedLocation } from '../../../src/shared/types';

export interface ClearCacheHost {
  locations: ManagedLocation[];
  index: PhotoIndex;
  invalidateAiCaches: () => void;
}

export function orchestrateClearCache(
  request: ClearCacheRequest,
  host: ClearCacheHost,
): Promise<ClearCacheResult> {
  return clearCacheCategories(
    request.categories,
    request.groups,
    {
      locations: host.locations,
      index: host.index,
    },
    host.invalidateAiCaches,
  );
}
