import type { AssistantMessageBlock } from '../../../../../shared/agentBlocks';
import type { AssistantChatResponse, PersonWithStats, PhotosQueryOptions } from '../../../../../shared/types';
import { fromPhotosQueryOptions } from '../../../../../shared/librarySearch/fromPhotosQueryOptions';
import {
  kindAwareMediaLabel,
  searchQuerySummaryLabels,
} from '../../../../../shared/librarySearch/searchQuerySummary';

interface Props {
  block: Extract<AssistantMessageBlock, { type: 'search_result' }>;
  people?: PersonWithStats[];
  disabled?: boolean;
  onApplyFilters?: (
    filters: Partial<PhotosQueryOptions>,
    resultCount?: number,
    suggestedSimilar?: AssistantChatResponse['suggestedSimilar'],
  ) => void;
  onExportResults?: (
    response: Pick<AssistantChatResponse, 'suggestedFilters' | 'suggestedSimilar' | 'resultCount'>,
  ) => void;
  onFollowUp?: (text: string) => void;
}

export function SearchResultBlock({
  block,
  people = [],
  disabled,
  onApplyFilters,
  onExportResults,
  onFollowUp,
}: Props) {
  const searchState = fromPhotosQueryOptions(block.filters as PhotosQueryOptions);
  const summaryLabels = searchQuerySummaryLabels(searchState, people);
  const countLabel = kindAwareMediaLabel(searchState.kind, block.count);

  if (block.countOnly) {
    return (
      <div className="assistant-block assistant-block--search-result">
        <span className="assistant-result-count">{countLabel}</span>
      </div>
    );
  }

  return (
    <div className="assistant-block assistant-block--search-result">
      <div className="assistant-result-copy">
        <span className="assistant-result-count">{countLabel} found</span>
        {summaryLabels.length > 0 && (
          <div className="assistant-filter-pills">
            {summaryLabels.map((pill) => (
              <span key={pill} className="assistant-filter-pill">
                {pill}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="assistant-result-actions">
        {onApplyFilters && (
          <button
            type="button"
            className="button-primary assistant-result-btn"
            disabled={disabled || block.count === 0}
            onClick={() => onApplyFilters(block.filters, block.count)}
          >
            View results
          </button>
        )}
        {onExportResults && block.count > 0 && (
          <button
            type="button"
            className="button-secondary assistant-result-btn"
            disabled={disabled}
            onClick={() =>
              onExportResults({
                suggestedFilters: block.filters,
                resultCount: block.count,
              })
            }
          >
            Export results
          </button>
        )}
      </div>
      {block.followUps && block.followUps.length > 0 && onFollowUp && (
        <div className="assistant-chips assistant-chips--inline">
          <span className="assistant-chips-label">Refine</span>
          <div className="assistant-chips-row">
            {block.followUps.map((item) => (
              <button
                key={item}
                type="button"
                className="assistant-example-chip"
                disabled={disabled}
                onClick={() => onFollowUp(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
