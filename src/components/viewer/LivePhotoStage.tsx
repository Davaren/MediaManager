import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { api } from '../../api';
import { loadLayoutPrefs, updateLayoutPrefs } from '../../shared/layoutPrefs';
import type { PhotoSummary } from '../../shared/types';

const HOLD_MS = 200;

interface Props {
  photo: PhotoSummary;
  stillSrc: string;
  motionVideoSrc: string | null;
  transformStyle?: CSSProperties;
  slideshowActive?: boolean;
  zoomPanBlocked?: boolean;
  onContextMenu?: (e: React.MouseEvent) => void;
  children?: ReactNode;
}

export default function LivePhotoStage({
  photo,
  stillSrc,
  motionVideoSrc,
  transformStyle,
  slideshowActive = false,
  zoomPanBlocked = false,
  onContextMenu,
  children,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const motionAttemptedRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const [motionAttempted, setMotionAttempted] = useState(false);
  const [showHint, setShowHint] = useState(
    () => !loadLayoutPrefs().livePhotoHoldHintDismissed,
  );

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const stopMotion = useCallback(() => {
    clearHoldTimer();
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.currentTime = 0;
    }
    setPlaying(false);
  }, [clearHoldTimer]);

  useEffect(() => {
    stopMotion();
    motionAttemptedRef.current = false;
    setMotionAttempted(false);
    setPlaybackFailed(false);
  }, [photo.id, stillSrc, motionVideoSrc, stopMotion]);

  useEffect(() => () => clearHoldTimer(), [clearHoldTimer]);

  const startMotion = useCallback(() => {
    if (slideshowActive || !motionVideoSrc || playbackFailed) return;
    const video = videoRef.current;
    if (!video) return;
    motionAttemptedRef.current = true;
    setMotionAttempted(true);
    setPlaying(true);
    void video.play().catch(() => {
      setPlaybackFailed(true);
      setPlaying(false);
    });
    if (showHint) {
      setShowHint(false);
      updateLayoutPrefs({ livePhotoHoldHintDismissed: true });
    }
  }, [slideshowActive, motionVideoSrc, playbackFailed, showHint]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (slideshowActive || !motionVideoSrc || e.button !== 0) return;
      if ((e.target as HTMLElement).closest('button, a, input, textarea')) return;
      clearHoldTimer();
      holdTimerRef.current = setTimeout(startMotion, HOLD_MS);
    },
    [slideshowActive, motionVideoSrc, clearHoldTimer, startMotion],
  );

  const onPointerUp = useCallback(() => {
    if (playing) stopMotion();
    else clearHoldTimer();
  }, [playing, stopMotion, clearHoldTimer]);

  return (
    <div
      className={`live-photo-stage${playing ? ' live-photo-stage--playing' : ''}`}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <span className="live-photo-badge live-photo-badge--viewer" aria-hidden>
        LIVE
      </span>
      {showHint && motionVideoSrc && !slideshowActive && (
        <div className="live-photo-hint">Press and hold for Live Photo</div>
      )}
      <div
        className="live-photo-still-wrap"
        style={!playing && !zoomPanBlocked ? transformStyle : undefined}
      >
        <img
          src={stillSrc}
          alt={photo.name}
          draggable={false}
          className="live-photo-still preview-media-element"
          onContextMenu={onContextMenu}
        />
        {children}
      </div>
      {motionVideoSrc && !slideshowActive && (
        <video
          ref={videoRef}
          className={`live-photo-motion${playing ? ' live-photo-motion--visible' : ''}`}
          src={motionVideoSrc}
          playsInline
          muted
          preload="none"
          onError={() => {
            if (!motionAttemptedRef.current) return;
            setPlaybackFailed(true);
            setPlaying(false);
          }}
          onEnded={stopMotion}
        />
      )}
      {playbackFailed && motionAttempted && motionVideoSrc && (
        <div className="live-photo-fallback">
          <button
            type="button"
            className="button-secondary"
            onClick={() => void api.openPhotoExternal(photo.livePhotoCompanionId ?? photo.id)}
          >
            Open motion in default player
          </button>
        </div>
      )}
    </div>
  );
}
