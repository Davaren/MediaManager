import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { bypassStartupAiStatus } from '../shared/startupBypass';
import { toastError } from '../lib/globalFeedback';
import type {
  AiCapabilityStatus,
  AiSettings,
  GenerationKind,
  GenerationStatusResult,
} from '../shared/types';
import { COMFYUI_WORKFLOW_PRESETS } from '../shared/aiProviders';
import { getModalityProvider } from './ai/aiSettingsHelpers';
import AssistantGeneratedImage from './AssistantGeneratedImage';
import AssistantGeneratedVideo from './AssistantGeneratedVideo';
import RecentPromptsCollapsible from './assistant/RecentPromptsCollapsible';
import { PhotoStripBlock } from './assistant/blocks/PhotoStripBlock';
import { generationPreviewUrl } from '../lib/generationPreviewUrl';
import {
  MAX_SELECTED_REFERENCE_PHOTOS,
  MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR,
} from '../shared/generationReference';
import type { AssistantGeneratedMedia } from '../shared/types';

const SIZE_PRESETS = [
  { label: '512 × 512', width: 512, height: 512 },
  { label: '1024 × 1024', width: 1024, height: 1024 },
  { label: '832 × 480 (16:9)', width: 832, height: 480 },
] as const;

interface Props {
  settings?: AiSettings;
  selectedPhotoIds?: string[];
  personId?: string;
}

