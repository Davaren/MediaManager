import type { ReactNode } from 'react';
import type { ThemePreference } from '../shared/types';
import AppToolbarActions from './AppToolbarActions';
import { Toolbar, ToolbarGroups, ToolbarStart } from './ui/Toolbar';

interface Props {
  title: string;
  'aria-label'?: string;
  startSlot?: ReactNode;
  theme: ThemePreference;
  onThemeChange: (t: ThemePreference) => void;
  settingsActive?: boolean;
  onOpenSettings: () => void;
}

export default function ViewToolbar({
  title,
  startSlot,
  theme,
  onThemeChange,
  settingsActive,
  onOpenSettings,
  'aria-label': ariaLabel,
}: Props) {
  return (
    <Toolbar aria-label={ariaLabel ?? title}>
      <ToolbarStart>
        <h1>{title}</h1>
        {startSlot}
      </ToolbarStart>
      <ToolbarGroups>
        <AppToolbarActions
          theme={theme}
          onThemeChange={onThemeChange}
          settingsActive={settingsActive}
          onOpenSettings={onOpenSettings}
        />
      </ToolbarGroups>
    </Toolbar>
  );
}
