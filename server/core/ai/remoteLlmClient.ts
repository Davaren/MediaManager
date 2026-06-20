import type { AiSettings, OllamaInstalledModel } from '../../../src/shared/types';
import { connectionKindEnabled } from '../../../src/shared/aiProviders';
import {
  buildCaptionPrompt,
  CAPTION_OUTPUT_FORMAT_SUFFIX,
  DEFAULT_CAPTION_PROMPT,
  REMOTE_LLM_PRESETS,
  stripCaptionOutputFormatSuffix,
} from '../../../src/shared/types';
import { aiSettingsForProviderCall, resolveModalityConnection } from './aiModalitySettings';
import { normalizeAiSettings, resolveCaptionModel, resolveVisionModel, resolveAgentModel, normalizeXaiAgentModel, toOpenAiCompatibleBaseUrl } from './aiSettingsMigration';
import { imagePathToBase64Jpeg } from './imageDecode';

export interface AgentTextMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AgentToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export type AgentConversationMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content?: string | null; tool_calls?: AgentToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface AgentCompletionResult {
  content: string | null;
  toolCalls: AgentToolCall[];
}

export type AgentCompletionOutcome =
  | ({ ok: true } & AgentCompletionResult)
  | { ok: false; error: string };

export interface OpenAiFunctionToolDef {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

function resolveCaptionPrompt(ai: AiSettings): string {
  return buildCaptionPrompt(ai.captionPrompt);
}

const VISION_DESCRIBE_PROMPT =
  'You are describing a personal family photo for a photo library. Describe only what is literally visible — subjects, setting, colors, and mood. Use neutral, everyday language. Do not speculate about death, funerals, or tragic events. Do not mention urns, coffins, or graves unless they are clearly and unmistakably the main subject. If you see an infant or young child, describe them as a baby or child.';

export const NSFW_VISION_PROMPT =
  'Does this image contain visible nudity (exposed genitals, breasts, or buttocks) OR graphic gore (blood, severe wounds, corpses)? Do NOT flag swimsuits, bikinis, lingerie, underwear, shirtless people, or other clothed or partially clothed bodies. Reply with exactly one word: SAFE or NSFW.';

export function parseNsfwVisionResponse(text: string): { isNsfw: boolean } | null {
  const match = text.trim().toUpperCase().match(/\b(NSFW|SAFE)\b/);
  if (!match) return null;
  return { isNsfw: match[1] === 'NSFW' };
}

const MORBID_TERMS =
  /\b(death|dead|dying|funeral|urn|urns|coffin|casket|grave|tomb|memorial|deceased|corpse|mortuary|bereavement|mourning|morbid)\b/i;

/** Scene labels where morbid LLM hallucinations are common and should be stripped. */
const FAMILY_SCENE_HINTS = new Set([
  'baby',
  'portrait',
  'wedding',
  'party',
  'pet',
  'selfie',
  'group photo',
]);

export interface CaptionOptions {
  /** Top scene-classifier labels passed as context to reduce misreads (e.g. baby vs urn). */
  sceneHints?: string[];
  /** Faces detected locally; helps the model get people count right. */
  faceCount?: number;
}

const DEFAULT_OLLAMA_VISION_MODEL = 'llava';

export function parseCaptionResponse(text: string): { caption: string; tags: string[] } {
  const captionMatch = text.match(/CAPTION:\s*(.+?)(?:\n|TAGS:|$)/is);
  const tagsMatch = text.match(/TAGS:\s*(.+)$/is);
  const caption = captionMatch?.[1]?.trim() ?? text.split('\n')[0]?.trim() ?? '';
  const tags = tagsMatch
    ? tagsMatch[1]
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean)
    : [];
  return { caption, tags };
}

function resolveVisionDescribePrompt(ai: AiSettings): string {
  const editable =
    stripCaptionOutputFormatSuffix(ai.captionPrompt ?? DEFAULT_CAPTION_PROMPT) ||
    DEFAULT_CAPTION_PROMPT;
  return `${VISION_DESCRIBE_PROMPT}\n\n${editable}\n\n${CAPTION_OUTPUT_FORMAT_SUFFIX}`;
}

function captionContextSuffix(options?: CaptionOptions): string {
  const lines: string[] = [];
  if (options?.faceCount !== undefined && options.faceCount > 0) {
    lines.push(`${options.faceCount} face(s) detected in this photo`);
  }
  if (options?.sceneHints?.length) {
    lines.push(`scene classifier hints: ${options.sceneHints.join(', ')}`);
  }
  if (!lines.length) return '';
  return `\n\nContext (trust these over ambiguous visual guesses):\n${lines.map((l) => `- ${l}`).join('\n')}`;
}

