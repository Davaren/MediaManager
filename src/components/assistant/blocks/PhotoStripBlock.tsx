import { thumbUrl } from '../../../mediaUrls';
import type { AssistantMessageBlock } from '../../../shared/agentBlocks';

export function PhotoStripBlock({
  block,
}: {
  block: Extract<AssistantMessageBlock, { type: 'photo_strip' }>;
}) {
  if (block.photos.length === 0) return null;
  return (
    <div className="assistant-block assistant-block--photo-strip" role="list">
      {block.photos.map((photo) => (
        <div key={photo.id} className="assistant-photo-thumb" role="listitem">
          <img src={thumbUrl(photo.id)} alt={photo.name} loading="lazy" />
        </div>
      ))}
      {block.total > block.photos.length && (
        <span className="assistant-photo-strip-more">+{block.total - block.photos.length} more</span>
      )}
    </div>
  );
}
