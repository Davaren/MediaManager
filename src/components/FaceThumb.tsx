import { memo, useEffect, useState, type ReactElement } from 'react';
import { faceUrl } from '../mediaUrls';

interface Props {
  faceId?: string;
  fallback?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  onRemove?: () => void;
  removeLabel?: string;
}

export default memo(function FaceThumb({
  faceId,
  fallback,
  className,
  size = 'md',
  onRemove,
  removeLabel = 'Remove from group',
}: Props) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [faceId]);

  const sizeClass =
    size === 'sm' ? ' people-avatar-sm' : size === 'lg' ? ' people-avatar-lg' : '';

  const avatarClass = `people-avatar${sizeClass}${className ? ` ${className}` : ''}`;

  let avatar: ReactElement;
  if (!faceId || failed) {
    const letter = fallback?.trim().charAt(0).toUpperCase() || '?';
    avatar = <span className={`${avatarClass} people-avatar-fallback`}>{letter}</span>;
  } else {
    avatar = (
      <img
        className={`${avatarClass} people-avatar-img`}
        src={faceUrl(faceId)}
        alt=""
        onError={() => setFailed(true)}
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
