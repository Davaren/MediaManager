import { personAvatarUrl, thumbUrl } from '../../../../../mediaUrls';
import type { AssistantMessageBlock } from '../../../../../shared/agentBlocks';

export function PhotoStripBlock({
  block,
}: {
  block: Extract<AssistantMessageBlock, { type: 'photo_strip' }>;
}) {
  const avatars = block.referenceAvatars ?? [];
  if (avatars.length === 0 && block.photos.length === 0) return null;
  const shownCount = avatars.length + block.photos.length;
  return (
    <div className="assistant-block assistant-block--photo-strip" role="list">
      {avatars.map((person) => (
        <div key={`avatar-${person.id}`} className="assistant-photo-thumb" role="listitem">
          <img src={personAvatarUrl(person.id)} alt={person.name} loading="lazy" />
        </div>
      ))}
      {block.photos.map((photo) => (
        <div key={photo.id} className="assistant-photo-thumb" role="listitem">
          <img src={thumbUrl(photo.id)} alt={photo.name} loading="lazy" />
        </div>
      ))}
      {block.total > shownCount && (
        <span className="assistant-photo-strip-more">+{block.total - shownCount} more</span>
      )}
    </div>
  );
}
