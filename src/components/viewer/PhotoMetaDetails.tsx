import { formatBytes, formatDate, formatDuration } from '../../format';
import { photoDimensions } from '../../shared/photoDimensions';
import type { PhotoSummary } from '../../shared/types';

interface Props {
  photo: PhotoSummary;
  photoPath?: string | null;
  similarDistance?: number;
  onCopyPath?: (path: string) => void;
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    /* ignore */
  }
}

export default function PhotoMetaDetails({ photo, photoPath, similarDistance, onCopyPath }: Props) {
  const dims = photoDimensions(photo);

  return (
    <dl className="viewer-meta-dl">
      {similarDistance !== undefined && (
        <>
          <dt>Similarity</dt>
          <dd>~{similarDistance.toFixed(3)}</dd>
        </>
      )}
      <dt>Dimensions</dt>
      <dd>{dims}</dd>
      <dt>Size</dt>
      <dd>{formatBytes(photo.size)}</dd>
      {photo.durationMs !== undefined && (
        <>
          <dt>Duration</dt>
          <dd>{formatDuration(photo.durationMs)}</dd>
        </>
      )}
      {photo.birthtimeMs !== undefined && (
        <>
          <dt>Created</dt>
          <dd>{formatDate(photo.birthtimeMs)}</dd>
        </>
      )}
      <dt>Modified</dt>
      <dd>{formatDate(photo.mtimeMs)}</dd>
      {photoPath && (
        <>
          <dt>Location</dt>
          <dd className="viewer-meta-path">
            <span title={photoPath}>{photoPath}</span>
            <button
              type="button"
              className="icon-button viewer-copy-path"
              title="Copy path"
              aria-label="Copy path"
              onClick={() => (onCopyPath ? onCopyPath(photoPath) : void copyText(photoPath))}
            >
              ⧉
            </button>
          </dd>
        </>
      )}
    </dl>
  );
}

export function PhotoViewerRating({ rating }: { rating?: number }) {
  if (rating === undefined) return null;
  return (
    <span className="viewer-header-rating" aria-label={`Rating ${rating} of 5`}>
      {'★'.repeat(rating)}
      {'☆'.repeat(5 - rating)}
    </span>
  );
}
