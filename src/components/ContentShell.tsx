import type { ReactNode } from 'react';
import AppToolbar from './AppToolbar';
import type { AppToolbarVariant } from './AppToolbar';

interface Props {
  title: string;
  variant?: AppToolbarVariant;
  leadingSlot?: ReactNode;
  endSlot?: ReactNode;
  tabNav?: ReactNode;
  className?: string;
  bodyClassName?: string;
  'aria-label'?: string;
  children: ReactNode;
}

/** Shared flex column shell: toolbar + optional tab row + scrollable body. */
export default function ContentShell({
  title,
  variant = 'simple',
  leadingSlot,
  endSlot,
  tabNav,
  className,
  bodyClassName,
  'aria-label': ariaLabel,
  children,
}: Props) {
  return (
    <div className={['content-panel', className].filter(Boolean).join(' ')}>
      <AppToolbar
        title={title}
        variant={variant}
        leadingSlot={leadingSlot}
        endSlot={endSlot}
        aria-label={ariaLabel ?? title}
      >
        {tabNav}
      </AppToolbar>
      <div className={['content-body', bodyClassName].filter(Boolean).join(' ')}>{children}</div>
    </div>
  );
}
