import { useCallback, useState } from 'react';
import type { PhoneBrowserState } from '../components/phone/PhoneBrowserView';

export function usePhoneSession() {
  const [phoneBrowser, setPhoneBrowser] = useState<PhoneBrowserState | null>(null);

  const openPhoneBrowser = useCallback((state: PhoneBrowserState) => {
    setPhoneBrowser(state);
  }, []);

  const closePhoneBrowser = useCallback(() => {
    setPhoneBrowser(null);
  }, []);

  return {
    phoneBrowser,
    setPhoneBrowser,
    openPhoneBrowser,
    closePhoneBrowser,
  };
}
