export async function checkComfyuiHealth(baseUrl: string): Promise<{ available: boolean; error?: string }> {
  const url = baseUrl.replace(/\/$/, '');
  try {
    const res = await fetch(`${url}/system_stats`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) {
      return { available: false, error: `ComfyUI returned HTTP ${res.status}` };
    }
    return { available: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { available: false, error: `ComfyUI not reachable at ${url}: ${msg}` };
  }
}
