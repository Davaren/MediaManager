import type { ReactNode } from 'react';
import { useMenuTrigger } from '../../hooks/useMenuTrigger';
import { Menu } from './Menu';

interface Props {
  label: string;
  children: ReactNode;
  align?: 'left' | 'right';
  variant?: 'dropdown' | 'wide' | 'radio';
  className?: string;
  icon?: ReactNode;
}

export default function ToolbarOverflowButton({
  label,
  children,
  align = 'right',
  variant = 'dropdown',
  className,
  icon = '⋯',
}: Props) {
  const { triggerProps, menuProps } = useMenuTrigger({ align });

  return (
    <>
      <button
        {...triggerProps}
        className={['toolbar-group-btn', className].filter(Boolean).join(' ')}
        title={label}
        aria-label={label}
      >
        {icon}
      </button>
      <Menu
        {...menuProps}
        variant={variant}
        align={align}
        dismissOnScroll={false}
      >
        {children}
      </Menu>
    </>
  );
}
