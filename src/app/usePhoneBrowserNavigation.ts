import { useCallback, useEffect, useRef } from 'react';
import type { ManagedLocation } from '../shared/types';
import { PHONE_BROWSER_HISTORY_KEY } from './phoneBrowserHistory';
import type { PhoneBrowserState } from '../components/phone/PhoneBrowserView';

export function usePhoneBrowserNavigation(
  isPhoneBrowserActive: boolean,
  phoneBrowser: PhoneBrowserState | null,
  locations: ManagedLocation[],
  openPhoneFrame: (state: PhoneBrowserState) => void,
  closePhoneFrame: () => void,
  setPhoneBrowser: (state: PhoneBrowserState | null) => void,
) {
  const phoneBrowserPushedRef = useRef(false);

  const openPhoneBrowser = useCallback(
    (
      location: ManagedLocation,
      opts?: {
        category?: PhoneBrowserState['category'];
        chatId?: number;
        itemId?: string;
        highlightMessageId?: number;
      },
    ) => {
      const fresh = locations.find((l) => l.id === location.id) ?? location;
      const state: PhoneBrowserState = {
        location: fresh,
        category: opts?.category,
        chatId: opts?.chatId,
        itemId: opts?.itemId,
        highlightMessageId: opts?.highlightMessageId,
      };
      window.history.pushState({ [PHONE_BROWSER_HISTORY_KEY]: true }, '');
      phoneBrowserPushedRef.current = true;
      setPhoneBrowser(state);
      openPhoneFrame(state);
    },
    [locations, openPhoneFrame, setPhoneBrowser],
  );

  const closePhoneBrowser = useCallback(() => {
    if (phoneBrowserPushedRef.current) {
      phoneBrowserPushedRef.current = false;
      window.history.back();
      return;
    }
    setPhoneBrowser(null);
    closePhoneFrame();
  }, [closePhoneFrame, setPhoneBrowser]);

  useEffect(() => {
    const onPopState = () => {
      if (isPhoneBrowserActive && phoneBrowser) {
        phoneBrowserPushedRef.current = false;
        setPhoneBrowser(null);
        closePhoneFrame();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isPhoneBrowserActive, phoneBrowser, closePhoneFrame, setPhoneBrowser]);

  return { openPhoneBrowser, closePhoneBrowser };
}
