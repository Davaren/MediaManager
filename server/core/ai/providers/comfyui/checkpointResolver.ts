export interface ResolveCheckpointOptions {
  preferred?: string;
  /** Bundled workflow default when settings omit checkpoint. */
  fallbackPreferred?: string;
  available: string[];
  kind: 'image' | 'video';
  /** When animating a reference image into video. */
  imageToVideo?: boolean;
}

export interface ResolveModelOptions {
  preferred?: string;
  fallbackPreferred?: string;
  available: string[];
  /** Regex patterns tried when no explicit match (first match wins). */
  patterns?: RegExp[];
}

function basename(name: string): string {
  return name.replace(/\\/g, '/').split('/').pop()?.trim() ?? name.trim();
}

function normalizeKey(name: string): string {
  return basename(name).toLowerCase();
}

export function findCheckpointInList(preferred: string, available: string[]): string | undefined {
  const trimmed = preferred.trim();
  if (!trimmed || available.length === 0) return undefined;

  if (available.includes(trimmed)) return trimmed;

  const want = normalizeKey(trimmed);
  const exact = available.find((entry) => normalizeKey(entry) === want);
  if (exact) return exact;

  const partial = available.find(
    (entry) =>
      normalizeKey(entry).includes(want) || want.includes(normalizeKey(entry)),
  );
  return partial;
}

export function pickDefaultCheckpoint(options: ResolveCheckpointOptions): string | undefined {
  const { available, kind, imageToVideo } = options;
  if (available.length === 0) return undefined;

  if (kind === 'video') {
    const videoPatterns = imageToVideo
      ? [/i2v/i, /img2vid/i, /image.?to.?vid/i, /wan.*i2v/i]
      : [/t2v/i, /text.?to.?vid/i, /wan.*t2v/i];
    for (const pattern of videoPatterns) {
      const match = available.find((entry) => pattern.test(entry));
      if (match) return match;
    }
    const wan = available.find((entry) => /wan/i.test(entry));
    if (wan) return wan;
  }

  if (available.length === 1) return available[0];
  return undefined;
}

export function resolveCheckpointName(options: ResolveCheckpointOptions): string | undefined {
  const candidates = [options.preferred, options.fallbackPreferred].filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  );

  for (const candidate of candidates) {
    const match = findCheckpointInList(candidate, options.available);
    if (match) return match;
  }

  return pickDefaultCheckpoint(options);
}

export function resolveModelName(options: ResolveModelOptions): string | undefined {
  const candidates = [options.preferred, options.fallbackPreferred].filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  );

  for (const candidate of candidates) {
    const match = findCheckpointInList(candidate, options.available);
    if (match) return match;
  }

  for (const pattern of options.patterns ?? []) {
    const match = options.available.find((entry) => pattern.test(entry));
    if (match) return match;
  }

  if (options.available.length === 1) return options.available[0];
  return undefined;
}

export function formatCheckpointList(available: string[], limit = 8): string {
  if (available.length === 0) return '(none reported by ComfyUI)';
  const slice = available.slice(0, limit);
  const suffix = available.length > limit ? `, … (+${available.length - limit} more)` : '';
  return `${slice.join(', ')}${suffix}`;
}

function extractComboNamesFromObjectInfo(
  objectInfo: unknown,
  nodeClass: string,
  inputKey: string,
): string[] {
  if (!objectInfo || typeof objectInfo !== 'object') return [];

  const node = (objectInfo as Record<string, unknown>)[nodeClass];
  if (!node || typeof node !== 'object') return [];

  const required = (node as { input?: { required?: Record<string, unknown> } }).input?.required;
  const comboInput = required?.[inputKey];
  if (!Array.isArray(comboInput)) return [];

  const combo = comboInput[0];
  if (Array.isArray(combo)) {
    return combo.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0);
  }

  return [];
}

export function extractCheckpointNamesFromObjectInfo(objectInfo: unknown): string[] {
  return extractComboNamesFromObjectInfo(objectInfo, 'CheckpointLoaderSimple', 'ckpt_name');
}

export function extractUnetNamesFromObjectInfo(objectInfo: unknown): string[] {
  return extractComboNamesFromObjectInfo(objectInfo, 'UNETLoader', 'unet_name');
}

export function extractClipNamesFromObjectInfo(objectInfo: unknown): string[] {
  return extractComboNamesFromObjectInfo(objectInfo, 'CLIPLoader', 'clip_name');
}

