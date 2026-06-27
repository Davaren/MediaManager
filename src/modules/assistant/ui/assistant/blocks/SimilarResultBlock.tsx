import { thumbUrl } from '../../../../../mediaUrls';
import type { AssistantMessageBlock } from '../../../../../shared/agentBlocks';
import type { AssistantChatResponse, PhotosQueryOptions } from '../../../../../shared/types';

export function SimilarResultBlock({
  block,
  disabled,
  onApplyFilters,
}: {
  block: Extract<AssistantMessageBlock, { type: 'similar_result' }>;
  disabled?: boolean;
  onApplyFilters?: (
    filters: Partial<PhotosQueryOptions>,
    resultCount?: number,
    suggestedSimilar?: AssistantChatResponse['suggestedSimilar'],
  ) => void;
}) {
  const suggestedSimilar = {
    anchorId: block.anchor.id,
    anchorName: block.anchor.name,
    matchIds: block.matches.map((m) => ({ id: m.photo.id, distance: m.distance })),
  };

  return (
    <div className="assistant-block assistant-block--similar-result">
      <div className="assistant-similar-anchor">
        <img src={thumbUrl(block.anchor.id)} alt={block.anchor.name} loading="lazy" />
        <span>Similar to {block.anchor.name}</span>
      </div>
      <div className="assistant-block assistant-block--photo-strip">
        {block.matches.map(({ photo }) => (
          <div key={photo.id} className="assistant-photo-thumb">
            <img src={thumbUrl(photo.id)} alt={photo.name} loading="lazy" />
          </div>
        ))}
      </div>
      {onApplyFilters && (
        <button
          type="button"
          className="button-primary assistant-result-btn"
          disabled={disabled}
          onClick={() =>
            onApplyFilters({}, block.matches.length + 1, suggestedSimilar)
          }
        >
          View photos
        </button>
      )}
    </div>
  );
}
