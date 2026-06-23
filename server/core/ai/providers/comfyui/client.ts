import { randomUUID } from 'crypto';
import type { AiProviderConnection } from '../../../../../src/shared/aiProviders';
import { resolveGenerationTimeoutMs } from '../../../../../src/shared/aiProviders';
import type { AiSettings } from '../../../../../src/shared/types';
import { buildComfyuiWorkflow, presetForGeneration, hasMultiRefLayout } from './workflowBuilder';
import {
  fetchComfyuiCheckpointNames,
  fetchComfyuiClipNames,
  fetchComfyuiClipVisionNames,
  fetchComfyuiIpAdapterNames,
  fetchComfyuiUnetNames,
  fetchComfyuiVaeNames,
  IP_ADAPTER_DEFAULT_MODELS,
  requireResolvedModel,
  resolveCheckpointName,
  resolveModelName,
  WAN_DEFAULT_MODELS,
} from './checkpointResolver';
import type {
  ComfyuiGenerateResult,
  ComfyuiHistoryEntry,
  ComfyuiOutputFile,
  ComfyuiPresetId,
  ComfyuiWorkflowParams,
} from './types';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let checkpointCache: { baseUrl: string; names: string[]; fetchedAt: number } | null = null;
let unetCache: { baseUrl: string; names: string[]; fetchedAt: number } | null = null;
const CHECKPOINT_CACHE_TTL_MS = 30_000;

async function listComfyuiCheckpoints(baseUrl: string): Promise<string[]> {
  const now = Date.now();
  if (
    checkpointCache &&
    checkpointCache.baseUrl === baseUrl &&
    now - checkpointCache.fetchedAt < CHECKPOINT_CACHE_TTL_MS
  ) {
    return checkpointCache.names;
  }
  const names = await fetchComfyuiCheckpointNames(baseUrl);
  checkpointCache = { baseUrl, names, fetchedAt: now };
  return names;
}

async function listComfyuiUnets(baseUrl: string): Promise<string[]> {
  const now = Date.now();
  if (
    unetCache &&
    unetCache.baseUrl === baseUrl &&
    now - unetCache.fetchedAt < CHECKPOINT_CACHE_TTL_MS
  ) {
    return unetCache.names;
  }
  const names = await fetchComfyuiUnetNames(baseUrl);
  unetCache = { baseUrl, names, fetchedAt: now };
  return names;
}

function hasComfyuiNodeErrors(nodeErrors: unknown): boolean {
  return Boolean(
    nodeErrors &&
      typeof nodeErrors === 'object' &&
      Object.keys(nodeErrors as object).length > 0,
  );
}

function formatComfyuiQueueError(status: number, rawBody: string): string {
  let detail = rawBody.slice(0, 600).trim();
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: string | { message?: string; details?: string };
      node_errors?: Record<
        string,
        { errors?: Array<{ type?: string; message?: string; details?: string; extra_info?: unknown }> }
      >;
    };
    const parts: string[] = [];
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      parts.push(parsed.error.trim());
    } else {
      if (parsed.error?.message) parts.push(parsed.error.message);
      if (parsed.error?.details?.trim()) parts.push(parsed.error.details.trim());
    }

    for (const [nodeId, nodeError] of Object.entries(parsed.node_errors ?? {})) {
      for (const err of nodeError.errors ?? []) {
        const bits = [
          `node ${nodeId}`,
          err.type,
          err.message,
          typeof err.details === 'string' ? err.details : undefined,
        ].filter(Boolean);
        if (bits.length > 0) parts.push(bits.join(': '));
        const extra = err.extra_info as { input_name?: string; received_value?: unknown } | undefined;
        if (extra?.input_name != null) {
          parts.push(
            `${extra.input_name}=${JSON.stringify(extra.received_value)} not in ComfyUI model list`,
          );
        }
      }
    }

    if (parts.length > 0) detail = parts.join(' | ');
  } catch {
    // keep raw slice
  }
  return `ComfyUI prompt queue failed (HTTP ${status})${detail ? `: ${detail}` : ''}`;
}

function comfyBaseUrl(conn: AiProviderConnection): string {
  return (conn.baseUrl ?? 'http://127.0.0.1:8188').replace(/\/$/, '');
}

