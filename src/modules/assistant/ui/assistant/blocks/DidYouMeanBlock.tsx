import type { AssistantMessageBlock } from '../../../../../shared/agentBlocks';

export function DidYouMeanBlock({
  block,
  disabled,
  onSelect,
}: {
  block: Extract<AssistantMessageBlock, { type: 'did_you_mean' }>;
  disabled?: boolean;
  onSelect?: (text: string) => void;
}) {
  return (
    <div className="assistant-block assistant-chips" role="group" aria-label="Did you mean?">
      <span className="assistant-chips-label">Did you mean?</span>
      <div className="assistant-chips-row">
        {block.personNames.map((name) => (
          <button
            key={name}
            type="button"
            className="assistant-example-chip"
            disabled={disabled}
            onClick={() => onSelect?.(`photos of ${name}`)}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
