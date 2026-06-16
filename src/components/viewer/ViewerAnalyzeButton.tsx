import { IconSparkles } from './ViewerIcons';

interface Props {
  analyzing?: boolean;
  onClick: () => void;
  variant?: 'default' | 'ghost';
  title?: string;
}

export default function ViewerAnalyzeButton({
  analyzing = false,
  onClick,
  variant = 'default',
  title = 'AI analyze (A)',
}: Props) {
  return (
    <button
      type="button"
      className={`viewer-icon-btn viewer-analyze-btn${analyzing ? ' analyzing' : ''}${variant === 'ghost' ? ' viewer-icon-btn--ghost' : ''}`}
      title={title}
      aria-label={analyzing ? 'Analyzing photo' : 'AI analyze photo'}
      disabled={analyzing}
      onClick={onClick}
    >
      <IconSparkles size={18} />
    </button>
  );
}
