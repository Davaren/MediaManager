import type { AiProviderConnection } from '../../../../src/shared/aiProviders';
import { resolveGenerationTimeoutMs } from '../../../../src/shared/aiProviders';
import type { AiSettings } from '../../../../src/shared/types';

export async function generateOpenAiCompatibleImage(
  prompt: string,
  conn: AiProviderConnection,
  settings: AiSettings,
): Promise<{ url: string } | null> {
  const baseUrl = (conn.baseUrl ?? settings.remoteLlmBaseUrl).replace(/\/$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const apiKey = conn.apiKey ?? settings.remoteLlmApiKey;
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(`${baseUrl}/images/generations`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: conn.model ?? 'dall-e-3',
      prompt,
      n: 1,
      size: '1024x1024',
    }),
    signal: AbortSignal.timeout(resolveGenerationTimeoutMs(conn, 'image')),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { data?: { url?: string }[] };
  const url = data.data?.[0]?.url;
  return url ? { url } : null;
}
