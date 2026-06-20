import { randomUUID } from 'crypto';
import type {
  GenerationJobStatus,
  GenerationKind,
  StartGenerationRequest,
} from '../../../src/shared/types';
import type { AiSettings } from '../../../src/shared/types';
import { isAiCapabilityEnabled } from '../../../src/shared/aiCapabilities';
import { resolveGenerationTimeoutMs } from '../../../src/shared/aiProviders';
import { resolveModalityConnection } from './aiModalitySettings';
import { normalizeAiSettings } from './aiSettingsMigration';
import {
  generateImageWithProvider,
  generateVideoWithProvider,
} from './providers/registry';
import { runComfyuiGeneration, fetchComfyuiView } from './providers/comfyui/client';

export interface GenerationJob {
  id: string;
  status: GenerationJobStatus;
  kind: GenerationKind;
  prompt: string;
  progress: number;
  previewUrl?: string;
  comfyViewUrl?: string;
  mimeType?: string;
  error?: string;
  createdAt: number;
  timeoutMs: number;
}

const jobs = new Map<string, GenerationJob>();

const JOB_TTL_MS = 60 * 60 * 1000;

function pruneOldJobs(): void {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, job] of jobs) {
    if (job.createdAt < cutoff) jobs.delete(id);
  }
}

function previewPath(jobId: string): string {
  return `/api/ai/generate/${jobId}/preview`;
}

async function loadReferenceBuffer(
  request: StartGenerationRequest,
  getPhotoFilePath?: (id: string) => string | null,
): Promise<Buffer | undefined> {
  if (request.referenceImageBase64) {
    return Buffer.from(request.referenceImageBase64, 'base64');
  }
  const photoId = request.referencePhotoId;
  if (!photoId || !getPhotoFilePath) return undefined;
  const filePath = getPhotoFilePath(photoId);
  if (!filePath) return undefined;
  const { imagePathToBase64Jpeg } = await import('./imageDecode');
  const b64 = await imagePathToBase64Jpeg(filePath, photoId);
  return b64 ? Buffer.from(b64, 'base64') : undefined;
}

async function runJob(
  jobId: string,
  request: StartGenerationRequest,
  ai: AiSettings,
  getPhotoFilePath?: (id: string) => string | null,
): Promise<void> {
  const job = jobs.get(jobId);
  if (!job) return;

  job.status = 'running';

  try {
    const modality = request.kind === 'video' ? 'videoGeneration' : 'imageGeneration';
    const conn = resolveModalityConnection(ai, modality);

    if (conn.kind === 'comfyui') {
      const referenceImageBuffer = await loadReferenceBuffer(request, getPhotoFilePath);
      const result = await runComfyuiGeneration(conn, ai, {
        kind: request.kind,
        prompt: request.prompt,
        negativePrompt: request.negativePrompt,
        width: request.width,
        height: request.height,
        seed: request.seed,
        referenceImageBuffer,
        personReference: request.personReference,
        workflowPreset: request.workflowPreset,
        onProgress: (p) => {
          const j = jobs.get(jobId);
          if (j) j.progress = p;
        },
      });
      job.comfyViewUrl = result.viewUrl;
      job.mimeType = result.mimeType;
      job.previewUrl = previewPath(jobId);
      job.status = 'done';
      job.progress = 100;
      return;
    }

    let referenceBase64: string | undefined = request.referenceImageBase64;
    if (!referenceBase64 && request.referencePhotoId && getPhotoFilePath) {
      const buf = await loadReferenceBuffer(request, getPhotoFilePath);
      referenceBase64 = buf?.toString('base64');
    }

    const genOptions = { referenceBase64 };
    const result =
      request.kind === 'video'
        ? await generateVideoWithProvider(request.prompt, ai, genOptions)
        : await generateImageWithProvider(request.prompt, ai, genOptions);

    if (!result?.url) {
      job.status = 'failed';
      job.error = 'Generation failed — check your provider settings.';
      return;
    }

    job.comfyViewUrl = result.url;
    job.previewUrl = result.url;
    job.status = 'done';
    job.progress = 100;
  } catch (err) {
    job.status = 'failed';
    job.error = err instanceof Error ? err.message : String(err);
  }
}

export function startGenerationJob(
  request: StartGenerationRequest,
  settings: AiSettings,
  getPhotoFilePath?: (id: string) => string | null,
): { jobId: string } {
  pruneOldJobs();

  const ai = normalizeAiSettings(settings);
  const capability = request.kind === 'video' ? 'videoGeneration' : 'imageGeneration';
  if (!isAiCapabilityEnabled(ai, capability)) {
    throw new Error(`${request.kind === 'video' ? 'Video' : 'Image'} generation is disabled in Settings → AI`);
  }

  const jobId = randomUUID();
  const modality = request.kind === 'video' ? 'videoGeneration' : 'imageGeneration';
  const conn = resolveModalityConnection(ai, modality);
  const timeoutMs = resolveGenerationTimeoutMs(conn, request.kind);
  jobs.set(jobId, {
    id: jobId,
    status: 'queued',
    kind: request.kind,
    prompt: request.prompt,
    progress: 0,
    createdAt: Date.now(),
    timeoutMs,
  });

  void runJob(jobId, request, ai, getPhotoFilePath);
  return { jobId };
}

export function getGenerationJob(jobId: string): GenerationJob | undefined {
  return jobs.get(jobId);
}

export function getGenerationJobStatus(jobId: string) {
  const job = jobs.get(jobId);
  if (!job) return null;
  return {
    jobId: job.id,
    status: job.status,
    progress: job.progress,
    previewUrl: job.previewUrl,
    prompt: job.prompt,
    kind: job.kind,
    error: job.error,
  };
}

export async function getGenerationJobPreview(jobId: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const job = jobs.get(jobId);
  if (!job || job.status !== 'done' || !job.comfyViewUrl) return null;

  if (job.previewUrl?.startsWith('/api/')) {
    const { buffer, mimeType } = await fetchComfyuiView(job.comfyViewUrl, job.timeoutMs);
    return { buffer, mimeType: job.mimeType ?? mimeType };
  }

  const res = await fetch(job.comfyViewUrl, {
    signal: AbortSignal.timeout(job.timeoutMs),
  });
  if (!res.ok) return null;
  const mimeType = res.headers.get('content-type')?.split(';')[0]?.trim() ?? 'application/octet-stream';
  const buffer = Buffer.from(await res.arrayBuffer());
  return { buffer, mimeType };
}

export async function waitForGenerationJob(
  jobId: string,
  pollMs = 2_000,
  timeoutMs?: number,
): Promise<GenerationJob | null> {
  const job = jobs.get(jobId);
  const deadline = Date.now() + (timeoutMs ?? job?.timeoutMs ?? resolveGenerationTimeoutMs(undefined, 'image'));
  while (Date.now() < deadline) {
    const job = jobs.get(jobId);
    if (!job) return null;
    if (job.status === 'done' || job.status === 'failed') return job;
    await new Promise((r) => setTimeout(r, pollMs));
  }
  return jobs.get(jobId) ?? null;
}
