import type { AiSettings } from '../../../src/shared/types';
import { REMOTE_LLM_PRESETS } from '../../../src/shared/types';
import { normalizeAiSettings } from './aiSettingsMigration';
import { imagePathToBase64Jpeg } from './imageDecode';

const CAPTION_PROMPT =
  'Describe this photo in one concise sentence. Then list 3-6 short tags (single words or short phrases) separated by commas. Format: CAPTION: ... TAGS: tag1, tag2, tag3';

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

export async function describePhotoWithRemoteLlm(
  filePath: string,
  photoId: string,
  settings: AiSettings,
): Promise<{ caption: string; tags: string[] } | null> {
  const ai = normalizeAiSettings(settings);
  const baseUrl = ai.remoteLlmBaseUrl.replace(/\/$/, '');
  const model = ai.remoteLlmModel;
  if (!baseUrl || !model) return null;

  const base64 = await imagePathToBase64Jpeg(filePath, photoId);
  if (!base64) return null;

  const headers = buildRequestHeaders(ai);

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: CAPTION_PROMPT },
              {
                type: 'image_url',
                image_url: { url: `data:image/jpeg;base64,${base64}` },
              },
            ],
          },
        ],
        max_tokens: 512,
      }),
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = data.choices?.[0]?.message?.content?.trim() ?? '';
    if (!text) return null;
    return parseCaptionResponse(text);
  } catch {
    return null;
  }
}

function modelMatches(available: string, configured: string): boolean {
  return (
    available === configured ||
    available.startsWith(`${configured}:`) ||
    available.endsWith(`/${configured}`)
  );
}

export async function checkRemoteLlmStatus(settings: AiSettings): Promise<{
  available: boolean;
  model?: string;
  error?: string;
}> {
  const ai = normalizeAiSettings(settings);
  const baseUrl = ai.remoteLlmBaseUrl.replace(/\/$/, '');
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
    const res = await fetch(`${baseUrl}/models`, {
      headers,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      if (res.status === 404) {
        return { available: true, model };
      }
      return { available: false, error: `HTTP ${res.status}` };
    }

    const data = (await res.json()) as { data?: { id: string }[] };
    const models = data.data?.map((m) => m.id) ?? [];
    if (models.length > 0) {
      const hasModel = models.some((m) => modelMatches(m, model));
      if (!hasModel) {
        return {
          available: false,
          model,
          error: `Model "${model}" not found on server`,
        };
      }
    }
    return { available: true, model };
  } catch (err) {
    return { available: false, error: String((err as Error)?.message ?? err) };
  }
}
