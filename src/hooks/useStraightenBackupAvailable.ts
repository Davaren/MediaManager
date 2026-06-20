import { useEffect, useState } from 'react';
import { api } from '../api';
import { supportsImageStraighten } from '../platform';
import { isRepairablePhoto } from '../shared/imageRepair';
import type { PhotoSummary } from '../shared/types';

export function useStraightenBackupAvailable(
  photo: PhotoSummary | undefined,
  enabled: boolean,
): boolean {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (!enabled || !photo || !supportsImageStraighten() || !isRepairablePhoto(photo)) {
      setAvailable(false);
      return;
    }

    let cancelled = false;
    void api.hasStraightenBackup(photo.id).then((value) => {
      if (!cancelled) setAvailable(value);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, photo?.id, photo?.mtimeMs]);

  return available;
}
