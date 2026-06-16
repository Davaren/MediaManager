import { useAppSession } from '../context/AppSessionContext';
import NavBackButton from './ui/NavBackButton';

/** Consistent toolbar back control wired to the app content navigation stack. */
export default function ContentToolbarLeading() {
  const { canGoBack, onNavBack } = useAppSession();
  if (!canGoBack) return null;
  return <NavBackButton onClick={onNavBack} />;
}
