import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface ScrubberMarker {
  y: number;
  label: string;
}

interface Props {
  markers: ScrubberMarker[];
  contentHeight: number;
  scrollTop: number;
  maxScroll: number;
  viewportHeight: number;
  /** Live preview while dragging — should be cheap (no network). */
  onScrollTo: (scrollTop: number) => void;
  /** Final position when drag ends — may load unloaded content. */
  onScrubCommit?: (scrollTop: number) => void;
  onScrubbingChange?: (scrubbing: boolean) => void;
}

const THUMB_MIN = 28;
const MAX_SCRUBBER_TICKS = 48;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Sample markers for DOM ticks while preserving order for label lookup. */
function sampleScrubberMarkers(markers: ScrubberMarker[], maxTicks: number): ScrubberMarker[] {
  if (markers.length <= maxTicks) return markers;
  const step = (markers.length - 1) / (maxTicks - 1);
  const sampled: ScrubberMarker[] = [];
  for (let i = 0; i < maxTicks; i++) {
    sampled.push(markers[Math.round(i * step)]!);
  }
  return sampled;
}

function labelAtScrollTop(scrollTop: number, markers: ScrubberMarker[]): string {
  if (markers.length === 0) return '';
  let label = markers[0].label;
  for (const marker of markers) {
    if (marker.y <= scrollTop + 24) label = marker.label;
    else break;
  }
  return label;
}

export default function ScrollScrubber({
  markers,
  contentHeight,
  scrollTop,
  maxScroll,
  viewportHeight,
  onScrollTo,
  onScrubCommit,
  onScrubbingChange,
}: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [dragScrollTop, setDragScrollTop] = useState<number | null>(null);
  const pendingScrollRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const expanded = dragging || hovering;
  const thumbHeight = Math.max(THUMB_MIN, (viewportHeight / contentHeight) * viewportHeight);
  const trackTravel = Math.max(viewportHeight - thumbHeight, 1);
  const displayScrollTop = dragging && dragScrollTop !== null ? dragScrollTop : scrollTop;
  const thumbTop = maxScroll > 0 ? (displayScrollTop / maxScroll) * trackTravel : 0;
  const label = labelAtScrollTop(displayScrollTop, markers);
  const tickMarkers = useMemo(
    () => sampleScrubberMarkers(markers, MAX_SCRUBBER_TICKS),
    [markers],
  );

  const flushPendingScroll = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (pendingScrollRef.current !== null) {
      onScrollTo(pendingScrollRef.current);
      pendingScrollRef.current = null;
    }
  }, [onScrollTo]);

  const scrollFromClientY = useCallback(
    (clientY: number, immediate = false) => {
      const track = trackRef.current;
      if (!track || maxScroll <= 0) return;
      const rect = track.getBoundingClientRect();
      const ratio = clamp((clientY - rect.top - thumbHeight / 2) / trackTravel, 0, 1);
      const nextScroll = ratio * maxScroll;
      setDragScrollTop(nextScroll);
      if (immediate) {
        flushPendingScroll();
        onScrollTo(nextScroll);
        return;
      }
      pendingScrollRef.current = nextScroll;
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (pendingScrollRef.current !== null) {
          onScrollTo(pendingScrollRef.current);
          pendingScrollRef.current = null;
        }
      });
    },
    [maxScroll, onScrollTo, thumbHeight, trackTravel, flushPendingScroll],
  );

  useEffect(() => () => flushPendingScroll(), [flushPendingScroll]);

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    trackRef.current?.setPointerCapture(e.pointerId);
    setDragging(true);
    onScrubbingChange?.(true);
    scrollFromClientY(e.clientY, true);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragging) return;
    scrollFromClientY(e.clientY);
  };

  const endDrag = () => {
    if (!dragging) return;
    flushPendingScroll();
    const finalTop = pendingScrollRef.current ?? dragScrollTop ?? scrollTop;
    pendingScrollRef.current = null;
    setDragScrollTop(null);
    setDragging(false);
    onScrubbingChange?.(false);
    onScrubCommit?.(finalTop);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!dragging) return;
    trackRef.current?.releasePointerCapture(e.pointerId);
    endDrag();
  };

  const handlePointerCancel = () => {
    endDrag();
  };

  return (
    <div
      className={`scroll-scrubber${expanded ? ' expanded' : ''}${dragging ? ' dragging' : ''}`}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => {
        if (!dragging) setHovering(false);
      }}
      aria-hidden
    >
      <div
        ref={trackRef}
        className="scroll-scrubber-track"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        {tickMarkers.length > 1 &&
          tickMarkers.map((marker) => (
            <span
              key={`${marker.y}-${marker.label}`}
              className="scroll-scrubber-tick"
              style={{ top: `${(marker.y / contentHeight) * 100}%` }}
              title={marker.label}
            />
          ))}
        <div className="scroll-scrubber-thumb" style={{ height: thumbHeight, transform: `translateY(${thumbTop}px)` }} />
      </div>
      {expanded && label && (
        <div className="scroll-scrubber-label" style={{ top: thumbTop + thumbHeight / 2 }}>
          {label}
        </div>
      )}
    </div>
  );
}
