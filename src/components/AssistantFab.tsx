import { openAssistantOverlay } from '../navigation/assistantOverlayRef';

interface Props {
  hidden?: boolean;
}

function AssistantFabIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path
        d="M12 3l1.4 4.3H18l-3.6 2.6 1.4 4.3L12 11.6 8.2 14.2l1.4-4.3L6 7.3h4.6L12 3z"
        fill="currentColor"
        opacity="0.9"
      />
      <path
        d="M19 14.5a2.5 2.5 0 0 1 0 5H17v1.5a1 1 0 0 1-2 0V19.5h-1a2.5 2.5 0 0 1 0-5h1v-1.5a1 1 0 0 1 2 0v1.5h2z"
        fill="currentColor"
        opacity="0.75"
      />
    </svg>
  );
}

export default function AssistantFab({ hidden }: Props) {
  if (hidden) return null;

  return (
    <button
      type="button"
      className="assistant-fab"
      aria-label="Open Library Assistant (Ctrl+/)"
      onClick={() => openAssistantOverlay()}
    >
      <AssistantFabIcon />
    </button>
  );
}
