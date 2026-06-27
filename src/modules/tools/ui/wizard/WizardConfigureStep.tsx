import type { ReactNode } from 'react';
import WizardShell from './WizardShell';

interface Props {
  stepCount: number;
  activeIndex: number;
  title: string;
  subtitle: ReactNode;
  taskError?: string | null;
  children: ReactNode;
  actions: ReactNode;
}

export default function WizardConfigureStep({
  stepCount,
  activeIndex,
  title,
  subtitle,
  taskError,
  children,
  actions,
}: Props) {
  return (
    <WizardShell stepCount={stepCount} activeIndex={activeIndex}>
      <h2>{title}</h2>
      <p className="subtitle">{subtitle}</p>
      {taskError && (
        <p className="subtitle" style={{ color: 'var(--color-danger, #c44)' }}>
          {taskError}
        </p>
      )}
      {children}
      <div className="wizard-actions">{actions}</div>
    </WizardShell>
  );
}
