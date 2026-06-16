import { IconChevronLeft, IconChevronRight } from './ViewerIcons';

interface Props {
  direction: 'prev' | 'next';
  onClick: () => void;
  label: string;
  variant?: 'default' | 'slideshow';
}

export default function ViewerNavButton({ direction, onClick, label, variant = 'default' }: Props) {
  return (
    <button
      type="button"
      className={`viewer-nav-btn viewer-nav-btn--${direction}${variant === 'slideshow' ? ' viewer-nav-btn--slideshow' : ''}`}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={onClick}
      aria-label={label}
    >
      {direction === 'prev' ? <IconChevronLeft size={22} /> : <IconChevronRight size={22} />}
    </button>
  );
}
