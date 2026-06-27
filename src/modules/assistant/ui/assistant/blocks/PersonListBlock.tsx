import { personAvatarUrl } from '../../../../../mediaUrls';
import type { AssistantMessageBlock } from '../../../../../shared/agentBlocks';

export function PersonListBlock({
  block,
  disabled,
  onSelectPerson,
}: {
  block: Extract<AssistantMessageBlock, { type: 'person_list' }>;
  disabled?: boolean;
  onSelectPerson?: (text: string) => void;
}) {
  return (
    <div className="assistant-block assistant-block--person-list">
      {block.people.map((person) => (
        <div key={person.id} className="assistant-person-row">
          <img
            className="assistant-person-avatar"
            src={personAvatarUrl(person.id)}
            alt=""
            loading="lazy"
          />
          <span className="assistant-person-name">
            {person.name} ({person.photoCount})
          </span>
          {onSelectPerson && (
            <button
              type="button"
              className="assistant-example-chip"
              disabled={disabled}
              onClick={() => onSelectPerson(`photos of ${person.name}`)}
            >
              View photos
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
