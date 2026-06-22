import type { ReactNode } from 'react';
import ContentShell from './ContentShell';
import ContentToolbarLeading from './ContentToolbarLeading';

interface Props {
  leadingSlot?: ReactNode;
  children: ReactNode;
}

export default function SettingsShell({ leadingSlot, children }: Props) {
  return (
    <ContentShell
      title="Settings"
      leadingSlot={leadingSlot ?? <ContentToolbarLeading />}
      className="settings-panel"
      bodyClassName="settings-body"
    >
      {children}
    </ContentShell>
  );
}
