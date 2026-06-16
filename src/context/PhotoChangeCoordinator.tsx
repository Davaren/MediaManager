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

type PhotoChangeListener = () => void;

interface PhotoChangeCoordinatorValue {
  subscribe: (listener: PhotoChangeListener, debounceMs?: number) => () => void;
  notify: () => void;
}

const PhotoChangeCoordinatorContext = createContext<PhotoChangeCoordinatorValue | null>(null);

export function PhotoChangeCoordinatorProvider({ children }: { children: ReactNode }) {
  const listenersRef = useRef(new Map<PhotoChangeListener, number>());

  const notify = useCallback(() => {
    for (const listener of listenersRef.current.keys()) {
      listener();
    }
  }, []);

  const subscribe = useCallback((listener: PhotoChangeListener, debounceMs = 200) => {
    listenersRef.current.set(listener, debounceMs);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const pending = new Set<PhotoChangeListener>();

    const flush = () => {
      timer = null;
      for (const listener of pending) listener();
      pending.clear();
    };

    const unsub = api.onPhotosChanged(() => {
      for (const listener of listenersRef.current.keys()) {
        pending.add(listener);
      }
      if (pending.size === 0) return;
      if (timer) clearTimeout(timer);
      const maxDebounce = Math.max(200, ...[...listenersRef.current.values()]);
      timer = setTimeout(flush, maxDebounce);
    });

    return () => {
      unsub();
      if (timer) clearTimeout(timer);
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
