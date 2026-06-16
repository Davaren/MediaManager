import { IconRotateCcw, IconRotateCw, IconStraighten } from './ViewerIcons';

interface Props {
  disabled?: boolean;
  onRotate: (direction: 'cw' | 'ccw') => void;
  onStraighten?: () => void;
}

export default function ViewerRotateButtons({ disabled, onRotate, onStraighten }: Props) {
  return (
    <div className="viewer-rotate-group" role="group" aria-label="Rotate photo">
      {onStraighten && (
        <button
          type="button"
          className="viewer-icon-btn"
          title="Auto straighten"
          aria-label="Auto straighten"
          disabled={disabled}
          onClick={onStraighten}
        >
          <IconStraighten size={18} />
        </button>
      )}
      <button
        type="button"
        className="viewer-icon-btn"
        title="Rotate counter-clockwise"
        aria-label="Rotate counter-clockwise"
        disabled={disabled}
        onClick={() => onRotate('ccw')}
      >
        <IconRotateCcw size={18} />
      </button>
      <button
        type="button"
        className="viewer-icon-btn"
        title="Rotate clockwise"
        aria-label="Rotate clockwise"
        disabled={disabled}
        onClick={() => onRotate('cw')}
      >
        <IconRotateCw size={18} />
      </button>
    </div>
  );
}
