import type { ReactNode } from 'react';
import ContentShell from '../../../components/ContentShell';

interface Props {
  title: string;
  leadingSlot?: ReactNode;
  steps?: ReactNode;
  children: ReactNode;
}

export default function ToolShell({ title, leadingSlot, steps, children }: Props) {
  return (
    <ContentShell
      title={title}
      variant="wizard"
      leadingSlot={leadingSlot}
      className="tool-panel"
      bodyClassName="tool-body"
      tabNav={steps}
    >
      {children}
    </ContentShell>
  );
}
