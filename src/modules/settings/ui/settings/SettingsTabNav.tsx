import { useViewport } from '../../../../hooks/useViewport';
import { isCompactLayout } from '../../../../platform';
import { SETTINGS_ITEMS } from '@shell/nav/descriptions';
import type { SettingsTab } from '../SettingsView';
import SegmentedControl from '../../../../components/ui/SegmentedControl';

interface Props {
  activeSection: SettingsTab;
  onSectionChange: (section: SettingsTab) => void;
}

export default function SettingsTabNav({ activeSection, onSectionChange }: Props) {
  const { layout } = useViewport();
  const compact = isCompactLayout(layout);
  const tabs = SETTINGS_ITEMS.map((item) => ({
    value: item.id as SettingsTab,
    label: item.label,
  }));

  if (compact) {
    return (
      <SegmentedControl
        value={activeSection}
        options={tabs}
        onChange={onSectionChange}
        aria-label="Settings sections"
        className="settings-segmented"
      />
    );
  }

  return (
    <div className="settings-tabs dupe-tabs" role="tablist" aria-label="Settings sections">
      {SETTINGS_ITEMS.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={activeSection === item.id}
          className={`dupe-tab${activeSection === item.id ? ' active' : ''}`}
          onClick={() => onSectionChange(item.id as SettingsTab)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