export default function GeneratePanel({ settings, selectedPhotoIds, personId }: Props) {
  const [kind, setKind] = useState<GenerationKind>('image');
  const [promptHistory, setPromptHistory] = useState<string[]>([]);
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [width, setWidth] = useState(1024);
  const [height, setHeight] = useState(1024);
  const [seed, setSeed] = useState<number | ''>('');
  const [workflowPreset, setWorkflowPreset] = useState('');
  const [referencePhotoId, setReferencePhotoId] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<AssistantGeneratedMedia | null>(null);
  const [capabilityStatus, setCapabilityStatus] = useState<AiCapabilityStatus | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (bypassStartupAiStatus()) return;
    void api.getAiCapabilityStatus({ probeFunctionCalling: false }).then(setCapabilityStatus).catch(() => {});
  }, []);

  const modalityKey = kind === 'video' ? 'videoGeneration' : 'imageGeneration';
  const provider = settings ? getModalityProvider(settings, modalityKey) : undefined;
  const cap = capabilityStatus?.[modalityKey];
  const enabled = cap?.enabled ?? false;
  const available = cap?.available ?? false;

  const presetOptions = useMemo(
    () => COMFYUI_WORKFLOW_PRESETS.filter((p) => p.modality === kind),
    [kind],
  );

  const multiRefPhotoIds = useMemo(() => {
    if (!selectedPhotoIds?.length || kind !== 'image') return undefined;
    const max = personId ? MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR : MAX_SELECTED_REFERENCE_PHOTOS;
    return selectedPhotoIds.slice(0, max);
  }, [selectedPhotoIds, kind, personId]);

  const selectionOverLimit = useMemo(() => {
    if (!selectedPhotoIds?.length || kind !== 'image') return false;
    const max = personId ? MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR : MAX_SELECTED_REFERENCE_PHOTOS;
    return selectedPhotoIds.length > max;
  }, [selectedPhotoIds, kind, personId]);

  const referencePhotoIds = useMemo(() => {
    if (multiRefPhotoIds?.length) return multiRefPhotoIds;
    const single = referencePhotoId.trim();
    return single ? [single] : undefined;
  }, [multiRefPhotoIds, referencePhotoId]);

  useEffect(() => {
    const conn = provider?.comfyui;
    if (conn?.negativePrompt && !negativePrompt) {
      setNegativePrompt(conn.negativePrompt);
    }
    if (provider?.model && !workflowPreset) {
      setWorkflowPreset(provider.model);
    }
  }, [provider, negativePrompt, workflowPreset]);

  useEffect(() => {
    if (selectedPhotoIds?.length === 1) {
      setReferencePhotoId(selectedPhotoIds[0]!);
    }
  }, [selectedPhotoIds]);

  useEffect(
    () => () => {
      if (pollRef.current) clearInterval(pollRef.current);
    },
    [],
  );

  const rememberPrompt = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setPromptHistory((prev) => [trimmed, ...prev.filter((entry) => entry !== trimmed)].slice(0, 8));
  }, []);

  const applyPrompt = useCallback((text: string) => {
    setPrompt(text);
  }, []);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const pollJob = useCallback(
    (jobId: string) => {
      stopPolling();
      pollRef.current = setInterval(() => {
        void (async () => {
          try {
            const status: GenerationStatusResult = await api.getGenerationStatus(jobId);
            setProgress(status.progress ?? 0);
            if (status.status === 'done' && status.previewUrl) {
              stopPolling();
              setRunning(false);
              const subject = status.subject ?? prompt;
              setResult({
                type: kind,
                url: generationPreviewUrl(status.previewUrl),
                prompt: subject,
                referencePersonId: status.subjectPersonId,
                referencePersonName: status.subjectPersonName,
                referencePhotoId: referencePhotoId || undefined,
              });
            } else if (status.status === 'failed') {
              stopPolling();
              setRunning(false);
              toastError(status.error ?? 'Generation failed');
            }
          } catch (err) {
            stopPolling();
            setRunning(false);
            toastError(err instanceof Error ? err.message : String(err));
          }
        })();
      }, 2_000);
    },
    [kind, prompt, referencePhotoId, stopPolling],
  );

  const generate = async () => {
    const trimmed = prompt.trim();
    if (!trimmed) {
      toastError('Enter a prompt');
      return;
    }
    setRunning(true);
    setProgress(0);
    setResult(null);
    rememberPrompt(trimmed);
    try {
      const useMultiRef = multiRefPhotoIds && multiRefPhotoIds.length > 0;
      const { jobId } = await api.startGeneration({
        kind,
        prompt: trimmed,
        subject: trimmed,
        negativePrompt: negativePrompt.trim() || undefined,
        width,
        height,
        seed: seed === '' ? undefined : Number(seed),
        referencePhotoId: useMultiRef ? undefined : referencePhotoId.trim() || undefined,
        referencePhotoIds: useMultiRef ? multiRefPhotoIds : undefined,
        personId: personId || undefined,
        workflowPreset: workflowPreset || undefined,
      });
      pollJob(jobId);
    } catch (err) {
      setRunning(false);
      toastError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!enabled) {
    return (
      <div className="generate-panel">
        <p className="settings-section-desc">
          Enable {kind === 'video' ? 'video' : 'image'} generation in Settings → AI → Library Assistant.
        </p>
      </div>
    );
  }

  if (!available) {
    return (
      <div className="generate-panel">
        <p className="settings-section-desc">
          {cap?.error ?? 'Generation provider is not configured or not reachable.'}
        </p>
        <p className="metadata-hint">
          For ComfyUI, start your local server (default http://127.0.0.1:8188) and configure Settings → AI.
        </p>
      </div>
    );
  }

  return (
    <div className="generate-panel">
      <div className="generate-panel-form wizard-card">
        <div className="generate-panel-mode">
          <button
            type="button"
            className={kind === 'image' ? 'button-primary' : 'button-secondary'}
            disabled={running}
            onClick={() => setKind('image')}
          >
            Image
          </button>
          <button
            type="button"
            className={kind === 'video' ? 'button-primary' : 'button-secondary'}
            disabled={running}
            onClick={() => setKind('video')}
          >
            Video
          </button>
        </div>

        <label className="metadata-field">
          <span>Prompt</span>
          <RecentPromptsCollapsible
            prompts={promptHistory}
            disabled={running}
            onSelect={applyPrompt}
          />
          <textarea
            rows={3}
            value={prompt}
            disabled={running}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe what to generate…"
          />
        </label>

        <label className="metadata-field">
          <span>Negative prompt</span>
          <textarea
            rows={2}
            value={negativePrompt}
            disabled={running}
            onChange={(e) => setNegativePrompt(e.target.value)}
          />
        </label>

        <label className="metadata-field">
          <span>Size</span>
          <select
            disabled={running}
            value={`${width}x${height}`}
            onChange={(e) => {
              const preset = SIZE_PRESETS.find((p) => `${p.width}x${p.height}` === e.target.value);
              if (preset) {
                setWidth(preset.width);
                setHeight(preset.height);
              }
            }}
          >
            {SIZE_PRESETS.map((p) => (
              <option key={p.label} value={`${p.width}x${p.height}`}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        <label className="metadata-field">
          <span>Seed</span>
          <div className="generate-panel-seed">
            <input
              type="number"
              value={seed}
              disabled={running}
              placeholder="Random"
              onChange={(e) => setSeed(e.target.value === '' ? '' : Number(e.target.value))}
            />
            <button
              type="button"
              className="button-secondary"
              disabled={running}
              onClick={() => setSeed(Math.floor(Math.random() * 2 ** 32))}
            >
              Random
            </button>
          </div>
        </label>

        {provider?.kind === 'comfyui' && (
          <label className="metadata-field">
            <span>Workflow preset</span>
            <select
              value={workflowPreset}
              disabled={running}
              onChange={(e) => setWorkflowPreset(e.target.value)}
            >
              {presetOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="metadata-field">
          <span>Reference photo id (optional)</span>
          <input
            type="text"
            value={referencePhotoId}
            disabled={running || Boolean(multiRefPhotoIds?.length)}
            placeholder={selectedPhotoIds?.[0] ?? 'Photo id for img2img / i2v'}
            onChange={(e) => setReferencePhotoId(e.target.value)}
          />
          {multiRefPhotoIds && multiRefPhotoIds.length > 0 && (
            <span className="metadata-hint">
              Using {multiRefPhotoIds.length} selected photo
              {multiRefPhotoIds.length === 1 ? '' : 's'} for multi-reference generation
              {personId ? ' (person avatar + portrait crops)' : ''}.
            </span>
          )}
          {selectionOverLimit && (
            <span className="metadata-hint">
              Too many photos selected — use at most{' '}
              {personId ? MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR : MAX_SELECTED_REFERENCE_PHOTOS}{' '}
              for generation.
            </span>
          )}
          {!multiRefPhotoIds?.length && selectedPhotoIds && selectedPhotoIds.length > 1 && (
            <span className="metadata-hint">
              Select photos in the library (up to{' '}
              {personId ? MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR : MAX_SELECTED_REFERENCE_PHOTOS}) to
              use multi-reference generation, or enter a single id above.
            </span>
          )}
        </label>

        <div className="wizard-actions">
          <button
            type="button"
            className="button-primary"
            disabled={running || selectionOverLimit}
            onClick={() => void generate()}
          >
            {running ? `Generating… ${progress > 0 ? `${progress}%` : ''}` : 'Generate'}
          </button>
        </div>
      </div>

      {(running || result) &&
        kind === 'image' &&
        (referencePhotoIds?.length || personId) && (
        <PhotoStripBlock
          block={{
            type: 'photo_strip',
            referenceAvatars: personId ? [{ id: personId, name: personId }] : undefined,
            photos: (referencePhotoIds ?? []).map((id) => ({
              id,
              name: id,
              ext: '',
              kind: 'photo' as const,
              size: 0,
              mtimeMs: 0,
              locationId: '',
            })),
            total: (referencePhotoIds?.length ?? 0) + (personId ? 1 : 0),
          }}
        />
      )}

      {result && (
        <div className="generate-panel-result">
          {result.type === 'image' ? (
            <AssistantGeneratedImage media={result} />
          ) : (
            <AssistantGeneratedVideo media={result} />
          )}
        </div>
      )}
    </div>
  );
}
