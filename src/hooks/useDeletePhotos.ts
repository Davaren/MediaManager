import { useCallback } from 'react';
import { useBackgroundTasks } from '../context/BackgroundTasks';
import { deleteConfirmMessage, deleteProgressTitle } from '../deleteCopy';
import { formatBytes } from '../format';
import type { PhotoSummary } from '../shared/types';

export function useDeletePhotos(onComplete?: (ids: string[]) => void) {
  const { startDupeTrash } = useBackgroundTasks();

  return useCallback(
    (ids: string[], photos: PhotoSummary[]) => {
      if (ids.length === 0) return;
      const byId = new Map(photos.map((p) => [p.id, p]));
      let totalBytes = 0;
      for (const id of ids) {
        totalBytes += byId.get(id)?.size ?? 0;
      }
      const count = ids.length;
      const ok = window.confirm(deleteConfirmMessage(count, formatBytes(totalBytes)));
      if (!ok) return;
      startDupeTrash(ids, deleteProgressTitle(count));
      onComplete?.(ids);
    },
    [startDupeTrash, onComplete],
  );
}
