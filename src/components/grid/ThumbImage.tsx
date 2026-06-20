import { memo, useEffect, useRef, useState } from 'react';
import { thumbLoader, type ThumbPriority } from '../../media/ThumbLoader';

interface Props {
  photoId: string;
  cacheVersion?: number;
  priority?: ThumbPriority;
  /** Skip IntersectionObserver when parent already virtualizes visibility. */
  eager?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

const ThumbImage = memo(function ThumbImage({
  photoId,
  cacheVersion,
  priority = 'visible',
  eager = false,
  className,
  style,
}: Props) {
  const [src, setSrc] = useState<string | undefined>(() =>
    thumbLoader.getCachedUrl(photoId, cacheVersion),
  );
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(eager);

  useEffect(() => {
    if (eager) {
      setVisible(true);
      return;
    }
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setVisible(true);
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [eager]);

  useEffect(() => {
    if (!visible) return;
    return thumbLoader.subscribe(photoId, cacheVersion, setSrc);
  }, [photoId, cacheVersion, visible]);

  useEffect(() => {
    if (!visible) return;
    void thumbLoader.request(photoId, priority, cacheVersion).then(setSrc).catch(() => {});
  }, [photoId, cacheVersion, priority, visible]);

  return (
    <div ref={ref} className={className} style={style}>
      {src ? (
        <img src={src} alt="" className="photo-thumb loaded" draggable={false} decoding="async" />
      ) : (
        <div className="photo-thumb skeleton" aria-hidden />
      )}
    </div>
  );
});

export default ThumbImage;