export function sanitizeCaptionResult(
  result: { caption: string; tags: string[] },
  sceneHints: string[] = [],
): { caption: string; tags: string[] } {
  const isFamilyContext = sceneHints.some((h) => FAMILY_SCENE_HINTS.has(h.toLowerCase()));
  if (!isFamilyContext) return result;

  const tags = result.tags.filter((t) => !MORBID_TERMS.test(t));
  const caption = MORBID_TERMS.test(result.caption) ? '' : result.caption;
  return { caption, tags };
}

function buildRequestHeaders(settings: AiSettings): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.remoteLlmApiKey) {
    headers.Authorization = `Bearer ${settings.remoteLlmApiKey}`;
  }
  const preset = REMOTE_LLM_PRESETS.find((p) => p.id === settings.remoteLlmPreset);
  if (preset?.extraHeaders) {
    Object.assign(headers, preset.extraHeaders);
  }
  if (settings.remoteLlmExtraHeaders) {
    Object.assign(headers, settings.remoteLlmExtraHeaders);
  }
  return headers;
}

function resolveOpenAiBaseUrl(ai: AiSettings): string {
  const preset = REMOTE_LLM_PRESETS.find((p) => p.id === ai.remoteLlmPreset);
  const raw = (ai.remoteLlmBaseUrl?.trim() || preset?.baseUrl || '').replace(/\/$/, '');
  if (ai.remoteLlmPreset === 'ollama') {
    return toOpenAiCompatibleBaseUrl(raw);
  }
  return raw;
}

function resolveOllamaNativeBaseUrl(openAiBaseUrl: string): string {
  const trimmed = openAiBaseUrl.replace(/\/$/, '');
  if (trimmed.endsWith('/v1')) return trimmed.slice(0, -3);
  return trimmed;
}

function resolveXaiNativeBaseUrl(openAiBaseUrl: string): string {
  return resolveOllamaNativeBaseUrl(openAiBaseUrl);
}

/** xAI Responses API lives under the OpenAI-compatible /v1 prefix. */
export function resolveXaiResponsesUrl(openAiBaseUrl: string): string {
  const trimmed = openAiBaseUrl.replace(/\/$/, '');
  const base = trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`;
  return `${base}/responses`;
}

function isGrokBuildFamilyModel(model: string): boolean {
  const base = model.split(':')[0]?.toLowerCase() ?? '';
  return base.startsWith('grok-build') || base.startsWith('grok-code');
}

function isLocalOllamaBaseUrl(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl);
    return (
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1') &&
      (url.port === '11434' || url.port === '')
    );
  } catch {
    return false;
  }
}

/** Only local Ollama exposes a reliable pull list; cloud APIs use aliases and huge catalogs. */
function usesStrictModelCatalog(ai: AiSettings): boolean {
  if (ai.remoteLlmPreset !== 'ollama') return false;
  return isLocalOllamaBaseUrl(resolveOpenAiBaseUrl(ai));
}

function resolveAgentAiSettings(settings: AiSettings, options?: { resolved?: boolean }): AiSettings {
  if (options?.resolved) return settings;
  const normalized = normalizeAiSettings(settings);
  const chatConn = resolveModalityConnection(normalized, 'chat');
  if (connectionKindEnabled(chatConn)) {
    return aiSettingsForProviderCall(normalized, 'chat');
  }
  return normalized;
}

function requiresApiKey(ai: AiSettings): boolean {
  return ai.remoteLlmPreset !== 'ollama';
}

/** Minimal valid JPEG for Ollama vision connectivity probes */
const TINY_JPEG_BASE64 =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAkGBxAQEBAQEBAVFhUVFRUYFRgYFxgYFRgYHSggGBolHRUVITEhJSkrLi4uFx8zODMsNygtLisBCgoKDg0OGxAQGy0lICUtLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLf/AABEIAAEAAQMBIgACEQEDEQH/xAAbAAACAwEBAQAAAAAAAAAAAAABAgADBQQGB//EADYQAAIBAwMDAgQEBgMAAAAAAAECAwAEERIhBTFBUQYiYXETkaGxwdEjQlLR8PEFM2KS/9oADAMBAAIRAxEAPwD3+iiigAooooAKKKKACiiigD/2Q==';

async function probeRemoteApiReachable(
  baseUrl: string,
  headers: Record<string, string>,
): Promise<{ ok: boolean; status?: number; error?: string }> {
  try {
    const res = await fetch(`${baseUrl}/models`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) return { ok: true };
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: res.status, error: 'Invalid or missing API key' };
    }
    return { ok: false, status: res.status, error: `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, error: String((err as Error)?.message ?? err) };
  }
}

