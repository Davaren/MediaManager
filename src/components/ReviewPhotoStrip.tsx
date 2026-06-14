import { thumbUrl } from '../mediaUrls';

interface Props {
  photoIds: string[];
  highlightFaceIds?: string[];
  limit?: number;
  onOpenPhoto?: (photoId: string, opts?: { highlightFaceIds?: string[] }) => void;
}

export default function ReviewPhotoStrip({
  photoIds,
  highlightFaceIds,
  limit = 6,
  onOpenPhoto,
}: Props) {
  const shown = photoIds.slice(0, limit);
  const extra = photoIds.length - shown.length;

  if (shown.length === 0) {
    return <p className="review-empty-hint">No source photos available.</p>;
  }

  return (
    <div className="review-photo-strip">
      {shown.map((photoId) => (
        <button
          key={photoId}
          type="button"
          className="review-photo-thumb"
          title="View source photo"
          onClick={() => onOpenPhoto?.(photoId, { highlightFaceIds })}
        >
          <img src={thumbUrl(photoId)} alt="" loading="lazy" />
        </button>
      ))}
      {extra > 0 && <span className="review-photo-more">+{extra} more</span>}
    </div>
  );
}