async function uploadImage(
  baseUrl: string,
  buffer: Buffer,
  filename: string,
): Promise<string> {
  const form = new FormData();
  form.append('image', new Blob([new Uint8Array(buffer)]), filename);
  form.append('overwrite', 'true');

  const res = await fetch(`${baseUrl}/upload/image`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    throw new Error(`ComfyUI image upload failed (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { name?: string };
  if (!data.name) throw new Error('ComfyUI upload returned no filename');
  return data.name;
}

function bufferDedupeKey(buf: Buffer): string {
  return `${buf.length}:${buf.subarray(0, Math.min(32, buf.length)).toString('hex')}`;
}

async function uploadReferenceSlotBuffers(
  baseUrl: string,
  slots: (Buffer | undefined)[] | undefined,
  prefix: string,
): Promise<(string | undefined)[]> {
  if (!slots?.length) return [];
  const uploaded = new Map<string, string>();
  const filenames: (string | undefined)[] = [];
  for (let i = 0; i < slots.length; i++) {
    const buffer = slots[i];
    if (!buffer) {
      filenames.push(undefined);
      continue;
    }
    const key = bufferDedupeKey(buffer);
    let name = uploaded.get(key);
    if (!name) {
      name = await uploadImage(baseUrl, buffer, `mm-${prefix}-${Date.now()}-${i}.jpg`);
      uploaded.set(key, name);
    }
    filenames.push(name);
  }
  return filenames;
}

function countDefinedBuffers(buffers?: (Buffer | undefined)[]): number {
  return buffers?.filter((b) => Boolean(b?.length)).length ?? 0;
}

async function queuePrompt(
  baseUrl: string,
  workflow: Record<string, unknown>,
  clientId: string,
): Promise<string> {
  const res = await fetch(`${baseUrl}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow, client_id: clientId }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(formatComfyuiQueueError(res.status, text));
  }
  const data = (await res.json()) as { prompt_id?: string; error?: unknown; node_errors?: unknown };
  if (data.error || hasComfyuiNodeErrors(data.node_errors)) {
    throw new Error(
      formatComfyuiQueueError(
        400,
        JSON.stringify({ error: data.error, node_errors: data.node_errors }),
      ),
    );
  }
  if (!data.prompt_id) {
    throw new Error('ComfyUI did not return a prompt_id');
  }
  return data.prompt_id;
}

function pickOutputFile(
  entry: ComfyuiHistoryEntry,
  kind: 'image' | 'video',
): ComfyuiOutputFile | null {
  const outputs = entry.outputs ?? {};
  for (const nodeOutput of Object.values(outputs)) {
    if (kind === 'video') {
      const videos = nodeOutput.videos ?? nodeOutput.gifs;
      if (videos?.[0]) return videos[0];
    }
    if (nodeOutput.images?.[0]) {
      const file = nodeOutput.images[0];
      if (kind === 'video' && !file.filename.match(/\.(mp4|webm|gif)$/i)) {
        continue;
      }
      if (kind === 'image' && file.filename.match(/\.(mp4|webm)$/i)) {
        continue;
      }
      return file;
    }
  }
  return null;
}

function buildViewUrl(baseUrl: string, file: ComfyuiOutputFile): string {
  const params = new URLSearchParams({
    filename: file.filename,
    subfolder: file.subfolder ?? '',
    type: file.type ?? 'output',
  });
  return `${baseUrl}/view?${params.toString()}`;
}

function mimeForFile(filename: string, kind: 'image' | 'video'): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return kind === 'video' ? 'video/mp4' : 'image/png';
}

async function pollHistory(
  baseUrl: string,
  promptId: string,
  kind: 'image' | 'video',
  timeoutMs: number,
  onProgress?: (progress: number) => void,
): Promise<ComfyuiGenerateResult> {
  const deadline = Date.now() + timeoutMs;
  let lastProgress = 0;

  while (Date.now() < deadline) {
    const res = await fetch(`${baseUrl}/history/${promptId}`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) {
      const data = (await res.json()) as Record<string, ComfyuiHistoryEntry>;
      const entry = data[promptId];
      if (entry) {
        const file = pickOutputFile(entry, kind);
        if (file) {
          onProgress?.(100);
          return {
            viewUrl: buildViewUrl(baseUrl, file),
            filename: file.filename,
            mimeType: mimeForFile(file.filename, kind),
            kind,
          };
        }
        if (entry.status?.status_str === 'error') {
          throw new Error('ComfyUI generation failed');
        }
      }
    }

    lastProgress = Math.min(95, lastProgress + 2);
    onProgress?.(lastProgress);
    await sleep(2_000);
  }

  throw new Error(`ComfyUI generation timed out after ${Math.round(timeoutMs / 1000)}s`);
}