function usesXaiResponsesApi(ai: AiSettings, _model: string): boolean {
  return ai.remoteLlmPreset === 'grok' || (ai.remoteLlmBaseUrl ?? '').includes('api.x.ai');
}

export function buildXaiTextResponsesBody(
  model: string,
  messages: AgentTextMessage[],
): Record<string, unknown> {
  const resolvedModel = normalizeXaiAgentModel(model);
  const body: Record<string, unknown> = {
    model: resolvedModel,
    store: false,
    max_output_tokens: 2048,
    input: messages.map((m) => ({ role: m.role, content: m.content })),
  };
  if (!isGrokBuildFamilyModel(resolvedModel)) {
    body.reasoning = { effort: 'none' };
  }
  return body;
}

export function modelMatchesCatalogEntry(available: string, configured: string): boolean {
  return (
    available === configured ||
    available.startsWith(`${configured}:`) ||
    configured.startsWith(`${available}:`) ||
    available.endsWith(`/${configured}`)
  );
}

function resolveModelName(available: string[], configured: string): string {
  const exact = available.find((m) => m === configured);
  if (exact) return exact;
  const tagged = available.find((m) => modelMatchesCatalogEntry(m, configured));
  return tagged ?? configured;
}

/** Exported for unit tests. */
export function resolveModelNameFromCatalog(available: string[], configured: string): string {
  return resolveModelName(available, configured);
}

let ollamaModelCatalogCache: { baseUrl: string; models: string[]; fetchedAt: number } | null = null;
const OLLAMA_MODEL_CATALOG_TTL_MS = 30_000;

async function getOllamaModelCatalog(ai: AiSettings): Promise<string[]> {
  if (ai.remoteLlmPreset !== 'ollama' || !usesStrictModelCatalog(ai)) return [];
  const baseUrl = resolveOpenAiBaseUrl(ai);
  if (!baseUrl) return [];

  const now = Date.now();
  if (
    ollamaModelCatalogCache &&
    ollamaModelCatalogCache.baseUrl === baseUrl &&
    now - ollamaModelCatalogCache.fetchedAt < OLLAMA_MODEL_CATALOG_TTL_MS
  ) {
    return ollamaModelCatalogCache.models;
  }

  const headers = buildRequestHeaders(ai);
  delete headers['Content-Type'];
  const models = await listRemoteModels(baseUrl, headers);
  ollamaModelCatalogCache = { baseUrl, models, fetchedAt: now };
  return models;
}

/** Map configured model slug to the tag Ollama expects on the wire (e.g. qwen3.6 → qwen3.6:27b). */
async function resolveOllamaWireModel(ai: AiSettings, configured: string): Promise<string> {
  const models = await getOllamaModelCatalog(ai);
  if (models.length === 0) return configured;
  return resolveModelName(models, configured);
}

