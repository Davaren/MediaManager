import type { AssistantMessageBlock } from '../../../../shared/agentBlocks';
import type { AssistantChatResponse, PhotosQueryOptions } from '../../../../shared/types';
import { ToolStepBlock } from './blocks/ToolStepBlock';
import { PhotoStripBlock } from './blocks/PhotoStripBlock';
import { SearchResultBlock } from './blocks/SearchResultBlock';
import { PersonListBlock } from './blocks/PersonListBlock';
import { GeneratedMediaBlock } from './blocks/GeneratedMediaBlock';
import { PendingActionBlock } from './blocks/PendingActionBlock';
import { DisambiguationBlock } from './blocks/DisambiguationBlock';
import { DidYouMeanBlock } from './blocks/DidYouMeanBlock';
import { SimilarResultBlock } from './blocks/SimilarResultBlock';
import { PendingGenerationBlock } from './blocks/PendingGenerationBlock';

import type { PersonWithStats, AssistantGeneratedMedia } from '../../../../shared/types';

interface Props {
  blocks?: AssistantMessageBlock[];
  people?: PersonWithStats[];
  onApplyFilters?: (
    filters: Partial<PhotosQueryOptions>,
    resultCount?: number,
    suggestedSimilar?: AssistantChatResponse['suggestedSimilar'],
  ) => void;
  onExportResults?: (
    response: Pick<AssistantChatResponse, 'suggestedFilters' | 'suggestedSimilar' | 'resultCount'>,
  ) => void;
  onSendMessage?: (text: string) => void;
  onReusePrompt?: (prompt: string) => void;
  onConfirmPending?: () => void;
  onDismissPending?: () => void;
  onGenerationComplete?: (media: AssistantGeneratedMedia, jobId: string) => void;
  confirmBusy?: boolean;
  disabled?: boolean;
}

export default function AssistantMessageBlocks({
  blocks,
  people = [],
  onApplyFilters,
  onExportResults,
  onSendMessage,
  onReusePrompt,
  onConfirmPending,
  onDismissPending,
  onGenerationComplete,
  confirmBusy,
  disabled,
}: Props) {
  if (!blocks?.length) return null;

  return (
    <div className="assistant-blocks">
      {blocks.map((block, i) => {
        switch (block.type) {
          case 'tool_step':
            return <ToolStepBlock key={`step-${i}`} block={block} />;
          case 'photo_strip':
            return <PhotoStripBlock key={`strip-${i}`} block={block} />;
          case 'search_result':
            return (
              <SearchResultBlock
                key={`search-${i}`}
                block={block}
                people={people}
                disabled={disabled}
                onApplyFilters={onApplyFilters}
                onExportResults={onExportResults}
                onFollowUp={onSendMessage}
              />
            );
          case 'similar_result':
            return (
              <SimilarResultBlock
                key={`similar-${i}`}
                block={block}
                disabled={disabled}
                onApplyFilters={onApplyFilters}
              />
            );
          case 'person_list':
            return (
              <PersonListBlock
                key={`people-${i}`}
                block={block}
                disabled={disabled}
                onSelectPerson={onSendMessage}
              />
            );
          case 'generated_media':
            return (
              <GeneratedMediaBlock
                key={`media-${i}`}
                block={block}
                onReusePrompt={onReusePrompt}
              />
            );
          case 'pending_generation':
            return (
              <PendingGenerationBlock
                key={`gen-${block.jobId}`}
                block={block}
                onReusePrompt={onReusePrompt}
                onComplete={(media) => onGenerationComplete?.(media, block.jobId)}
              />
            );
          case 'pending_action':
            return (
              <PendingActionBlock
                key={`pending-${i}`}
                block={block}
                disabled={disabled || confirmBusy}
                onConfirm={onConfirmPending}
                onDismiss={onDismissPending}
              />
            );
          case 'disambiguation':
            return (
              <DisambiguationBlock
                key={`dis-${i}`}
                block={block}
                disabled={disabled}
                onSelectPerson={onSendMessage}
              />
            );
          case 'did_you_mean':
            return (
              <DidYouMeanBlock
                key={`dym-${i}`}
                block={block}
                disabled={disabled}
                onSelect={onSendMessage}
              />
            );
          case 'text':
            return null;
          default:
            return null;
        }
      })}
    </div>
  );
}
