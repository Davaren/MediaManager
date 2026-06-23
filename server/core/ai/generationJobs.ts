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
import { pickRemoteProviderReferenceBase64, enrichStartGenerationRequest, type GenerationReferenceJobDeps } from './generationReferenceResolve';
import type { GenerationReferenceLayout } from './generationReferenceLayout';
import { countDefinedSlots } from './generationReferenceLayout';

export interface GenerationJob {
  id: string;
  status: GenerationJobStatus;
  kind: GenerationKind;
  prompt: string;
  subject: string;
  subjectPersonName?: string;
  subjectPersonId?: string;
  progress: number;
  previewUrl?: string;
  comfyViewUrl?: string;
  mimeType?: string;
  error?: string;
  createdAt: number;
  timeoutMs: number;
  referenceIpSlotCount?: number;
  referenceNotice?: string;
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

function buffersFromBase64Slots(slots?: (string | undefined)[]): (Buffer | undefined)[] | undefined {
  if (!slots?.length) return undefined;
  return slots.map((b64) => (b64 ? Buffer.from(b64, 'base64') : undefined));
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

function remoteReferenceBase64(request: StartGenerationRequest): string | undefined {
  if (request.ipAdapterReferenceImagesBase64?.some(Boolean)) {
    const layout: GenerationReferenceLayout = {
      editImages: request.editReferenceImagesBase64 ?? [],
      ipAdapterImages: request.ipAdapterReferenceImagesBase64 ?? [],
    };
    return pickRemoteProviderReferenceBase64(layout);
  }
  if (request.editReferenceImagesBase64?.some(Boolean)) {
    return request.editReferenceImagesBase64.find(Boolean);
  }
  return request.referenceImageBase64;
}

function referenceNoticeForPersonJob(
  personReference: boolean | undefined,
  ipSlotCount: number,
): string | undefined {
  if (!personReference) return undefined;
  if (ipSlotCount <= 1) {
    return 'Only one likeness reference — results may vary. Solo portraits work best.';
  }
  return `Using ${ipSlotCount} likeness references.`;
}

function applyReferenceObservability(
  job: GenerationJob,
  request: StartGenerationRequest,
): void {
  if (!request.personReference) return;
  const ipSlotCount = countDefinedSlots(request.ipAdapterReferenceImagesBase64);
  job.referenceIpSlotCount = ipSlotCount;
  job.referenceNotice = referenceNoticeForPersonJob(request.personReference, ipSlotCount);
}

async function runJob(
  jobId: string,
  request: StartGenerationRequest,
  ai: AiSettings,
  getPhotoFilePath?: (id: string) => string | null,
  referenceDeps?: GenerationReferenceJobDeps,
): Promise<void> {
  const job = jobs.get(jobId);
  if (!job) return;

  job.status = 'running';

  try {
    let effectiveRequest = request;
    if (referenceDeps?.getPhotoFilePath) {
      const enriched = await enrichStartGenerationRequest(request, referenceDeps);
      if ('error' in enriched) {
        job.status = 'failed';
        job.error = enriched.error;
        return;
      }
      effectiveRequest = enriched;
    }

    applyReferenceObservability(job, effectiveRequest);

    const modality = effectiveRequest.kind === 'video' ? 'videoGeneration' : 'imageGeneration';
    const conn = resolveModalityConnection(ai, modality);

    if (conn.kind === 'comfyui') {
      const editReferenceBuffers = buffersFromBase64Slots(effectiveRequest.editReferenceImagesBase64);
      const ipAdapterReferenceBuffers = buffersFromBase64Slots(
        effectiveRequest.ipAdapterReferenceImagesBase64,
      );
      const referenceImageBuffer = await loadReferenceBuffer(effectiveRequest, getPhotoFilePath);
      const result = await runComfyuiGeneration(conn, ai, {
        kind: effectiveRequest.kind,
        prompt: effectiveRequest.prompt,
        negativePrompt: effectiveRequest.negativePrompt,
        width: effectiveRequest.width,
        height: effectiveRequest.height,
        seed: effectiveRequest.seed,
        referenceImageBuffer,
        editReferenceBuffers,
        ipAdapterReferenceBuffers,
        personReference: effectiveRequest.personReference,
        workflowPreset: effectiveRequest.workflowPreset,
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

    let referenceBase64 = remoteReferenceBase64(effectiveRequest);
    if (!referenceBase64 && effectiveRequest.referencePhotoId && getPhotoFilePath) {
      const buf = await loadReferenceBuffer(effectiveRequest, getPhotoFilePath);
      referenceBase64 = buf?.toString('base64');
    }

    const genOptions = { referenceBase64 };
    const result =
      effectiveRequest.kind === 'video'
        ? await generateVideoWithProvider(effectiveRequest.prompt, ai, genOptions)
        : await generateImageWithProvider(effectiveRequest.prompt, ai, genOptions);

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
  referenceDeps?: GenerationReferenceJobDeps,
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
    subject: request.subject?.trim() || request.prompt,
    subjectPersonName: request.subjectPersonName,
    subjectPersonId: request.personId,
    progress: 0,
    createdAt: Date.now(),
    timeoutMs,
  });

  void runJob(jobId, request, ai, getPhotoFilePath, referenceDeps);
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
    subject: job.subject,
    subjectPersonName: job.subjectPersonName,
    subjectPersonId: job.subjectPersonId,
    kind: job.kind,
    error: job.error,
    referenceIpSlotCount: job.referenceIpSlotCount,
    referenceNotice: job.referenceNotice,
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
