import { formatProgressCount } from '../../../../shared/progressLabel';
import ProgressTrack from '../../../../components/ui/ProgressTrack';
import WizardShell from './WizardShell';
import type { ProgressLike } from '../../../../components/ui/ProgressTrack';

interface Props {
  stepCount: number;
  activeIndex: number;
  title: string;
  progress: ProgressLike | null;
  startingLabel: string;
  indeterminate?: boolean;
  onCancel: () => void;
}

export default function WizardProgressStep({
  stepCount,
  activeIndex,
  title,
  progress,
  startingLabel,
  indeterminate,
  onCancel,
}: Props) {
  const progressLabel = formatProgressCount(progress?.done ?? 0, progress?.total, startingLabel);

  return (
    <WizardShell stepCount={stepCount} activeIndex={activeIndex}>
      <h2>{title}</h2>
      <ProgressTrack progress={progress} indeterminate={indeterminate} />
      <p className="progress-label">{progressLabel}</p>
      <p className="subtitle" style={{ marginTop: 12 }}>
        You can switch to Library or another view — progress appears in the sidebar at the bottom
        left.
      </p>
      <div className="wizard-actions">
        <button type="button" className="button-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </WizardShell>
  );
}
