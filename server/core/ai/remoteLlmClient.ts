import type { AiSettings } from '../../../src/shared/types';
import { DEFAULT_CAPTION_PROMPT, REMOTE_LLM_PRESETS } from '../../../src/shared/types';
import { normalizeAiSettings, toOpenAiCompatibleBaseUrl } from './aiSettingsMigration';
import { imagePathToBase64Jpeg } from './imageDecode';

function resolveCaptionPrompt(ai: AiSettings): string {
  const trimmed = ai.captionPrompt?.trim();
  return trimmed || DEFAULT_CAPTION_PROMPT;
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

function sceneHintsPromptSuffix(sceneHints?: string[]): string {
  if (!sceneHints?.length) return '';
  return `\n\nScene hints from image classifier (trust these over ambiguous visual guesses): ${sceneHints.join(', ')}`;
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
  sceneHints?: string[],
): Record<string, unknown> {
  return {
    model,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: captionPrompt + sceneHintsPromptSuffix(sceneHints) },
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

function buildCompletionFormatPrompt(
  captionPrompt: string,
  description: string,
  sceneHints?: string[],
): string {
  return `${captionPrompt}${sceneHintsPromptSuffix(sceneHints)}

Photo description:
${description}`;
}

async function describeImageWithOllamaVision(
  nativeBaseUrl: string,
  visionModel: string,
  base64: string,
  sceneHints?: string[],
): Promise<string | null> {
  const res = await fetch(`${nativeBaseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: visionModel,
      stream: false,
      messages: [
        {
          role: 'user',
          content: VISION_DESCRIBE_PROMPT + sceneHintsPromptSuffix(sceneHints),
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
  captionPrompt: string,
  description: string,
  headers: Record<string, string>,
  sceneHints?: string[],
): Promise<string | null> {
  const res = await fetch(`${openAiBaseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: textModel,
      messages: [
        { role: 'user', content: buildCompletionFormatPrompt(captionPrompt, description, sceneHints) },
      ],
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
  sceneHints?: string[],
): Promise<{ caption: string; tags: string[] } | null> {
  const openAiBaseUrl = resolveOpenAiBaseUrl(ai);
  const nativeBaseUrl = resolveOllamaNativeBaseUrl(openAiBaseUrl);
  const visionModel = ai.remoteLlmVisionModel ?? DEFAULT_OLLAMA_VISION_MODEL;
  const textModel = ai.remoteLlmModel;
  const headers = buildRequestHeaders(ai);

  const description = await describeImageWithOllamaVision(
    nativeBaseUrl,
    visionModel,
    base64,
    sceneHints,
  );
  if (!description) return null;

  const formatted = await formatCaptionWithChatCompletion(
    openAiBaseUrl,
    textModel,
    resolveCaptionPrompt(ai),
    description,
    headers,
    sceneHints,
  );
  if (!formatted) {
    return sanitizeCaptionResult(parseCaptionResponse(description), sceneHints ?? []);
  }
  return sanitizeCaptionResult(parseCaptionResponse(formatted), sceneHints ?? []);
}

export async function describePhotoWithRemoteLlm(
  filePath: string,
  photoId: string,
  settings: AiSettings,
  options?: CaptionOptions,
): Promise<{ caption: string; tags: string[] } | null> {
  const ai = normalizeAiSettings(settings);
  const baseUrl = resolveOpenAiBaseUrl(ai);
  const model = ai.remoteLlmModel;
  if (!baseUrl || !model) return null;

  const sceneHints = options?.sceneHints;
  const base64 = await imagePathToBase64Jpeg(filePath, photoId);
  if (!base64) return null;

  if (ai.remoteLlmPreset === 'ollama') {
    return describePhotoWithOllamaPipeline(ai, base64, sceneHints);
  }

  const headers = buildRequestHeaders(ai);
  const captionPrompt = resolveCaptionPrompt(ai);

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(buildMultimodalChatBody(model, base64, captionPrompt, sceneHints)),
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = data.choices?.[0]?.message?.content?.trim() ?? '';
    if (!text) return null;
    return sanitizeCaptionResult(parseCaptionResponse(text), sceneHints ?? []);
  } catch {
    return null;
  }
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
