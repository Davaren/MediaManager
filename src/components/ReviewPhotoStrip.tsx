import { memo, useEffect, useState } from 'react';
import { thumbLoader, type ThumbPriority } from '../media/ThumbLoader';
import { usePhotoCellTap } from '../hooks/usePhotoCellTap';

interface Props {
  photoIds: string[];
  highlightFaceIds?: string[];
  limit?: number;
  touchPrimary?: boolean;
  loadPriority?: ThumbPriority;
  onOpenPhoto?: (photoId: string, opts?: { highlightFaceIds?: string[] }) => void;
  onPreviewPhoto?: (photoId: string, opts?: { highlightFaceIds?: string[] }) => void;
}

const ReviewPhotoThumb = memo(function ReviewPhotoThumb({
  photoId,
  priority,
  onClick,
  onDoubleClick,
}: {
  photoId: string;
  priority: ThumbPriority;
  onClick: (e: React.MouseEvent) => void;
  onDoubleClick: () => void;
}) {
  const [src, setSrc] = useState<string | undefined>(() => thumbLoader.getCachedUrl(photoId));

  useEffect(() => thumbLoader.subscribe(photoId, undefined, setSrc), [photoId]);

  useEffect(() => {
    void thumbLoader.request(photoId, priority).then(setSrc).catch(() => undefined);
  }, [photoId, priority]);

  return (
    <button
      type="button"
      className="review-photo-thumb"
      title="View source photo"
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    >
      {src ? (
        <img src={src} alt="" decoding="async" />
      ) : (
        <span className="review-photo-thumb-skeleton" aria-hidden />
      )}
    </button>
  );
});

export default function ReviewPhotoStrip({
  photoIds,
  highlightFaceIds,
  limit = 6,
  touchPrimary = false,
  loadPriority = 'visible',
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
        <ReviewPhotoThumb
          key={photoId}
          photoId={photoId}
          priority={loadPriority}
          onClick={(e) => handleThumbClick(photoId, e)}
          onDoubleClick={() => handleThumbDoubleClick(photoId)}
        />
      ))}
      {extra > 0 && <span className="review-photo-more">+{extra} more</span>}
    </div>
  );
}
