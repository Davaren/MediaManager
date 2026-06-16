import type { ReactNode } from 'react';
import ContentShell from './ContentShell';

interface Props {
  leadingSlot?: ReactNode;
  children: ReactNode;
}

export default function SettingsShell({ leadingSlot, children }: Props) {
  return (
    <ContentShell
      title="Settings"
      leadingSlot={leadingSlot}
      className="settings-panel"
      bodyClassName="settings-body"
    >
      {children}
    </ContentShell>
  );
}
