import { useState } from 'react';
import '../../../../styles/components/assistant.css';

interface Props {
  prompts: string[];
  disabled?: boolean;
  onSelect: (prompt: string) => void;
  className?: string;
}

export default function RecentPromptsCollapsible({
  prompts,
  disabled = false,
  onSelect,
  className,
}: Props) {
  const [expanded, setExpanded] = useState(false);

  if (prompts.length === 0) return null;

  return (
    <div
      className={['assistant-recent-prompts', className].filter(Boolean).join(' ')}
      role="group"
      aria-label="Recent prompts"
    >
      <button
        type="button"
        className="assistant-recent-prompts-toggle"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
      >
        <span className="assistant-recent-prompts-chevron" aria-hidden>
          {expanded ? '▾' : '▸'}
        </span>
        <span className="assistant-recent-prompts-label">Recent prompts</span>
      </button>
      {expanded && (
        <div className="assistant-chips-row">
          {prompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="assistant-example-chip assistant-prompt-reuse-chip"
              disabled={disabled}
              title="Reuse this prompt"
              onClick={() => onSelect(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
