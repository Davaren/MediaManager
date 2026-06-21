import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { api } from '../api';
import { bypassRefresh } from '../shared/refreshBypass';

type PhotoChangeListener = () => void;

interface PhotoChangeCoordinatorValue {
  subscribe: (listener: PhotoChangeListener, debounceMs?: number) => () => void;
  notify: () => void;
}

const PhotoChangeCoordinatorContext = createContext<PhotoChangeCoordinatorValue | null>(null);

export function PhotoChangeCoordinatorProvider({ children }: { children: ReactNode }) {
  const listenersRef = useRef(new Map<PhotoChangeListener, number>());
  const timersRef = useRef(new Map<PhotoChangeListener, ReturnType<typeof setTimeout>>());

  const notify = useCallback(() => {
    for (const listener of listenersRef.current.keys()) {
      listener();
    }
  }, []);

  const subscribe = useCallback((listener: PhotoChangeListener, debounceMs = 200) => {
    listenersRef.current.set(listener, debounceMs);
    return () => {
      listenersRef.current.delete(listener);
      const timer = timersRef.current.get(listener);
      if (timer) {
        clearTimeout(timer);
        timersRef.current.delete(listener);
      }
    };
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    const unsub = api.onPhotosChanged(() => {
      if (bypassRefresh('photosChangedPub')) return;
      for (const [listener, debounceMs] of listenersRef.current.entries()) {
        const existing = timers.get(listener);
        if (existing) clearTimeout(existing);
        const timer = setTimeout(() => {
          timers.delete(listener);
          listener();
        }, Math.max(0, debounceMs));
        timers.set(listener, timer);
      }
    });

    return () => {
      unsub();
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const value = useMemo(() => ({ subscribe, notify }), [subscribe, notify]);

  return (
    <PhotoChangeCoordinatorContext.Provider value={value}>
      {children}
    </PhotoChangeCoordinatorContext.Provider>
  );
}

export function usePhotoChangeEffect(listener: PhotoChangeListener, debounceMs = 200) {
  const ctx = useContext(PhotoChangeCoordinatorContext);
  useEffect(() => {
    if (ctx) return ctx.subscribe(listener, debounceMs);
    return api.onPhotosChanged(listener);
  }, [ctx, listener, debounceMs]);
}

export function usePhotoChangeCoordinator(): PhotoChangeCoordinatorValue {
  const ctx = useContext(PhotoChangeCoordinatorContext);
  if (!ctx) throw new Error('usePhotoChangeCoordinator must be used within PhotoChangeCoordinatorProvider');
  return ctx;
}
