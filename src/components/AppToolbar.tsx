import type { ReactNode } from 'react';
import { useViewport } from '../hooks/useViewport';
import { isCompactLayout } from '../platform';
import NavBackButton from './ui/NavBackButton';
import { Toolbar, ToolbarGroups, ToolbarStart } from './ui/Toolbar';
import ToolbarOverflowButton from './ui/ToolbarOverflowButton';

export type AppToolbarVariant = 'simple' | 'browse' | 'wizard' | 'tabbed' | 'scoped';

interface BaseProps {
  title: string;
  variant?: AppToolbarVariant;
  'aria-label'?: string;
  leadingSlot?: ReactNode;
  startSlot?: ReactNode;
  endSlot?: ReactNode;
  overflowItems?: ReactNode;
  showBack?: boolean;
  onBack?: () => void;
  children?: ReactNode;
}

export default function AppToolbar({
  title,
  variant = 'simple',
  leadingSlot,
  startSlot,
  endSlot,
  overflowItems,
  showBack,
  onBack,
  children,
  'aria-label': ariaLabel,
}: BaseProps) {
  const { layout } = useViewport();
  const compact = isCompactLayout(layout);

  const leading =
    leadingSlot ??
    (showBack && onBack ? <NavBackButton onClick={onBack} /> : undefined);

  return (
    <>
      <Toolbar aria-label={ariaLabel ?? title} className={[
        compact ? 'app-toolbar-compact' : undefined,
        variant !== 'simple' ? `app-toolbar--${variant}` : undefined,
      ].filter(Boolean).join(' ') || undefined}>
        <ToolbarStart>
          {leading}
          <h1 className={compact ? 'library-toolbar-title' : undefined}>{title}</h1>
          {startSlot}
        </ToolbarStart>
        {(endSlot || (compact && overflowItems)) && (
          <ToolbarGroups>
            {endSlot}
            {compact && overflowItems && (
              <ToolbarOverflowButton label="More options" align="right">
                {overflowItems}
              </ToolbarOverflowButton>
            )}
          </ToolbarGroups>
        )}
      </Toolbar>
      {children}
    </>
  );
}
