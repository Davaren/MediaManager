import { useCallback } from 'react';
import { useBackgroundTaskActions } from '../context/BackgroundTasks';
import { deleteConfirmMessage, deleteProgressTitle } from '../deleteCopy';
import { formatBytes } from '../format';
import { confirmAsync } from '../lib/globalFeedback';
import type { PhotoSummary } from '../shared/types';

export function useDeletePhotos(onComplete?: (ids: string[]) => void) {
  const { startDupeTrash } = useBackgroundTaskActions();

  return useCallback(
    async (ids: string[], photos: PhotoSummary[]) => {
      if (ids.length === 0) return;
      const byId = new Map(photos.map((p) => [p.id, p]));
      let totalBytes = 0;
      for (const id of ids) {
        totalBytes += byId.get(id)?.size ?? 0;
      }
      const count = ids.length;
      const ok = await confirmAsync({
        message: deleteConfirmMessage(count, formatBytes(totalBytes)),
        destructive: true,
      });
      if (!ok) return;
      startDupeTrash(ids, { title: deleteProgressTitle(count) });
      onComplete?.(ids);
    },
    [startDupeTrash, onComplete],
  );
}