async function listRemoteModels(baseUrl: string, headers: Record<string, string>): Promise<string[]> {
  const res = await fetch(`${baseUrl}/models`, {
    headers,
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { data?: { id: string }[] };
  return data.data?.map((m) => m.id) ?? [];
}

export async function listOllamaInstalledModels(
  baseUrl?: string,
): Promise<{ models: OllamaInstalledModel[]; error?: string }> {
  const raw = (baseUrl?.trim() || 'http://127.0.0.1:11434/v1').replace(/\/$/, '');
  const nativeBaseUrl = resolveOllamaNativeBaseUrl(toOpenAiCompatibleBaseUrl(raw));
  try {
    const res = await fetch(`${nativeBaseUrl}/api/tags`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { models: [], error: `Ollama HTTP ${res.status}` };
    }
    const data = (await res.json()) as {
      models?: Array<{ name?: string; capabilities?: string[] }>;
    };
    const models = (data.models ?? [])
      .filter((m): m is { name: string; capabilities?: string[] } => Boolean(m.name?.trim()))
      .map((m) => ({
        name: m.name,
        capabilities: m.capabilities ?? [],
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { models };
  } catch (err) {
    return { models: [], error: String((err as Error)?.message ?? err) };
  }
}

function parseOllamaVisionLoadError(errBody: string): string | null {
  if (/unknown model architecture.*mllama/i.test(errBody)) {
    return (
      'llama3.2-vision is not supported on Ollama 0.30.x (mllama architecture). ' +
      'Use vision model llava (preferred) or moondream, or install Ollama 0.24.x for llama3.2-vision.'
    );
  }
  if (/model architecture/i.test(errBody)) {
    return `Vision model failed to load: ${errBody.slice(0, 200)}`;
  }
  return null;
}

async function probeOllamaVisionModel(
  nativeBaseUrl: string,
  visionModel: string,
): Promise<string | null> {
  try {
    const res = await fetch(`${nativeBaseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: visionModel,
        stream: false,
        messages: [
          {
            role: 'user',
            content: 'ping',
            images: [TINY_JPEG_BASE64],
          },
        ],
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) return null;
    const errBody = await res.text().catch(() => '');
    return parseOllamaVisionLoadError(errBody) ?? `Vision model "${visionModel}" failed (HTTP ${res.status})`;
  } catch (err) {
    return String((err as Error)?.message ?? err);
  }
}

function buildMultimodalChatBody(
  model: string,
  base64: string,
  captionPrompt: string,
  options?: CaptionOptions,
): Record<string, unknown> {
  return {
    model,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: captionPrompt + captionContextSuffix(options) },
          {
            type: 'image_url',
            image_url: { url: `data:image/jpeg;base64,${base64}` },
          },
        ],
      },
    ],
    max_tokens: 512,
  };
}

function buildXaiResponsesBody(
  model: string,
  base64: string,
  captionPrompt: string,
  options?: CaptionOptions,
): Record<string, unknown> {
  return {
    model,
    store: false,
    max_output_tokens: 512,
    input: [
      {
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: captionPrompt + captionContextSuffix(options),
          },
          {
            type: 'input_image',
            image_url: `data:image/jpeg;base64,${base64}`,
            detail: 'high',
          },
        ],
      },
    ],
  };
}

export function parseXaiResponsesText(data: unknown): string {
  const response = data as {
    output?: Array<{
      type?: string;
      content?: Array<{ type?: string; text?: string }>;
    }>;
  };
  const output = response.output ?? [];
  for (let i = output.length - 1; i >= 0; i--) {
    const item = output[i];
    if (item.type !== 'message') continue;
    const parts: string[] = [];
    for (const block of item.content ?? []) {
      if ((block.type === 'output_text' || block.type === 'text') && block.text) {
        parts.push(block.text);
      }
    }
    const text = parts.join('\n').trim();
    if (text) return text;
  }
  return '';
}

function buildCompletionFormatPrompt(description: string, options?: CaptionOptions): string {
  return `Convert the photo description below into a library caption and tags.

Rules:
- Use ONLY facts from the photo description. Do not add, omit, or reinterpret details.
- If context hints conflict with the description, trust the context hints.
- Do not speculate about identity, relationships, or unstated emotions.

${CAPTION_OUTPUT_FORMAT_SUFFIX}${captionContextSuffix(options)}

Photo description:
${description}`;
}

async function describeImageWithOllamaVisionPrompt(
  nativeBaseUrl: string,
  visionModel: string,
  base64: string,
  prompt: string,
): Promise<string | null> {
  console.info(`[ollama] POST ${nativeBaseUrl}/api/chat model=${visionModel} (vision)`);
  const res = await fetch(`${nativeBaseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: visionModel,
      stream: false,
      messages: [
        {
          role: 'user',
          content: prompt,
          images: [base64],
        },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
  });

  if (!res.ok) return null;

  const data = (await res.json()) as { message?: { content?: string } };
  const text = data.message?.content?.trim() ?? '';
  return text || null;
}

async function describeImageWithOllamaVision(
  nativeBaseUrl: string,
  visionModel: string,
  base64: string,
  ai: AiSettings,
  options?: CaptionOptions,
): Promise<string | null> {
  console.info(`[ollama] POST ${nativeBaseUrl}/api/chat model=${visionModel} (vision)`);
  const res = await fetch(`${nativeBaseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: visionModel,
      stream: false,
      messages: [
        {
          role: 'user',
          content: resolveVisionDescribePrompt(ai) + captionContextSuffix(options),
          images: [base64],
        },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
  });

  if (!res.ok) return null;

  const data = (await res.json()) as { message?: { content?: string } };
  const text = data.message?.content?.trim() ?? '';
  return text || null;
}

async function formatCaptionWithChatCompletion(
  openAiBaseUrl: string,
  textModel: string,
  description: string,
  headers: Record<string, string>,
  options?: CaptionOptions,
): Promise<string | null> {
  console.info(`[ollama] POST ${openAiBaseUrl}/chat/completions model=${textModel} (caption format)`);
  const res = await fetch(`${openAiBaseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: textModel,
      messages: [{ role: 'user', content: buildCompletionFormatPrompt(description, options) }],
      max_tokens: 512,
    }),
    signal: AbortSignal.timeout(60_000),
  });

  if (!res.ok) return null;

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const text = data.choices?.[0]?.message?.content?.trim() ?? '';
  return text || null;
}

async function describePhotoWithOllamaPipeline(
  ai: AiSettings,
  base64: string,
  options?: CaptionOptions,
): Promise<{ caption: string; tags: string[] } | null> {
  const openAiBaseUrl = resolveOpenAiBaseUrl(ai);
  const nativeBaseUrl = resolveOllamaNativeBaseUrl(openAiBaseUrl);
  const visionModel = await resolveOllamaWireModel(ai, resolveVisionModel(ai));
  const textModel = await resolveOllamaWireModel(ai, resolveCaptionModel(ai));
  const headers = buildRequestHeaders(ai);
  const sceneHints = options?.sceneHints ?? [];

  const description = await describeImageWithOllamaVision(
    nativeBaseUrl,
    visionModel,
    base64,
    ai,
    options,
  );
  if (!description) return null;

  const directParse = parseCaptionResponse(description);
  if (directParse.caption && directParse.tags.length > 0) {
    return sanitizeCaptionResult(directParse, sceneHints);
  }

  const formatted = await formatCaptionWithChatCompletion(
    openAiBaseUrl,
    textModel,
    description,
    headers,
    options,
  );
  if (!formatted) {
    return sanitizeCaptionResult(parseCaptionResponse(description), sceneHints);
  }
  return sanitizeCaptionResult(parseCaptionResponse(formatted), sceneHints);
}

export async function describePhotoWithRemoteLlmFromBase64(
  base64: string,
  settings: AiSettings,
  options?: CaptionOptions,
): Promise<{ caption: string; tags: string[] } | null> {
  const ai = normalizeAiSettings(settings);
  const baseUrl = resolveOpenAiBaseUrl(ai);
  const model = resolveCaptionModel(ai);
  if (!baseUrl || !model) return null;

  if (ai.remoteLlmPreset === 'ollama') {
    return describePhotoWithOllamaPipeline(ai, base64, options);
  }

  const headers = buildRequestHeaders(ai);
  const captionPrompt = resolveCaptionPrompt(ai);

  if (usesXaiResponsesApi(ai, model)) {
    try {
      const res = await fetch(resolveXaiResponsesUrl(baseUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify(buildXaiResponsesBody(model, base64, captionPrompt, options)),
        signal: AbortSignal.timeout(120_000),
      });

      if (!res.ok) return null;
      const data = await res.json();
      const text = parseXaiResponsesText(data);
      if (!text) return null;
      return sanitizeCaptionResult(parseCaptionResponse(text), options?.sceneHints ?? []);
    } catch {
      return null;
    }
  }

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(buildMultimodalChatBody(model, base64, captionPrompt, options)),
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = data.choices?.[0]?.message?.content?.trim() ?? '';
    if (!text) return null;
    return sanitizeCaptionResult(parseCaptionResponse(text), options?.sceneHints ?? []);
  } catch {
    return null;
  }
}

export async function describePhotoWithRemoteLlm(
  filePath: string,
  photoId: string,
  settings: AiSettings,
  options?: CaptionOptions,
): Promise<{ caption: string; tags: string[] } | null> {
  const base64 = await imagePathToBase64Jpeg(filePath, photoId);
  if (!base64) return null;
  return describePhotoWithRemoteLlmFromBase64(base64, settings, options);
}

export async function completeAgentText(
  messages: AgentTextMessage[],
  settings: AiSettings,
  options?: { resolved?: boolean },
): Promise<string | null> {
  const ai = resolveAgentAiSettings(settings, options);
  const configuredModel = resolveAgentModel(ai);
  if (!configuredModel) return null;

  const baseUrl = resolveOpenAiBaseUrl(ai);
  if (!baseUrl) return null;

  const headers = buildRequestHeaders(ai);
  const model =
    ai.remoteLlmPreset === 'ollama'
      ? await resolveOllamaWireModel(ai, configuredModel)
      : configuredModel;

  const completeViaChatCompletions = async (): Promise<string | null> => {
    const body: Record<string, unknown> = {
      model,
      messages,
      max_tokens: 2048,
    };

    if (ai.remoteLlmPreset === 'ollama' && /qwen3/i.test(model)) {
      body.options = { think: false };
    }

    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        console.warn(
          `[agent] chat/completions HTTP ${res.status} model=${model}: ${errBody.slice(0, 300)}`,
        );
        return null;
      }
      const data = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      return data.choices?.[0]?.message?.content?.trim() ?? null;
    } catch (err) {
      console.warn(`[agent] chat/completions request failed model=${model}:`, err);
      return null;
    }
  };

  if (usesXaiResponsesApi(ai, model) && !isGrokBuildFamilyModel(model)) {
    try {
      const res = await fetch(resolveXaiResponsesUrl(baseUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify(buildXaiTextResponsesBody(model, messages)),
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        console.warn(
          `[agent] xAI responses HTTP ${res.status} model=${model}: ${errBody.slice(0, 300)}`,
        );
        return completeViaChatCompletions();
      }
      const data = await res.json();
      const text = parseXaiResponsesText(data);
      if (!text) {
        console.warn(`[agent] xAI responses returned no text for model=${model}; trying chat/completions`);
        return completeViaChatCompletions();
      }
      return text;
    } catch (err) {
      console.warn(`[agent] xAI responses request failed model=${model}:`, err);
      return completeViaChatCompletions();
    }
  }

  return completeViaChatCompletions();
}

function parseToolCallsFromMessage(message: unknown): AgentToolCall[] {
  if (!message || typeof message !== 'object') return [];
  const raw = (message as { tool_calls?: unknown }).tool_calls;
  if (!Array.isArray(raw)) return [];
  const calls: AgentToolCall[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const tc = item as {
      id?: string;
      type?: string;
      function?: { name?: string; arguments?: unknown };
    };
    if (tc.type !== 'function' || !tc.function?.name) continue;
    const args = tc.function.arguments;
    const argumentsJson =
      typeof args === 'string'
        ? args
        : args && typeof args === 'object'
          ? JSON.stringify(args)
          : '{}';
    calls.push({
      id: tc.id ?? `call_${calls.length}`,
      type: 'function',
      function: {
        name: tc.function.name,
        arguments: argumentsJson,
      },
    });
  }
  return calls;
}

export function sanitizeAgentMessagesForApi(
  messages: AgentConversationMessage[],
): AgentConversationMessage[] {
  return messages.map((m) => {
    if (m.role === 'assistant') {
      return {
        ...m,
        content: m.content ?? '',
      };
    }
    return m;
  });
}

export async function completeAgentWithTools(
  messages: AgentConversationMessage[],
  tools: OpenAiFunctionToolDef[],
  settings: AiSettings,
  options?: { resolved?: boolean },
): Promise<AgentCompletionOutcome> {
  const ai = resolveAgentAiSettings(settings, options);
  const configuredModel = resolveAgentModel(ai);
  if (!configuredModel) {
    return { ok: false, error: 'Agent model is not configured in Settings → AI.' };
  }

  const baseUrl = resolveOpenAiBaseUrl(ai);
  if (!baseUrl) {
    return { ok: false, error: 'Chat provider base URL is not configured in Settings → AI.' };
  }

  const headers = buildRequestHeaders(ai);
  if (requiresApiKey(ai) && !ai.remoteLlmApiKey?.trim()) {
    return { ok: false, error: 'API key is required for the Library Assistant chat provider.' };
  }

  const model =
    ai.remoteLlmPreset === 'ollama'
      ? await resolveOllamaWireModel(ai, configuredModel)
      : configuredModel;
  if (!model || model === 'auto') {
    return {
      ok: false,
      error:
        'Chat model is not configured. Open Settings → AI and choose a valid model for Library Assistant.',
    };
  }
  const body: Record<string, unknown> = {
    model,
    messages: sanitizeAgentMessagesForApi(messages),
    max_tokens: 2048,
    tools,
    tool_choice: 'auto',
  };

  if (ai.remoteLlmPreset === 'ollama' && /qwen3/i.test(model)) {
    body.options = { think: false };
  }

  if (usesXaiResponsesApi(ai, model) && !isGrokBuildFamilyModel(model)) {
    body.reasoning = { effort: 'none' };
  }

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const detail = errBody.slice(0, 400).trim();
      console.warn(
        `[agent] chat/completions+tools HTTP ${res.status} model=${model}: ${detail}`,
      );
      return {
        ok: false,
        error: detail
          ? `Chat provider returned HTTP ${res.status}: ${detail}`
          : `Chat provider returned HTTP ${res.status} for model "${model}".`,
      };
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string | null; tool_calls?: unknown } }[];
    };
    const message = data.choices?.[0]?.message;
    if (!message) {
      return {
        ok: false,
        error: `Chat provider returned an empty response for model "${model}".`,
      };
    }
    return {
      ok: true,
      content: message.content?.trim() ?? null,
      toolCalls: parseToolCallsFromMessage(message),
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.warn(`[agent] chat/completions+tools request failed model=${model}:`, err);
    return { ok: false, error: `Chat provider request failed: ${detail}` };
  }
}

