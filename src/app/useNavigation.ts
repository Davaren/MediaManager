import { useCallback, useEffect, useRef, useState } from 'react';
import type { ManagedLocation } from '../shared/types';
import type { PhoneBrowserState } from '../components/phone/PhoneBrowserView';
import { PHONE_BROWSER_HISTORY_KEY, type AppView } from './types';

export function useNavigation(initialView: AppView = 'library') {
  const [view, setView] = useState<AppView>(initialView);
  const [phoneBrowser, setPhoneBrowser] = useState<PhoneBrowserState | null>(null);
  const phoneBrowserPushedRef = useRef(false);

  const openPhoneBrowser = useCallback(
    (
      location: ManagedLocation,
      locations: ManagedLocation[],
      opts?: Pick<PhoneBrowserState, 'category' | 'chatId' | 'highlightMessageId'>,
    ) => {
      const fresh = locations.find((l) => l.id === location.id) ?? location;
      window.history.pushState({ [PHONE_BROWSER_HISTORY_KEY]: true }, '');
      phoneBrowserPushedRef.current = true;
      setView('phone-browser');
      setPhoneBrowser({
        location: fresh,
        category: opts?.category,
        chatId: opts?.chatId,
        highlightMessageId: opts?.highlightMessageId,
      });
    },
    [],
  );

  const closePhoneBrowser = useCallback(() => {
    setPhoneBrowser(null);
    setView('library');
    phoneBrowserPushedRef.current = false;
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (view === 'phone-browser' && phoneBrowser) {
        closePhoneBrowser();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [view, phoneBrowser, closePhoneBrowser]);

  return {
    view,
    setView,
    phoneBrowser,
    setPhoneBrowser,
    openPhoneBrowser,
    closePhoneBrowser,
    phoneBrowserPushedRef,
  };
}
