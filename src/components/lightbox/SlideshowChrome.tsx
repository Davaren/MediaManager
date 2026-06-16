import { IconClose, IconPause } from '../viewer/ViewerIcons';

interface Props {
  index: number;
  total: number;
  title: string;
  scopeLabel?: string;
  intervalSeconds: number;
  slideKey: string;
  chromeVisible: boolean;
  onReveal: () => void;
  onPause: () => void;
  onExit: () => void;
}

export default function SlideshowChrome({
  index,
  total,
  title,
  scopeLabel,
  intervalSeconds,
  slideKey,
  chromeVisible,
  onReveal,
  onPause,
  onExit,
}: Props) {
  return (
    <div
      className={`slideshow-chrome${chromeVisible ? '' : ' slideshow-chrome--hidden'}`}
      onMouseMove={onReveal}
      onTouchStart={onReveal}
    >
      <div className="slideshow-chrome-top">
        <div className="slideshow-chrome-meta">
          {scopeLabel && <span className="slideshow-chrome-scope">{scopeLabel}</span>}
          <span className="slideshow-chrome-title" title={title}>
            {title}
          </span>
        </div>
        <div className="slideshow-chrome-actions">
          <span className="slideshow-counter">
            {index + 1}
            <span className="slideshow-counter-sep">/</span>
            {total}
          </span>
          <button
            type="button"
            className="viewer-icon-btn viewer-icon-btn--ghost"
            onClick={onPause}
            aria-label="Pause slideshow"
            title="Pause (Space)"
          >
            <IconPause size={18} />
          </button>
          <button
            type="button"
            className="viewer-icon-btn viewer-icon-btn--ghost"
            onClick={onExit}
            aria-label="Exit slideshow"
            title="Exit (Esc)"
          >
            <IconClose size={18} />
          </button>
        </div>
      </div>

      <div className="slideshow-progress" aria-hidden>
        <div
          key={slideKey}
          className="slideshow-progress-fill"
          style={{ animationDuration: `${intervalSeconds}s` }}
        />
      </div>
    </div>
  );
}