const DEFAULT_IP_ADAPTER_WEIGHT = 0.7;
const QWEN_PERSON_IP_ADAPTER_WEIGHT = 0.85;
export const QWEN_PERSON_REFERENCE_DENOISE = 0.85;

function resolveIpAdapterWeight(
  comfy: AiProviderConnection['comfyui'],
  personReference: boolean | undefined,
  presetId: ComfyuiPresetId,
): number {
  if (comfy?.ipAdapterWeight != null) return comfy.ipAdapterWeight;
  if (personReference && presetId === 'qwen-rapid-aio') {
    return comfy?.personIpAdapterWeight ?? QWEN_PERSON_IP_ADAPTER_WEIGHT;
  }
  return DEFAULT_IP_ADAPTER_WEIGHT;
}

function resolveImageDenoise(options: {
  kind: 'image' | 'video';
  presetId: ComfyuiPresetId;
  personReference?: boolean;
  hasIpRefs: boolean;
  hasReference: boolean;
  multiRefLikeness: boolean;
}): number | undefined {
  const { kind, presetId, personReference, hasIpRefs, hasReference, multiRefLikeness } = options;
  if (kind === 'video') {
    if (hasReference && presetId === 'wan-video') {
      return personReference ? 0.75 : 0.85;
    }
    return undefined;
  }
  if (personReference && presetId === 'qwen-rapid-aio' && hasIpRefs) {
    return QWEN_PERSON_REFERENCE_DENOISE;
  }
  if (multiRefLikeness) {
    return 1;
  }
  if (
    hasReference &&
    personReference &&
    (presetId === 'sdxl-img2img' || presetId === 'flux-txt2img')
  ) {
    return 0.42;
  }
  if (hasReference && (presetId === 'sdxl-img2img' || presetId === 'flux-txt2img')) {
    return 0.65;
  }
  if (hasReference && personReference && presetId === 'qwen-rapid-aio') {
    return 0.72;
  }
  return undefined;
}

export interface ComfyuiGenerateOptions {
  kind: 'image' | 'video';
  prompt: string;
  negativePrompt?: string;
  width?: number;
  height?: number;
  seed?: number;
  referenceImageBuffer?: Buffer;
  editReferenceBuffers?: (Buffer | undefined)[];
  ipAdapterReferenceBuffers?: (Buffer | undefined)[];
  /** Person likeness reference — use lower img2img denoise to preserve identity. */
  personReference?: boolean;
  workflowPreset?: string;
  timeoutMs?: number;
  onProgress?: (progress: number) => void;
}

