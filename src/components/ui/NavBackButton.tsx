interface Props {
  onClick: () => void;
  label?: string;
}

export default function NavBackButton({ onClick, label = 'Back' }: Props) {
  return (
    <button
      type="button"
      className="nav-back-button"
      aria-label={label}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M15 18l-6-6 6-6" />
      </svg>
    </button>
  );
}
