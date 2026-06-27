import { useCallback, useEffect, useState } from 'react';
import type { LibrarySearchState } from '../../../../shared/librarySearch';
import { defaultLibrarySearchState } from '../../../../shared/librarySearch';

export function useSearchHub() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<LibrarySearchState>(defaultLibrarySearchState());

  const openSearchHub = useCallback((initial?: Partial<LibrarySearchState>) => {
    setDraft({ ...defaultLibrarySearchState(), ...initial });
    setOpen(true);
  }, []);

  const closeSearchHub = useCallback(() => {
    setOpen(false);
  }, []);

  const updateDraft = useCallback((patch: Partial<LibrarySearchState>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openSearchHub();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openSearchHub]);

  return {
    open,
    draft,
    setDraft,
    updateDraft,
    openSearchHub,
    closeSearchHub,
  };
}
