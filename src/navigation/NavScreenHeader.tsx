import ContentToolbarLeading from '../components/ContentToolbarLeading';
import AppToolbar from '../components/AppToolbar';

interface Props {
  title: string;
  variant?: 'simple' | 'tabbed' | 'wizard';
}

export default function NavScreenHeader({ title, variant = 'simple' }: Props) {
  return (
    <AppToolbar
      title={title}
      variant={variant}
      leadingSlot={<ContentToolbarLeading />}
    />
  );
}
