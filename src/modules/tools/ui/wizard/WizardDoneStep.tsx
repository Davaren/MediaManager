import type { ReactNode } from 'react';
import WizardShell from './WizardShell';

interface Props {
  stepCount: number;
  activeIndex: number;
  title: string;
  summary: ReactNode;
  showDetailsToggle?: boolean;
  showDetails?: boolean;
  onToggleDetails?: () => void;
  details?: ReactNode;
  onRestart: () => void;
  restartLabel?: string;
}

export default function WizardDoneStep({
  stepCount,
  activeIndex,
  title,
  summary,
  showDetailsToggle = false,
  showDetails = false,
  onToggleDetails,
  details,
  onRestart,
  restartLabel = 'Run again',
}: Props) {
  return (
    <WizardShell stepCount={stepCount} activeIndex={activeIndex}>
      <h2>{title}</h2>
      <p className="subtitle">{summary}</p>
      {showDetailsToggle && onToggleDetails && (
        <div className="wizard-actions" style={{ marginTop: 8 }}>
          <button type="button" className="button-secondary" onClick={onToggleDetails}>
            {showDetails ? 'Hide details' : 'Show details'}
          </button>
        </div>
      )}
      {showDetails && details}
      <div className="wizard-actions">
        <button type="button" className="button-primary" onClick={onRestart}>
          {restartLabel}
        </button>
      </div>
    </WizardShell>
  );
}