export async function checkAgentFunctionCallingStatus(
  settings: AiSettings,
  options?: { resolved?: boolean },
): Promise<{ available: boolean; model?: string; error?: string }> {
  const ai = resolveAgentAiSettings(settings, options);
  const model = resolveAgentModel(ai);
  if (!model) {
    return { available: false, error: 'Agent model is not configured' };
  }

  const probeTool: OpenAiFunctionToolDef = {
    type: 'function',
    function: {
      name: 'probe',
      description: 'Connectivity probe',
      parameters: { type: 'object', properties: {} },
    },
  };

  const result = await completeAgentWithTools(
    [{ role: 'user', content: 'Reply with OK only.' }],
    [probeTool],
    ai,
    { resolved: true },
  );

  if (!result.ok) {
    return {
      available: false,
      model,
      error:
        result.error ||
        'Agent model did not respond to a tool-calling probe. Use a model with native function calling (e.g. Llama 3.1+, Qwen2.5+, Grok).',
    };
  }

  return { available: true, model };
}

export async function checkCaptionLlmStatus(
  settings: AiSettings,
  options?: { resolved?: boolean },
): Promise<{
  available: boolean;
  model?: string;
  visionModel?: string;
  captionModel?: string;
  error?: string;
}> {
  const ai = options?.resolved ? settings : normalizeAiSettings(settings);
  const baseUrl = resolveOpenAiBaseUrl(ai);
  const captionModel = resolveCaptionModel(ai);
  if (!baseUrl) {
    return { available: false, error: 'Base URL is required' };
  }
  if (!captionModel) {
    return { available: false, error: 'Caption model is required' };
  }

  const headers = buildRequestHeaders(ai);
  delete headers['Content-Type'];

  if (requiresApiKey(ai) && !ai.remoteLlmApiKey?.trim()) {
    return { available: false, error: 'API key is required' };
  }

  try {
    if (!usesStrictModelCatalog(ai)) {
      const reachability = await probeRemoteApiReachable(baseUrl, headers);
      if (!reachability.ok) {
        return {
          available: false,
          model: captionModel,
          captionModel,
          error: reachability.error ?? `HTTP ${reachability.status ?? 'error'}`,
        };
      }
      return {
        available: true,
        model: captionModel,
        captionModel,
      };
    }

    const models = await listRemoteModels(baseUrl, headers);
    if (models.length === 0) {
      const probe = await fetch(`${baseUrl}/models`, { headers, signal: AbortSignal.timeout(5000) });
      if (!probe.ok) {
        if (probe.status === 404) {
          return {
            available: false,
            model: captionModel,
            captionModel,
            error:
              'Ollama OpenAI API not found — use base URL http://127.0.0.1:11434/v1 (include /v1)',
          };
        }
        return { available: false, error: `HTTP ${probe.status}` };
      }
    }

    const resolvedCaptionModel = resolveModelName(models, captionModel);
    const missing: string[] = [];

    if (models.length > 0 && !models.some((m) => modelMatchesCatalogEntry(m, captionModel))) {
      missing.push(`caption model "${captionModel}"`);
    }

    const visionModel = resolveVisionModel(ai);
    if (models.length > 0 && !models.some((m) => modelMatchesCatalogEntry(m, visionModel))) {
      missing.push(`vision model "${visionModel}"`);
    }
    if (missing.length > 0) {
      return {
        available: false,
        model: `${visionModel} + ${captionModel}`,
        visionModel,
        captionModel,
        error: `${missing.join(' and ')} not found on server`,
      };
    }

    if (models.length > 0) {
      return {
        available: true,
        model: `${visionModel} → ${resolvedCaptionModel}`,
        visionModel,
        captionModel: resolvedCaptionModel,
      };
    }

    const nativeBaseUrl = resolveOllamaNativeBaseUrl(baseUrl);
    const visionProbeError = await probeOllamaVisionModel(nativeBaseUrl, visionModel);
    if (visionProbeError) {
      return {
        available: false,
        model: `${visionModel} → ${captionModel}`,
        visionModel,
        captionModel,
        error: visionProbeError,
      };
    }
    return {
      available: true,
      model: `${visionModel} → ${resolvedCaptionModel}`,
      visionModel,
      captionModel: resolvedCaptionModel,
    };
  } catch (err) {
    return { available: false, error: String((err as Error)?.message ?? err) };
  }
}

