import { downloadMediaUrl } from './mediaUrls';

async function triggerBrowserDownload(photoId: string, fileName: string): Promise<void> {
  const res = await fetch(downloadMediaUrl(photoId));
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function downloadBackupPhotosInBrowser(
  photoIds: string[],
  getPhotoName: (id: string) => Promise<string>,
): Promise<{ saved: string[]; failed: { id: string; error: string }[] }> {
  const saved: string[] = [];
  const failed: { id: string; error: string }[] = [];

  for (const id of photoIds) {
    try {
      const name = await getPhotoName(id);
      await triggerBrowserDownload(id, name);
      saved.push(name);
      if (photoIds.length > 1) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    } catch (err) {
      failed.push({ id, error: err instanceof Error ? err.message : String(err) });
    }
  }

  return { saved, failed };
}
