import LibraryView from '../../app/LibraryView';
import { useLibrarySession } from '../../context/LibrarySessionContext';

interface Props {
  title?: string;
}

/** Stable library route body — not rebuilt via AppSession render props on selection. */
export function LibraryRouteContent({ title }: Props) {
  const session = useLibrarySession();
  const { defaultToolbarTitle, ...libraryProps } = session;

  return <LibraryView {...libraryProps} toolbarTitle={title ?? defaultToolbarTitle} />;
}
