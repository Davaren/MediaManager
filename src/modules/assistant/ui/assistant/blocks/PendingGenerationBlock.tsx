import { useEffect, useRef, useState } from 'react';
import { api } from '../../../../../api';
import type { AssistantMessageBlock } from '../../../../../shared/agentBlocks';
import type { AssistantGeneratedMedia } from '../../../../../shared/types';
import { generationPreviewUrl } from '../../../../../lib/generationPreviewUrl';
import AssistantGeneratedImage from '../../AssistantGeneratedImage';
import AssistantGeneratedVideo from '../../AssistantGeneratedVideo';

const POLL_MS = 2_000;

export function PendingGenerationBlock({
  block,
  onReusePrompt,
  onComplete,
}: {
  block: Extract<AssistantMessageBlock, { type: 'pending_generation' }>;
  onReusePrompt?: (prompt: string) => void;
  onComplete?: (media: AssistantGeneratedMedia) => void;
}) {
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [referenceNotice, setReferenceNotice] = useState<string | null>(null);
  const [media, setMedia] = useState<AssistantGeneratedMedia | null>(null);
  const completedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;

    const poll = async () => {
      try {
        const status = await api.getGenerationStatus(block.jobId);
        if (cancelled) return;
        setProgress(status.progress ?? 0);
        if (status.referenceNotice) setReferenceNotice(status.referenceNotice);
        if (status.status === 'done' && status.previewUrl) {
          if (timer) clearInterval(timer);
          const subject = status.subject ?? block.prompt ?? status.prompt ?? '';
          const subjectPersonName = status.subjectPersonName ?? block.subjectPersonName;
          const result: AssistantGeneratedMedia = {
            type: block.kind,
            url: generationPreviewUrl(status.previewUrl),
            prompt: subject,
            referencePersonId: status.subjectPersonId,
            referencePersonName: subjectPersonName,
          };
          setMedia(result);
          if (!completedRef.current) {
            completedRef.current = true;
            onComplete?.(result);
          }
        } else if (status.status === 'failed') {
          if (timer) clearInterval(timer);
          setError(status.error ?? 'Generation failed');
        }
      } catch (err) {
        if (cancelled) return;
        if (timer) clearInterval(timer);
        setError(err instanceof Error ? err.message : String(err));
      }
    };

    void poll();
    timer = setInterval(() => void poll(), POLL_MS);

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [block.jobId, block.kind, block.prompt, block.subjectPersonName, onComplete]);

  if (media) {
    return (
      <div className="assistant-block assistant-block--generated-media">
        {media.type === 'image' ? (
          <AssistantGeneratedImage media={media} onReusePrompt={onReusePrompt} />
        ) : (
          <AssistantGeneratedVideo media={media} onReusePrompt={onReusePrompt} />
        )}
      </div>
    );
  }

  if (error) {
    return <p className="assistant-error">{error}</p>;
  }

  return (
    <div className="assistant-block assistant-block--pending-generation" role="status">
      <p className="assistant-pending-generation-label">
        Generating {block.kind === 'video' ? 'video' : 'image'}
        {block.prompt ? `… (${block.prompt})` : '…'}
      </p>
      <div className="assistant-pending-generation-progress" aria-hidden>
        <div
          className="assistant-pending-generation-progress-fill"
          style={{ width: `${Math.max(progress, 8)}%` }}
        />
      </div>
      <span className="metadata-hint">{progress > 0 ? `${progress}%` : 'Starting…'}</span>
      {referenceNotice && <span className="metadata-hint">{referenceNotice}</span>}
    </div>
  );
}
