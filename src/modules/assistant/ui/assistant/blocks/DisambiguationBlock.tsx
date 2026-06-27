import type { AssistantMessageBlock } from '../../../../../shared/agentBlocks';

export function DisambiguationBlock({
  block,
  disabled,
  onSelectPerson,
}: {
  block: Extract<AssistantMessageBlock, { type: 'disambiguation' }>;
  disabled?: boolean;
  onSelectPerson?: (text: string) => void;
}) {
  return (
    <div className="assistant-block assistant-chips" role="group" aria-label="Choose a person">
      <span className="assistant-chips-label">Choose a person</span>
      <div className="assistant-chips-row">
        {block.data.options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className="assistant-example-chip"
            disabled={disabled}
            onClick={() =>
              onSelectPerson?.(`photos of ${opt.name}\u200b#person:${opt.id}`)
            }
          >
            {opt.name} ({opt.photoCount})
          </button>
        ))}
      </div>
    </div>
  );
}
