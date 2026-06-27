import type { ReactNode } from 'react';
import WizardSteps from '../../../../components/ui/WizardSteps';

interface Props {
  stepCount: number;
  activeIndex: number;
  children: ReactNode;
}

export default function WizardShell({ stepCount, activeIndex, children }: Props) {
  return (
    <div className="wizard">
      <WizardSteps stepCount={stepCount} activeIndex={activeIndex} />
      <div className="wizard-card">{children}</div>
    </div>
  );
}
