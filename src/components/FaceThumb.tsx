import { memo, useState } from 'react';
import { faceUrl } from '../mediaUrls';

interface Props {
  faceId?: string;
  fallback?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

export default memo(function FaceThumb({ faceId, fallback, className, size = 'md' }: Props) {
  const [failed, setFailed] = useState(false);
  const sizeClass =
    size === 'sm' ? ' people-avatar-sm' : size === 'lg' ? ' people-avatar-lg' : '';

  if (!faceId || failed) {
    const letter = fallback?.trim().charAt(0).toUpperCase() || '?';
    return (
      <span
        className={`people-avatar people-avatar-fallback${sizeClass}${className ? ` ${className}` : ''}`}
      >
        {letter}
      </span>
    );
  }

  return (
    <img
      className={`people-avatar people-avatar-img${sizeClass}${className ? ` ${className}` : ''}`}
      src={faceUrl(faceId)}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
});
