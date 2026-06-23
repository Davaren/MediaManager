import { useAppSessionActions } from '../context/AppSessionContext';
import { useContentNavCanGoBack } from '../hooks/useContentNavCanGoBack';
import NavBackButton from './ui/NavBackButton';

/** Consistent toolbar back control wired to the app content navigation stack. */
export default function ContentToolbarLeading() {
  const canGoBack = useContentNavCanGoBack();
  const { onNavBack } = useAppSessionActions();
  if (!canGoBack) return null;
  return <NavBackButton onClick={onNavBack} />;
}
