import { useState } from 'react';
import { api } from '../api';
import { generationPreviewUrl } from '../lib/generationPreviewUrl';
import { toastError, toastSuccess } from '../lib/globalFeedback';
import type { AssistantGeneratedMedia } from '../shared/types';

interface Props {
  media: AssistantGeneratedMedia;
  onReusePrompt?: (prompt: string) => void;
}

function formatSavedPath(filePath: string): string {
  const parts = filePath.replace(/\\/g, '/').split('/');
  return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : filePath;
}

export default function AssistantGeneratedImage({ media, onReusePrompt }: Props) {
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const result = await api.saveAssistantGeneratedImage({
        url: media.url,
        prompt: media.prompt,
      });
      if (result.canceled) return;
      if (!result.ok) {
        toastError(result.error ?? 'Could not save image');
        return;
      }
      if (result.path) {
        toastSuccess(`Saved to ${formatSavedPath(result.path)}`);
      } else {
        toastSuccess(`Saved ${result.filename ?? 'image'}`);
      }
    } catch (err) {
      toastError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ai-generated-image-bubble">
      <img src={generationPreviewUrl(media.url)} alt={media.prompt} />
      {media.prompt.trim() && onReusePrompt && (
        <button
          type="button"
          className="assistant-prompt-reuse-link"
          onClick={() => onReusePrompt(media.prompt)}
        >
          Reuse prompt: {media.prompt}
        </button>
      )}
      <div className="ai-generated-image-actions">
        <button
          type="button"
          className="button-secondary ai-generated-image-save"
          disabled={saving}
          onClick={() => void save()}
        >
          {saving ? 'Saving…' : 'Save image'}
        </button>
      </div>
    </div>
  );
}
