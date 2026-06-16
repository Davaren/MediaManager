import { thumbUrl } from '../mediaUrls';
import { usePhotoCellTap } from '../hooks/usePhotoCellTap';

interface Props {
  photoIds: string[];
  highlightFaceIds?: string[];
  limit?: number;
  touchPrimary?: boolean;
  onOpenPhoto?: (photoId: string, opts?: { highlightFaceIds?: string[] }) => void;
  onPreviewPhoto?: (photoId: string, opts?: { highlightFaceIds?: string[] }) => void;
}

export default function ReviewPhotoStrip({
  photoIds,
  highlightFaceIds,
  limit = 6,
  touchPrimary = false,
  onOpenPhoto,
  onPreviewPhoto,
}: Props) {
  const { handleClick: handlePhotoCellTap, handleDoubleClick: handlePhotoCellDoubleTap } =
    usePhotoCellTap(touchPrimary);
  const shown = photoIds.slice(0, limit);
  const extra = photoIds.length - shown.length;

  if (shown.length === 0) {
    return <p className="review-empty-hint">No source photos available.</p>;
  }

  const openOpts = highlightFaceIds ? { highlightFaceIds } : undefined;

  const handleThumbClick = (photoId: string, e: React.MouseEvent) => {
    handlePhotoCellTap(photoId, e, {
      onSingle: () => onPreviewPhoto?.(photoId, openOpts),
      onDouble: () => onOpenPhoto?.(photoId, openOpts),
    });
  };

  const handleThumbDoubleClick = (photoId: string) => {
    handlePhotoCellDoubleTap({
      onSingle: () => onPreviewPhoto?.(photoId, openOpts),
      onDouble: () => onOpenPhoto?.(photoId, openOpts),
    });
  };

  return (
    <div className="review-photo-strip">
      {shown.map((photoId) => (
        <button
          key={photoId}
          type="button"
          className="review-photo-thumb"
          title="View source photo"
          onClick={(e) => handleThumbClick(photoId, e)}
          onDoubleClick={() => handleThumbDoubleClick(photoId)}
        >
          <img src={thumbUrl(photoId)} alt="" loading="lazy" />
        </button>
      ))}
      {extra > 0 && <span className="review-photo-more">+{extra} more</span>}
    </div>
  );
}
