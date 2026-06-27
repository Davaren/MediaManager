import type { AssistantMessageBlock } from '../../../../../shared/agentBlocks';
import AssistantGeneratedImage from '../../AssistantGeneratedImage';
import AssistantGeneratedVideo from '../../AssistantGeneratedVideo';

export function GeneratedMediaBlock({
  block,
  onReusePrompt,
}: {
  block: Extract<AssistantMessageBlock, { type: 'generated_media' }>;
  onReusePrompt?: (prompt: string) => void;
}) {
  return (
    <div className="assistant-block assistant-block--generated-media">
      {block.referencePerson && (
        <p className="assistant-media-provenance">
          Based on {block.referencePerson.name}
        </p>
      )}
      {block.media.type === 'image' && (
        <AssistantGeneratedImage media={block.media} onReusePrompt={onReusePrompt} />
      )}
      {block.media.type === 'video' && (
        <AssistantGeneratedVideo media={block.media} onReusePrompt={onReusePrompt} />
      )}
    </div>
  );
}
