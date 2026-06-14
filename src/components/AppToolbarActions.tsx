import { supportsAiAnalysis } from '../platform';
import type { ThemePreference } from '../shared/types';
import { ToolbarGroup, ToolbarSeparator } from './ui/Toolbar';

function ThemeToggle({
  theme,
  onChange,
}: {
  theme: ThemePreference;
  onChange: (t: ThemePreference) => void;
}) {
  return (
    <>
      {(['light', 'system', 'dark'] as ThemePreference[]).map((t) => (
        <button
          key={t}
          type="button"
          className={['toolbar-group-btn', theme === t ? 'active' : ''].filter(Boolean).join(' ')}
          aria-pressed={theme === t}
          onClick={() => onChange(t)}
        >
          {t[0].toUpperCase() + t.slice(1)}
        </button>
      ))}
    </>
  );
}

interface Props {
  theme: ThemePreference;
  onThemeChange: (t: ThemePreference) => void;
  settingsActive?: boolean;
  onOpenSettings: () => void;
}

export default function AppToolbarActions({
  theme,
  onThemeChange,
  settingsActive,
  onOpenSettings,
}: Props) {
  return (
    <>
      {supportsAiAnalysis() && (
        <>
          <ToolbarGroup label="Settings">
            <button
              type="button"
              className={['toolbar-group-btn', settingsActive ? 'active' : ''].filter(Boolean).join(' ')}
              title="AI settings"
              aria-label="AI settings"
              aria-current={settingsActive ? 'page' : undefined}
              onClick={onOpenSettings}
            >
              ⚙ Settings
            </button>
          </ToolbarGroup>
          <ToolbarSeparator />
        </>
      )}
      <ToolbarGroup label="Theme">
        <ThemeToggle theme={theme} onChange={onThemeChange} />
      </ToolbarGroup>
    </>
  );
}
