import { memo, useEffect, useState, type ReactElement } from 'react';
import { faceUrl, personAvatarUrl } from '../mediaUrls';

interface Props {
  faceId?: string;
  /** When set, loads the person's persistent avatar (survives cache purge and source removal). */
  personId?: string;
  fallback?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  onRemove?: () => void;
  removeLabel?: string;
}

export default memo(function FaceThumb({
  faceId,
  personId,
  fallback,
  className,
  size = 'md',
  onRemove,
  removeLabel = 'Remove from group',
}: Props) {
  const [failed, setFailed] = useState(false);
  const [useFaceFallback, setUseFaceFallback] = useState(false);

  useEffect(() => {
    setFailed(false);
    setUseFaceFallback(false);
  }, [faceId, personId]);

  const sizeClass =
    size === 'sm' ? ' people-avatar-sm' : size === 'lg' ? ' people-avatar-lg' : '';

  const avatarClass = `people-avatar${sizeClass}${className ? ` ${className}` : ''}`;

  const thumbSrc =
    personId && !useFaceFallback
      ? personAvatarUrl(personId)
      : faceId
        ? faceUrl(faceId)
        : undefined;

  let avatar: ReactElement;
  if (!thumbSrc || failed) {
    const letter = fallback?.trim().charAt(0).toUpperCase() || '?';
    avatar = <span className={`${avatarClass} people-avatar-fallback`}>{letter}</span>;
  } else {
    avatar = (
      <img
        className={`${avatarClass} people-avatar-img`}
        src={thumbSrc}
        alt=""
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

  if (!onRemove) return avatar;

  return (
    <span className="face-thumb-wrap">
      {avatar}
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
    </span>
  );
});