export async function runComfyuiGeneration(
  conn: AiProviderConnection,
  _settings: AiSettings,
  options: ComfyuiGenerateOptions,
): Promise<ComfyuiGenerateResult> {
  const baseUrl = comfyBaseUrl(conn);
  const editReferenceBuffers = options.editReferenceBuffers;
  const ipAdapterReferenceBuffers = options.ipAdapterReferenceBuffers;
  const hasIpRefs = countDefinedBuffers(ipAdapterReferenceBuffers) > 0;
  const hasEditRefs = countDefinedBuffers(editReferenceBuffers) > 0;
  const hasReference = Boolean(options.referenceImageBuffer) || hasEditRefs || hasIpRefs;
  const presetId = presetForGeneration(
    options.kind,
    hasReference,
    options.workflowPreset ?? conn.model,
  ) as ComfyuiPresetId;

  const availableCheckpoints =
    presetId === 'wan-video'
      ? await listComfyuiUnets(baseUrl)
      : await listComfyuiCheckpoints(baseUrl);
  const fallbackCheckpoint =
    presetId === 'wan-video'
      ? hasReference
        ? WAN_DEFAULT_MODELS.i2vUnet
        : WAN_DEFAULT_MODELS.t2vUnet
      : undefined;

  const checkpointRole =
    presetId === 'wan-video'
      ? hasReference && options.kind === 'video'
        ? 'Wan image-to-video UNET'
        : 'Wan text-to-video UNET'
      : 'checkpoint';

  const checkpoint = requireResolvedModel(
    resolveCheckpointName({
      preferred: conn.comfyui?.checkpoint,
      fallbackPreferred: fallbackCheckpoint,
      available: availableCheckpoints,
      kind: options.kind,
      imageToVideo: hasReference && options.kind === 'video',
    }),
    {
      preferred: conn.comfyui?.checkpoint,
      fallbackPreferred: fallbackCheckpoint,
      available: availableCheckpoints,
      role: checkpointRole,
    },
  );

  const referenceCheckpoint =
    hasReference && (options.kind === 'video' || conn.comfyui?.referenceCheckpoint?.trim())
      ? requireResolvedModel(
          resolveCheckpointName({
            preferred: conn.comfyui?.referenceCheckpoint,
            fallbackPreferred: options.kind === 'video' ? WAN_DEFAULT_MODELS.i2vUnet : undefined,
            available: availableCheckpoints,
            kind: options.kind,
            imageToVideo: options.kind === 'video',
          }),
          {
            preferred: conn.comfyui?.referenceCheckpoint,
            fallbackPreferred: options.kind === 'video' ? WAN_DEFAULT_MODELS.i2vUnet : undefined,
            available: availableCheckpoints,
            role: 'Wan image-to-video UNET',
          },
        )
      : undefined;

  let clipName: string | undefined;
  let vaeName: string | undefined;
  let clipVisionName: string | undefined;
  let ipAdapterName: string | undefined;

  if (presetId === 'wan-video') {
    const [availableClips, availableVaes, availableClipVisions] = await Promise.all([
      fetchComfyuiClipNames(baseUrl),
      fetchComfyuiVaeNames(baseUrl),
      hasReference ? fetchComfyuiClipVisionNames(baseUrl) : Promise.resolve([] as string[]),
    ]);

    clipName = requireResolvedModel(
      resolveModelName({
        preferred: conn.comfyui?.clip,
        fallbackPreferred: WAN_DEFAULT_MODELS.clip,
        available: availableClips,
        patterns: [/umt5/i, /wan/i],
      }),
      {
        preferred: conn.comfyui?.clip,
        fallbackPreferred: WAN_DEFAULT_MODELS.clip,
        available: availableClips,
        role: 'Wan text encoder (CLIP)',
      },
    );

    vaeName = requireResolvedModel(
      resolveModelName({
        preferred: conn.comfyui?.vae,
        fallbackPreferred: WAN_DEFAULT_MODELS.vae,
        available: availableVaes,
        patterns: [/wan.*vae/i, /wan_2/i],
      }),
      {
        preferred: conn.comfyui?.vae,
        fallbackPreferred: WAN_DEFAULT_MODELS.vae,
        available: availableVaes,
        role: 'Wan VAE',
      },
    );

    if (hasReference) {
      clipVisionName = requireResolvedModel(
        resolveModelName({
          preferred: conn.comfyui?.clipVision,
          fallbackPreferred: WAN_DEFAULT_MODELS.clipVision,
          available: availableClipVisions,
          patterns: [/clip_vision/i],
        }),
        {
          preferred: conn.comfyui?.clipVision,
          fallbackPreferred: WAN_DEFAULT_MODELS.clipVision,
          available: availableClipVisions,
          role: 'Wan CLIP vision model',
        },
      );
    }
  }

  if (options.kind === 'image' && hasIpRefs) {
    const [availableClipVisions, availableIpAdapters] = await Promise.all([
      fetchComfyuiClipVisionNames(baseUrl).catch(() => [] as string[]),
      fetchComfyuiIpAdapterNames(baseUrl).catch(() => [] as string[]),
    ]);

    clipVisionName = requireResolvedModel(
      resolveModelName({
        preferred: conn.comfyui?.clipVision,
        fallbackPreferred: IP_ADAPTER_DEFAULT_MODELS.clipVision,
        available: availableClipVisions,
        patterns: [/clip_vision/i, /vit-h/i],
      }),
      {
        preferred: conn.comfyui?.clipVision,
        fallbackPreferred: IP_ADAPTER_DEFAULT_MODELS.clipVision,
        available: availableClipVisions,
        role: 'CLIP vision (IP-Adapter)',
      },
    );

    ipAdapterName = requireResolvedModel(
      resolveModelName({
        preferred: conn.comfyui?.ipAdapter,
        fallbackPreferred: IP_ADAPTER_DEFAULT_MODELS.ipAdapter,
        available: availableIpAdapters,
        patterns: [/ip-adapter/i, /ip_adapter/i],
      }),
      {
        preferred: conn.comfyui?.ipAdapter,
        fallbackPreferred: IP_ADAPTER_DEFAULT_MODELS.ipAdapter,
        available: availableIpAdapters,
        role: 'IP-Adapter model',
      },
    );
  }

  const ipAdapterWeight = resolveIpAdapterWeight(
    conn.comfyui,
    options.personReference,
    presetId,
  );
  const multiRefLikeness = hasIpRefs || countDefinedBuffers(editReferenceBuffers) > 1;

  const params: ComfyuiWorkflowParams = {
    prompt: options.prompt,
    negativePrompt: options.negativePrompt ?? conn.comfyui?.negativePrompt ?? '',
    seed: options.seed ?? Math.floor(Math.random() * 2 ** 32),
    width: options.width ?? (options.kind === 'video' ? 832 : 1024),
    height: options.height ?? (options.kind === 'video' ? 480 : 1024),
    checkpoint,
    referenceCheckpoint,
    clipName,
    vaeName,
    clipVisionName,
    ipAdapterName,
    ipAdapterWeight,
    denoise: resolveImageDenoise({
      kind: options.kind,
      presetId,
      personReference: options.personReference,
      hasIpRefs,
      hasReference,
      multiRefLikeness,
    }),
  };

  if (hasEditRefs || hasIpRefs) {
    params.editInputImages = await uploadReferenceSlotBuffers(
      baseUrl,
      editReferenceBuffers,
      'edit',
    );
    params.ipAdapterInputImages = await uploadReferenceSlotBuffers(
      baseUrl,
      ipAdapterReferenceBuffers,
      'ip',
    );
  } else if (options.referenceImageBuffer) {
    params.inputImage = await uploadImage(
      baseUrl,
      options.referenceImageBuffer,
      `mm-ref-${Date.now()}.jpg`,
    );
  }

  if (!hasMultiRefLayout(params) && params.editInputImages?.length) {
    params.inputImage = params.editInputImages.find(Boolean) ?? params.inputImage;
  }

  const workflow = buildComfyuiWorkflow(presetId, params, {
    customWorkflowPath: conn.comfyui?.customWorkflowPath,
    nodeMapping: conn.comfyui?.nodeMapping,
  });

  const clientId = randomUUID();
  const promptId = await queuePrompt(baseUrl, workflow, clientId);

  const timeoutMs = options.timeoutMs ?? resolveGenerationTimeoutMs(conn, options.kind);
  return pollHistory(baseUrl, promptId, options.kind, timeoutMs, options.onProgress);
}

