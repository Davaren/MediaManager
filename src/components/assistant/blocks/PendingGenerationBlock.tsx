import { useEffect, useState } from 'react';
import { api } from '../../../api';
import { generationPreviewUrl } from '../../../lib/generationPreviewUrl';
import type { AssistantGeneratedMedia } from '../../../shared/types';
import GenerationProgress from '../../GenerationProgress';
import AssistantGeneratedImage from '../../AssistantGeneratedImage';
import AssistantGeneratedVideo from '../../AssistantGeneratedVideo';

interface Props {
  jobId: string;
  kind: 'image' | 'video';
  prompt?: string;
  onReusePrompt?: (prompt: string) => void;
}

export function PendingGenerationBlock({ jobId, kind, prompt, onReusePrompt }: Props) {
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [media, setMedia] = useState<AssistantGeneratedMedia | null>(null);

  useEffect(() => {
    let cancelled = false;
    let interval: ReturnType<typeof setInterval> | null = null;

    const poll = async () => {
      try {
        const status = await api.getGenerationStatus(jobId);
        if (cancelled) return;
        setProgress(status.progress ?? 0);
        if (status.status === 'done' && status.previewUrl) {
          if (interval) clearInterval(interval);
          setMedia({
            type: kind,
            url: generationPreviewUrl(status.previewUrl),
            prompt: status.prompt ?? prompt ?? '',
          });
        } else if (status.status === 'failed') {
          if (interval) clearInterval(interval);
          setError(status.error ?? 'Generation failed');
        }
      } catch (err) {
        if (cancelled) return;
        if (interval) clearInterval(interval);
        setError(err instanceof Error ? err.message : String(err));
      }
    };

    void poll();
    interval = setInterval(() => void poll(), 2_000);

    return () => {
      cancelled = true;
      if (interval) clearInterval(interval);
    };
  }, [jobId, kind, prompt]);

  if (media) {
    return media.type === 'video' ? (
      <AssistantGeneratedVideo media={media} onReusePrompt={onReusePrompt} />
    ) : (
      <AssistantGeneratedImage media={media} onReusePrompt={onReusePrompt} />
    );
  }

  if (error) {
    return (
      <p className="assistant-generation-error" role="alert">
        {error}
      </p>
    );
  }

  return (
    <div className="assistant-block assistant-block--pending-generation">
      <GenerationProgress kind={kind} progress={progress} />
    </div>
  );
}
