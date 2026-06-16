import { useEffect, useState } from 'react';
import {
  BREAKPOINT_COMPACT,
  resolveViewportLayout,
  type ViewportLayout,
} from '../platform/breakpoints';

export interface ViewportState {
  layout: ViewportLayout;
  width: number;
  /** True when coarse pointer or compact width — prefer touch-first UI. */
  touchPrimary: boolean;
}

function readTouchPrimary(width: number): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  return coarse || width <= BREAKPOINT_COMPACT;
}

function readViewport(width: number): ViewportState {
  return {
    layout: resolveViewportLayout(width),
    width,
    touchPrimary: readTouchPrimary(width),
  };
}

function readInitialViewport(): ViewportState {
  if (typeof window === 'undefined') {
    return { layout: 'desktop', width: 1280, touchPrimary: false };
  }
  return readViewport(window.innerWidth);
}

export function useViewport(): ViewportState {
  const [viewport, setViewport] = useState<ViewportState>(readInitialViewport);

  useEffect(() => {
    const update = () => setViewport(readViewport(window.innerWidth));

    update();
    window.addEventListener('resize', update);

    const coarseMq = window.matchMedia('(pointer: coarse)');
    const onCoarseChange = () => update();
    coarseMq.addEventListener('change', onCoarseChange);

    return () => {
      window.removeEventListener('resize', update);
      coarseMq.removeEventListener('change', onCoarseChange);
    };
  }, []);

  return viewport;
}