export async function generateComfyuiImage(
  prompt: string,
  conn: AiProviderConnection,
  settings: AiSettings,
  options?: { referenceBase64?: string; onProgress?: (progress: number) => void },
): Promise<{ url: string } | null> {
  try {
    const referenceImageBuffer = options?.referenceBase64
      ? Buffer.from(options.referenceBase64, 'base64')
      : undefined;
    const result = await runComfyuiGeneration(conn, settings, {
      kind: 'image',
      prompt,
      referenceImageBuffer,
      onProgress: options?.onProgress,
    });
    return { url: result.viewUrl };
  } catch {
    return null;
  }
}

export async function generateComfyuiVideo(
  prompt: string,
  conn: AiProviderConnection,
  settings: AiSettings,
  options?: { referenceBase64?: string; onProgress?: (progress: number) => void },
): Promise<{ url: string } | null> {
  try {
    const referenceImageBuffer = options?.referenceBase64
      ? Buffer.from(options.referenceBase64, 'base64')
      : undefined;
    const result = await runComfyuiGeneration(conn, settings, {
      kind: 'video',
      prompt,
      referenceImageBuffer,
      onProgress: options?.onProgress,
    });
    return { url: result.viewUrl };
  } catch {
    return null;
  }
}

export async function fetchComfyuiView(
  url: string,
  timeoutMs = resolveGenerationTimeoutMs(undefined, 'image'),
): Promise<{ buffer: Buffer; mimeType: string }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    throw new Error(`Failed to fetch ComfyUI output (HTTP ${res.status})`);
  }
  const mimeType = res.headers.get('content-type')?.split(';')[0]?.trim() ?? 'application/octet-stream';
  const buffer = Buffer.from(await res.arrayBuffer());
  return { buffer, mimeType };
}