export function extractVaeNamesFromObjectInfo(objectInfo: unknown): string[] {
  return extractComboNamesFromObjectInfo(objectInfo, 'VAELoader', 'vae_name');
}

export function extractClipVisionNamesFromObjectInfo(objectInfo: unknown): string[] {
  return extractComboNamesFromObjectInfo(objectInfo, 'CLIPVisionLoader', 'clip_name');
}

export function extractIpAdapterNamesFromObjectInfo(objectInfo: unknown): string[] {
  return extractComboNamesFromObjectInfo(objectInfo, 'IPAdapterModelLoader', 'ipadapter_file');
}

async function fetchObjectInfo(baseUrl: string, nodeClass: string): Promise<unknown> {
  const root = baseUrl.replace(/\/$/, '');
  const res = await fetch(`${root}/object_info/${nodeClass}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`ComfyUI ${nodeClass} list unavailable (HTTP ${res.status})`);
  }
  return res.json();
}

export async function fetchComfyuiCheckpointNames(baseUrl: string): Promise<string[]> {
  const data = await fetchObjectInfo(baseUrl, 'CheckpointLoaderSimple');
  return extractCheckpointNamesFromObjectInfo(data);
}

export async function fetchComfyuiUnetNames(baseUrl: string): Promise<string[]> {
  const data = await fetchObjectInfo(baseUrl, 'UNETLoader');
  return extractUnetNamesFromObjectInfo(data);
}

export async function fetchComfyuiClipNames(baseUrl: string): Promise<string[]> {
  const data = await fetchObjectInfo(baseUrl, 'CLIPLoader');
  return extractClipNamesFromObjectInfo(data);
}

export async function fetchComfyuiVaeNames(baseUrl: string): Promise<string[]> {
  const data = await fetchObjectInfo(baseUrl, 'VAELoader');
  return extractVaeNamesFromObjectInfo(data);
}

export async function fetchComfyuiClipVisionNames(baseUrl: string): Promise<string[]> {
  const data = await fetchObjectInfo(baseUrl, 'CLIPVisionLoader');
  return extractClipVisionNamesFromObjectInfo(data);
}

export async function fetchComfyuiIpAdapterNames(baseUrl: string): Promise<string[]> {
  const data = await fetchObjectInfo(baseUrl, 'IPAdapterModelLoader');
  return extractIpAdapterNamesFromObjectInfo(data);
}

export function requireResolvedCheckpoint(
  resolved: string | undefined,
  options: ResolveCheckpointOptions,
): string {
  if (resolved) return resolved;

  const role =
    options.kind === 'video'
      ? options.imageToVideo
        ? 'image-to-video'
        : 'text-to-video'
      : 'image';
  const configured = options.preferred?.trim() || options.fallbackPreferred?.trim();
  const hint = configured
    ? `Configured checkpoint "${configured}" was not found in ComfyUI.`
    : 'No ComfyUI checkpoint is configured.';

  throw new Error(
    `${hint} Set Settings → AI → ComfyUI checkpoint for ${role}. Available checkpoints: ${formatCheckpointList(options.available)}`,
  );
}

export function requireResolvedModel(
  resolved: string | undefined,
  options: ResolveModelOptions & { role: string },
): string {
  if (resolved) return resolved;

  const configured = options.preferred?.trim() || options.fallbackPreferred?.trim();
  const hint = configured
    ? `Configured ${options.role} "${configured}" was not found in ComfyUI.`
    : `No ComfyUI ${options.role} is configured.`;

  throw new Error(
    `${hint} Set Settings → AI → ComfyUI or install the model. Available: ${formatCheckpointList(options.available)}`,
  );
}

/** Default Wan 2.1 model filenames from ComfyUI official examples. */
export const WAN_DEFAULT_MODELS = {
  t2vUnet: 'wan2.1_t2v_1.3B_fp16.safetensors',
  i2vUnet: 'wan2.1_i2v_480p_14B_fp8_scaled.safetensors',
  clip: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
  vae: 'wan_2.1_vae.safetensors',
  clipVision: 'clip_vision_h.safetensors',
} as const;

/** Default SDXL IP-Adapter Plus weights for image likeness. */
export const IP_ADAPTER_DEFAULT_MODELS = {
  ipAdapter: 'ip-adapter-plus_sdxl_vit-h.safetensors',
  clipVision: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
} as const;
