import { useEffect, useRef } from 'react';

interface Options {
  active: boolean;
  enabled: boolean;
  isPlayable: boolean;
  playbackFailed: boolean;
  durationMs?: number;
  /** Changes when the current slide changes (e.g. photo id). */
  slideKey: string;
  intervalSeconds: number;
  onAdvance: () => void;
}

async function playMedia(element: HTMLMediaElement): Promise<void> {
  try {
    await element.play();
    return;
  } catch {
    if (!element.muted) {
      element.muted = true;
      try {
        await element.play();
      } catch {
        /* browser blocked autoplay */
      }
    }
  }
}

export function useSlideshowAdvance({
  active,
  enabled,
  isPlayable,
  playbackFailed,
  durationMs,
  slideKey,
  intervalSeconds,
  onAdvance,
}: Options) {
  const mediaRef = useRef<HTMLMediaElement>(null);
  const activeRef = useRef(active);
  const enabledRef = useRef(enabled);
  const onAdvanceRef = useRef(onAdvance);

  activeRef.current = active;
  enabledRef.current = enabled;
  onAdvanceRef.current = onAdvance;

  useEffect(() => {
    if (!active || !enabled || !isPlayable || playbackFailed) return;

    let advanced = false;
    let safetyTimer: ReturnType<typeof setTimeout> | null = null;
    let cleanupListeners: (() => void) | undefined;

    const advanceOnce = () => {
      if (advanced) return;
      if (!activeRef.current || !enabledRef.current) return;
      advanced = true;
      if (safetyTimer) clearTimeout(safetyTimer);
      onAdvanceRef.current();
    };

    const scheduleSafety = (media: HTMLMediaElement) => {
      const durationSec =
        Number.isFinite(media.duration) && media.duration > 0
          ? media.duration
          : durationMs && Number.isFinite(durationMs) && durationMs > 0
            ? durationMs / 1000
            : null;
      if (durationSec == null) return;
      if (safetyTimer) clearTimeout(safetyTimer);
      const remaining = Math.max(0, durationSec - media.currentTime);
      safetyTimer = setTimeout(advanceOnce, remaining * 1000 + 1500);
    };

    const attachListeners = (media: HTMLMediaElement) => {
      const handleEnded = () => advanceOnce();
      const handleTimeUpdate = () => {
        if (!Number.isFinite(media.duration) || media.duration <= 0) return;
        if (media.currentTime >= Math.max(0, media.duration - 0.35)) advanceOnce();
      };
      const handleLoadedMetadata = () => {
        media.currentTime = 0;
        scheduleSafety(media);
        void playMedia(media);
      };
      const handleDurationChange = () => scheduleSafety(media);

      media.addEventListener('ended', handleEnded);
      media.addEventListener('timeupdate', handleTimeUpdate);
      media.addEventListener('loadedmetadata', handleLoadedMetadata);
      media.addEventListener('durationchange', handleDurationChange);

      if (media.readyState >= 1) {
        media.currentTime = 0;
        scheduleSafety(media);
        void playMedia(media);
      }

      return () => {
        media.removeEventListener('ended', handleEnded);
        media.removeEventListener('timeupdate', handleTimeUpdate);
        media.removeEventListener('loadedmetadata', handleLoadedMetadata);
        media.removeEventListener('durationchange', handleDurationChange);
      };
    };

    const raf = requestAnimationFrame(() => {
      const media = mediaRef.current;
      if (!media) return;
      cleanupListeners = attachListeners(media);
    });

    return () => {
      cancelAnimationFrame(raf);
      cleanupListeners?.();
      if (safetyTimer) clearTimeout(safetyTimer);
    };
  }, [active, enabled, isPlayable, playbackFailed, slideKey, durationMs]);

  useEffect(() => {
    if (!active || !enabled) return;
    if (isPlayable && !playbackFailed) return;

    const delayMs =
      isPlayable && durationMs && Number.isFinite(durationMs) && durationMs > 0
        ? durationMs
        : intervalSeconds * 1000;

    const timer = window.setTimeout(() => onAdvanceRef.current(), delayMs);
    return () => window.clearTimeout(timer);
  }, [active, enabled, isPlayable, playbackFailed, durationMs, slideKey, intervalSeconds]);

  return { mediaRef };
}
