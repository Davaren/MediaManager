import { useState } from 'react';
import type { AssistantGeneratedMedia } from '../shared/types';
import GeneratedMediaLightbox from './GeneratedMediaLightbox';
import GeneratedMediaThumbToolbar from './GeneratedMediaThumbToolbar';

interface Props {
  media: AssistantGeneratedMedia;
  onReusePrompt?: (prompt: string) => void;
}

export default function AssistantGeneratedImage({ media, onReusePrompt }: Props) {
  const [previewOpen, setPreviewOpen] = useState(false);

  return (
    <div className="ai-generated-image-bubble">
      <GeneratedMediaThumbToolbar
        url={media.url}
        prompt={media.prompt}
        kind="image"
        thumbnail={<img src={media.url} alt={media.prompt} />}
        onPreview={() => setPreviewOpen(true)}
      />
      <GeneratedMediaLightbox
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        url={media.url}
        kind="image"
        prompt={media.prompt}
      />
      {media.prompt.trim() && onReusePrompt && (
        <button
          type="button"
          className="assistant-prompt-reuse-link"
          onClick={() => onReusePrompt(media.prompt)}
        >
          Reuse prompt: {media.prompt}
        </button>
      )}
    </div>
  );
}
