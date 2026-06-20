import type { AiProviderConnection } from '../../../../src/shared/aiProviders';
import { resolveGenerationTimeoutMs } from '../../../../src/shared/aiProviders';
import type { AiSettings } from '../../../../src/shared/types';
import { REMOTE_LLM_PRESETS } from '../../../../src/shared/types';

function buildHeaders(conn: AiProviderConnection, settings: AiSettings): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const apiKey = conn.apiKey ?? settings.remoteLlmApiKey;
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const preset = REMOTE_LLM_PRESETS.find((p) => p.id === 'grok');
  if (preset?.extraHeaders) Object.assign(headers, preset.extraHeaders);
  if (conn.extraHeaders) Object.assign(headers, conn.extraHeaders);
  return headers;
}

function xaiBaseUrl(conn: AiProviderConnection, settings: AiSettings): string {
  const raw = (conn.baseUrl ?? settings.remoteLlmBaseUrl ?? 'https://api.x.ai/v1').replace(/\/$/, '');
  return raw.endsWith('/v1') ? raw.slice(0, -3) : raw;
}

export async function generateXaiImage(
  prompt: string,
  conn: AiProviderConnection,
  settings: AiSettings,
  options?: { referenceBase64?: string },
): Promise<{ url: string } | null> {
  const headers = buildHeaders(conn, settings);
  const model = conn.model ?? 'grok-imagine-image-quality';
  const nativeBase = xaiBaseUrl(conn, settings);
  const timeoutMs = resolveGenerationTimeoutMs(conn, 'image');

  if (options?.referenceBase64) {
    const res = await fetch(`${nativeBase}/v1/images/edits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        prompt,
        image: {
          url: `data:image/jpeg;base64,${options.referenceBase64}`,
          type: 'image_url',
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { data?: { url?: string }[] };
    const url = data.data?.[0]?.url;
    return url ? { url } : null;
  }

  const res = await fetch(`${nativeBase}/v1/images/generations`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model, prompt }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { data?: { url?: string }[] };
  const url = data.data?.[0]?.url;
  return url ? { url } : null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function generateXaiVideo(
  prompt: string,
  conn: AiProviderConnection,
  settings: AiSettings,
  options?: { referenceBase64?: string },
): Promise<{ url: string } | null> {
  const headers = buildHeaders(conn, settings);
  const model = conn.model ?? 'grok-imagine-video';
  const nativeBase = xaiBaseUrl(conn, settings);
  const timeoutMs = resolveGenerationTimeoutMs(conn, 'video');
  const pollTimeoutMs = Math.min(30_000, timeoutMs);

  const body: Record<string, unknown> = {
    model,
    prompt,
    duration: settings.xaiVideoDuration ?? 5,
    aspect_ratio: settings.xaiVideoAspectRatio ?? '16:9',
    resolution: settings.xaiVideoResolution ?? '720p',
  };

  if (options?.referenceBase64) {
    body.image = {
      url: `data:image/jpeg;base64,${options.referenceBase64}`,
    };
  }

  const startRes = await fetch(`${nativeBase}/v1/videos/generations`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(Math.min(120_000, timeoutMs)),
  });
  if (!startRes.ok) return null;

  const startData = (await startRes.json()) as { request_id?: string };
  if (!startData.request_id) return null;

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(4000);
    const pollRes = await fetch(`${nativeBase}/v1/videos/${startData.request_id}`, {
      headers: { Authorization: headers.Authorization ?? '' },
      signal: AbortSignal.timeout(pollTimeoutMs),
    });
    if (!pollRes.ok) continue;

    const pollData = (await pollRes.json()) as {
      status?: string;
      video?: { url?: string };
    };
    if (pollData.status === 'done' && pollData.video?.url) {
      return { url: pollData.video.url };
    }
    if (pollData.status === 'expired' || pollData.status === 'failed') {
      return null;
    }
  }

  return null;
}

export async function synthesizeXaiSpeech(
  text: string,
  conn: AiProviderConnection,
  settings: AiSettings,
): Promise<Buffer | null> {
  const headers = buildHeaders(conn, settings);
  const nativeBase = xaiBaseUrl(conn, settings);
  const res = await fetch(`${nativeBase}/v1/tts`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      text,
      voice_id: settings.xaiTtsVoiceId ?? conn.model ?? 'eve',
      language: 'en',
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) return null;
  const arrayBuffer = await res.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export async function createXaiVoiceSession(
  conn: AiProviderConnection,
  settings: AiSettings,
  sessionConfig: import('../../../../src/shared/types').XaiVoiceSessionConfig,
): Promise<{
  clientSecret: string;
  expiresAt: number;
  model: string;
  session: import('../../../../src/shared/types').XaiVoiceSessionConfig;
}> {
  const headers = buildHeaders(conn, settings);
  const nativeBase = xaiBaseUrl(conn, settings);
  const model = conn.model ?? 'grok-voice-latest';
  const res = await fetch(`${nativeBase}/v1/realtime/client_secrets`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      expires_after: { seconds: 600 },
      session: {
        model,
        instructions: sessionConfig.instructions,
        voice: sessionConfig.voice,
        tools: sessionConfig.tools,
        turn_detection: sessionConfig.turn_detection,
        audio: sessionConfig.audio,
      },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const err = await res.text().catch(() => '');
    throw new Error(err || `Voice session failed (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { value: string; expires_at: number };
  return {
    clientSecret: data.value,
    expiresAt: data.expires_at,
    model,
    session: sessionConfig,
  };
}
