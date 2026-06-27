import { useState } from 'react';
import { generationPreviewUrl } from '../../../lib/generationPreviewUrl';
import type { AssistantGeneratedMedia } from '../../../shared/types';
import GeneratedMediaLightbox from './GeneratedMediaLightbox';
import GeneratedMediaThumbToolbar from './GeneratedMediaThumbToolbar';

interface Props {
  media: AssistantGeneratedMedia;
  onReusePrompt?: (prompt: string) => void;
}

export default function AssistantGeneratedImage({ media, onReusePrompt }: Props) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewSrc = generationPreviewUrl(media.url);

  return (
    <div className="ai-generated-image-bubble">
      <GeneratedMediaThumbToolbar
        url={media.url}
        prompt={media.prompt}
        subjectPersonName={media.referencePersonName}
        kind="image"
        thumbnail={<img src={previewSrc} alt={media.prompt} />}
        onPreview={() => setPreviewOpen(true)}
      />
      <GeneratedMediaLightbox
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        url={previewSrc}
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
