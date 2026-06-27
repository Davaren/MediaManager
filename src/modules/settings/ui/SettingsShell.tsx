import type { ReactNode } from 'react';
import { useViewport } from '../../../hooks/useViewport';
import { isCompactLayout } from '../../../platform';
import ContentShell from '../../../components/ContentShell';
import ContentToolbarLeading from '../../../components/ContentToolbarLeading';
import SettingsTabNav from './settings/SettingsTabNav';
import type { SettingsTab } from './SettingsView';

interface Props {
  leadingSlot?: ReactNode;
  activeSection: SettingsTab;
  onSectionChange: (section: SettingsTab) => void;
  children: ReactNode;
}

export default function SettingsShell({
  leadingSlot,
  activeSection,
  onSectionChange,
  children,
}: Props) {
  const { layout } = useViewport();
  const compact = isCompactLayout(layout);
  const tabNav = (
    <SettingsTabNav activeSection={activeSection} onSectionChange={onSectionChange} />
  );

  return (
    <ContentShell
      title="Settings"
      variant="tabbed"
      leadingSlot={leadingSlot ?? <ContentToolbarLeading />}
      endSlot={compact ? tabNav : undefined}
      tabNav={compact ? undefined : tabNav}
      className="settings-panel"
      bodyClassName="settings-body"
    >
      {children}
    </ContentShell>
  );
}