export async function checkAgentLlmStatus(
  settings: AiSettings,
  options?: { resolved?: boolean },
): Promise<{
  provider: import('../../../src/shared/types').AgentProvider;
  available: boolean;
  model?: string;
  error?: string;
}> {
  const ai = resolveAgentAiSettings(settings, options);
  if (ai.agentProvider !== 'remote') {
    return { provider: 'none', available: false, error: 'Library Assistant is disabled' };
  }

  const model = resolveAgentModel(ai);
  if (!model) {
    return { provider: 'remote', available: false, error: 'Agent model is required' };
  }

  const baseUrl = resolveOpenAiBaseUrl(ai);
  if (!baseUrl) {
    return { provider: 'remote', available: false, error: 'Base URL is required' };
  }

  const headers = buildRequestHeaders(ai);
  delete headers['Content-Type'];

  if (requiresApiKey(ai) && !ai.remoteLlmApiKey?.trim()) {
    return { provider: 'remote', available: false, error: 'API key is required' };
  }

  try {
    const strictCatalog = usesStrictModelCatalog(ai);
    if (!strictCatalog) {
      const reachability = await probeRemoteApiReachable(baseUrl, headers);
      if (!reachability.ok) {
        return {
          provider: 'remote',
          available: false,
          model,
          error: reachability.error ?? `HTTP ${reachability.status ?? 'error'}`,
        };
      }
      return { provider: 'remote', available: true, model };
    }

    const models = await listRemoteModels(baseUrl, headers);
    const modelFound = models.some((m) => modelMatchesCatalogEntry(m, model));
    if (models.length > 0 && !modelFound) {
      return {
        provider: 'remote',
        available: false,
        model,
        error: `Agent model "${model}" not found on server`,
      };
    }
    const resolved = models.length > 0 ? resolveModelName(models, model) : model;
    return { provider: 'remote', available: true, model: resolved };
  } catch (err) {
    return { provider: 'remote', available: false, error: String((err as Error)?.message ?? err) };
  }
}

