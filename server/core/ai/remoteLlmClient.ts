import type { AiSettings } from '../../../src/shared/types';
import {
  buildCaptionPrompt,
  CAPTION_OUTPUT_FORMAT_SUFFIX,
  DEFAULT_CAPTION_PROMPT,
  REMOTE_LLM_PRESETS,
  stripCaptionOutputFormatSuffix,
} from '../../../src/shared/types';
import { normalizeAiSettings, toOpenAiCompatibleBaseUrl } from './aiSettingsMigration';
import { imagePathToBase64Jpeg } from './imageDecode';

function resolveCaptionPrompt(ai: AiSettings): string {
  return buildCaptionPrompt(ai.captionPrompt);
}

const VISION_DESCRIBE_PROMPT =
  'You are describing a personal family photo for a photo library. Describe only what is literally visible — subjects, setting, colors, and mood. Use neutral, everyday language. Do not speculate about death, funerals, or tragic events. Do not mention urns, coffins, or graves unless they are clearly and unmistakably the main subject. If you see an infant or young child, describe them as a baby or child.';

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
  return `${VISION_DESCRIBE_PROMPT}\n\n${editable}`;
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
  const trimmed = ai.remoteLlmBaseUrl.replace(/\/$/, '');
  if (ai.remoteLlmPreset === 'ollama') {
    return toOpenAiCompatibleBaseUrl(trimmed);
  }
  return trimmed;
}

function resolveOllamaNativeBaseUrl(openAiBaseUrl: string): string {
  const trimmed = openAiBaseUrl.replace(/\/$/, '');
  if (trimmed.endsWith('/v1')) return trimmed.slice(0, -3);
  return trimmed;
}

function resolveXaiNativeBaseUrl(openAiBaseUrl: string): string {
  return resolveOllamaNativeBaseUrl(openAiBaseUrl);
}

function isGrokBuildFamilyModel(model: string): boolean {
  const base = model.split(':')[0]?.toLowerCase() ?? '';
  return base.startsWith('grok-build') || base.startsWith('grok-code');
}

function usesXaiResponsesApi(ai: AiSettings, model: string): boolean {
  if (!isGrokBuildFamilyModel(model)) return false;
  if (ai.remoteLlmPreset === 'grok') return true;
  return ai.remoteLlmBaseUrl.includes('api.x.ai');
}

function modelMatches(available: string, configured: string): boolean {
  return (
    available === configured ||
    available.startsWith(`${configured}:`) ||
    available.endsWith(`/${configured}`)
  );
}

function resolveModelName(available: string[], configured: string): string {
  const exact = available.find((m) => m === configured);
  if (exact) return exact;
  const tagged = available.find((m) => modelMatches(m, configured));
  return tagged ?? configured;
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
        messages: [{ role: 'user', content: 'ping' }],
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

function parseXaiResponsesText(data: unknown): string {
  const response = data as {
    output?: Array<{
      type?: string;
      content?: Array<{ type?: string; text?: string }>;
    }>;
  };
  const parts: string[] = [];
  for (const item of response.output ?? []) {
    if (item.type !== 'message') continue;
    for (const block of item.content ?? []) {
      if (block.type === 'output_text' && block.text) parts.push(block.text);
    }
  }
  return parts.join('\n').trim();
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
  const visionModel = ai.remoteLlmVisionModel ?? DEFAULT_OLLAMA_VISION_MODEL;
  const textModel = ai.remoteLlmModel;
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
  const model = ai.remoteLlmModel;
  if (!baseUrl || !model) return null;

  if (ai.remoteLlmPreset === 'ollama') {
    return describePhotoWithOllamaPipeline(ai, base64, options);
  }

  const headers = buildRequestHeaders(ai);
  const captionPrompt = resolveCaptionPrompt(ai);

  if (usesXaiResponsesApi(ai, model)) {
    try {
      const nativeBaseUrl = resolveXaiNativeBaseUrl(baseUrl);
      const res = await fetch(`${nativeBaseUrl}/responses`, {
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

export async function checkRemoteLlmStatus(settings: AiSettings): Promise<{
  available: boolean;
  model?: string;
  error?: string;
}> {
  const ai = normalizeAiSettings(settings);
  const baseUrl = resolveOpenAiBaseUrl(ai);
  const model = ai.remoteLlmModel;
  if (!baseUrl) {
    return { available: false, error: 'Base URL is required' };
  }
  if (!model) {
    return { available: false, error: 'Model is required' };
  }

  const headers = buildRequestHeaders(ai);
  delete headers['Content-Type'];

  try {
    const models = await listRemoteModels(baseUrl, headers);
    if (models.length === 0) {
      const probe = await fetch(`${baseUrl}/models`, { headers, signal: AbortSignal.timeout(5000) });
      if (!probe.ok) {
        if (probe.status === 404) {
          return {
            available: false,
            model,
            error:
              'Ollama OpenAI API not found — use base URL http://127.0.0.1:11434/v1 (include /v1)',
          };
        }
        return { available: false, error: `HTTP ${probe.status}` };
      }
    }

    const resolvedTextModel = resolveModelName(models, model);
    const missing: string[] = [];

    if (models.length > 0 && !models.some((m) => modelMatches(m, model))) {
      missing.push(`completion model "${model}"`);
    }

    if (ai.remoteLlmPreset === 'ollama') {
      const visionModel = ai.remoteLlmVisionModel ?? DEFAULT_OLLAMA_VISION_MODEL;
      if (models.length > 0 && !models.some((m) => modelMatches(m, visionModel))) {
        missing.push(`vision model "${visionModel}"`);
      }
      if (missing.length > 0) {
        return {
          available: false,
          model: `${visionModel} + ${model}`,
          error: `${missing.join(' and ')} not found on server`,
        };
      }
      const nativeBaseUrl = resolveOllamaNativeBaseUrl(baseUrl);
      const visionProbeError = await probeOllamaVisionModel(nativeBaseUrl, visionModel);
      if (visionProbeError) {
        return {
          available: false,
          model: `${visionModel} + ${model}`,
          error: visionProbeError,
        };
      }
      return { available: true, model: `${visionModel} → ${resolvedTextModel}` };
    }

    if (models.length > 0 && !models.some((m) => modelMatches(m, model))) {
      return {
        available: false,
        model,
        error: `Model "${model}" not found on server`,
      };
    }
    return { available: true, model: resolvedTextModel };
  } catch (err) {
    return { available: false, error: String((err as Error)?.message ?? err) };
  }
}
