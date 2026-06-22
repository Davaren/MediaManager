import { createContext, useContext } from 'react';
import type { LibraryViewProps } from '../app/LibraryView';

/** Library route session — volatile grid/selection state; consumed by LibraryRouteContent only. */
export type LibrarySessionValue = Omit<LibraryViewProps, 'toolbarTitle'> & {
  defaultToolbarTitle: string;
};

const LibrarySessionContext = createContext<LibrarySessionValue | null>(null);

export function LibrarySessionProvider({
  value,
  children,
}: {
  value: LibrarySessionValue;
  children: React.ReactNode;
}) {
  return (
    <LibrarySessionContext.Provider value={value}>{children}</LibrarySessionContext.Provider>
  );
}

export function useLibrarySession(): LibrarySessionValue {
  const ctx = useContext(LibrarySessionContext);
  if (!ctx) throw new Error('useLibrarySession must be used within LibrarySessionProvider');
  return ctx;
}