export async function detectNsfwWithVisionLlm(
  base64: string,
  settings: AiSettings,
): Promise<string | null> {
  const ai = normalizeAiSettings(settings);
  if (ai.captionProvider === 'none') return null;

  const baseUrl = resolveOpenAiBaseUrl(ai);
  const captionModel = resolveCaptionModel(ai);
  if (!baseUrl || !captionModel) return null;

  if (ai.remoteLlmPreset === 'ollama') {
    const nativeBaseUrl = resolveOllamaNativeBaseUrl(baseUrl);
    const visionModel = resolveVisionModel(ai);
    return describeImageWithOllamaVisionPrompt(
      nativeBaseUrl,
      visionModel,
      base64,
      NSFW_VISION_PROMPT,
    );
  }

  const headers = buildRequestHeaders(ai);

  if (usesXaiResponsesApi(ai, captionModel)) {
    try {
      const res = await fetch(resolveXaiResponsesUrl(baseUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify(buildXaiResponsesBody(captionModel, base64, NSFW_VISION_PROMPT)),
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const text = parseXaiResponsesText(data);
      return text || null;
    } catch {
      return null;
    }
  }

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(buildMultimodalChatBody(captionModel, base64, NSFW_VISION_PROMPT)),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    return data.choices?.[0]?.message?.content?.trim() ?? null;
  } catch {
    return null;
  }
}
