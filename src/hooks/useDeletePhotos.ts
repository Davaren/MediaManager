import { useCallback } from 'react';
import { useBackgroundTaskActions } from '../context/BackgroundTasks';
import { deleteConfirmMessage, deleteProgressTitle } from '../deleteCopy';
import { formatBytes } from '../format';
import { confirmAsync } from '../lib/globalFeedback';
import type { PhotoSummary } from '../shared/types';

interface DeletePhotosOptions {
  /** Called immediately after the user confirms, before trash finishes. */
  onRemoved?: (ids: string[]) => void;
  /** Called after trash completes successfully on the server. */
  onComplete?: (ids: string[]) => void;
}

export function useDeletePhotos(options?: DeletePhotosOptions) {
  const { startDupeTrash } = useBackgroundTaskActions();
  const onRemoved = options?.onRemoved;
  const onComplete = options?.onComplete;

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
      startDupeTrash(ids, {
        title: deleteProgressTitle(count),
        onComplete: () => onComplete?.(ids),
      });
      onRemoved?.(ids);
    },
    [startDupeTrash, onComplete, onRemoved],
  );
}
