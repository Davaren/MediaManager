interface Props {
  kind: 'image' | 'video';
  progress: number;
  className?: string;
}

export default function GenerationProgress({ kind, progress, className }: Props) {
  const label = kind === 'video' ? 'video' : 'image';
  const pct = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      className={['generation-progress', className].filter(Boolean).join(' ')}
      aria-live="polite"
      aria-busy="true"
    >
      <p className="generation-progress-status">
        Generating {label}…{pct > 0 ? ` ${pct}%` : ''}
      </p>
      <div className="generation-progress-track" aria-hidden>
        <div
          className={[
            'generation-progress-bar',
            progress <= 0 ? 'generation-progress-bar--indeterminate' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={progress > 0 ? { width: `${pct}%` } : undefined}
        />
      </div>
    </div>
  );
}
