import { memo, useEffect, useState, type ReactElement } from 'react';
import { faceCropLoader } from '../../../media/faceCropLoader';
import { type ThumbPriority } from '../../../media/ThumbLoader';
import { faceUrl, personAvatarUrl } from '../../../mediaUrls';

interface Props {
  faceId?: string;
  /** When set, loads the person's persistent avatar (survives cache purge and source removal). */
  personId?: string;
  fallback?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  /** When set, face crops load through the shared prefetch cache (review UI). */
  loadPriority?: ThumbPriority;
  onRemove?: () => void;
  removeLabel?: string;
  onSkipUnknown?: () => void;
  skipUnknownLabel?: string;
}

export default memo(function FaceThumb({
  faceId,
  personId,
  fallback,
  className,
  size = 'md',
  loadPriority,
  onRemove,
  removeLabel = 'Remove from group',
  onSkipUnknown,
  skipUnknownLabel = 'Leave unknown',
}: Props) {
  const [failed, setFailed] = useState(false);
  const [useFaceFallback, setUseFaceFallback] = useState(false);
  const useFaceCropCache = loadPriority !== undefined;
  const [cachedFaceSrc, setCachedFaceSrc] = useState<string | undefined>(() =>
    useFaceCropCache && faceId ? faceCropLoader.getCachedUrl(faceId) : undefined,
  );

  useEffect(() => {
    setFailed(false);
    setUseFaceFallback(false);
  }, [faceId, personId]);

  useEffect(() => {
    if (!useFaceCropCache || !faceId || (personId && !useFaceFallback)) {
      setCachedFaceSrc(undefined);
      return;
    }
    return faceCropLoader.subscribe(faceId, setCachedFaceSrc);
  }, [faceId, personId, useFaceFallback, useFaceCropCache]);

  useEffect(() => {
    if (!useFaceCropCache || !faceId || (personId && !useFaceFallback) || !loadPriority) return;
    void faceCropLoader.request(faceId, loadPriority).then(setCachedFaceSrc).catch(() => undefined);
  }, [faceId, personId, useFaceFallback, useFaceCropCache, loadPriority]);

  const sizeClass =
    size === 'sm' ? ' people-avatar-sm' : size === 'lg' ? ' people-avatar-lg' : '';

  const avatarClass = `people-avatar${sizeClass}${className ? ` ${className}` : ''}`;

  const thumbSrc =
    personId && !useFaceFallback
      ? personAvatarUrl(personId, faceId)
      : faceId
        ? useFaceCropCache
          ? cachedFaceSrc ?? faceCropLoader.getCachedUrl(faceId)
          : faceUrl(faceId)
        : undefined;

  let avatar: ReactElement;
  if (!thumbSrc || failed) {
    const letter = fallback?.trim().charAt(0).toUpperCase() || '?';
    avatar = <span className={`${avatarClass} people-avatar-fallback`}>{letter}</span>;
  } else {
    avatar = (
      <img
        key={personId ? `${personId}:${faceId ?? ''}` : faceId}
        className={`${avatarClass} people-avatar-img`}
        src={thumbSrc}
        alt=""
        decoding="async"
        onError={() => {
          if (personId && faceId && !useFaceFallback) {
            setUseFaceFallback(true);
          } else {
            setFailed(true);
          }
        }}
      />
    );
  }

  if (!onRemove && !onSkipUnknown) return avatar;

  return (
    <span className="face-thumb-wrap">
      {avatar}
      {onSkipUnknown && (
        <button
          type="button"
          className="face-thumb-skip"
          aria-label={skipUnknownLabel}
          title={skipUnknownLabel}
          onClick={(e) => {
            e.stopPropagation();
            onSkipUnknown();
          }}
        >
          ?
        </button>
      )}
      {onRemove && (
        <button
          type="button"
          className="face-thumb-remove"
          aria-label={removeLabel}
          title={removeLabel}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          ×
        </button>
      )}
    </span>
  );
});
