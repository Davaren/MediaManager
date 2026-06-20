import {
  hasProgressCounts,
  progressPercent,
  type ProgressCounts,
} from '../../shared/progressLabel';

export interface ProgressLike {
  done?: number;
  total?: number;
  workDone?: number;
  workTotal?: number;
}

interface Props {
  progress?: ProgressLike | null;
  indeterminate?: boolean;
  completed?: boolean;
  className?: string;
  ariaLabel?: string;
}

export default function ProgressTrack({
  progress,
  indeterminate: indeterminateProp,
  completed = false,
  className,
  ariaLabel,
}: Props) {
  const pct = progressPercent(progress, completed);
  const indeterminate =
    indeterminateProp ?? (!completed && !hasProgressCounts(progress));
  const trackClass = [
    'progress-track',
    className,
    indeterminate ? 'progress-track--indeterminate' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={trackClass}
      role="progressbar"
      aria-valuenow={indeterminate ? undefined : pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={ariaLabel}
    >
      <div className="progress-fill" style={indeterminate ? undefined : { width: `${pct}%` }} />
    </div>
  );
}

export type { ProgressCounts };
