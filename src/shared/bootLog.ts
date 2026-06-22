export type BootMarkDetail = Record<string, unknown> | string;

export interface BootMark {
  label: string;
  elapsed: number;
  delta: number;
  at: number;
  detail?: BootMarkDetail;
}

const bootOrigin = Date.now();
let lastMarkMs = bootOrigin;
const marks: BootMark[] = [];

export function isBootLogEnabled(): boolean {
  if (typeof process !== 'undefined' && process.env?.MEDIA_MANAGER_BOOT_LOG === '1') {
    return true;
  }
  try {
    if (import.meta.env?.DEV) return true;
  } catch {
    // import.meta unavailable in some Node contexts
  }
  return false;
}

function formatDetail(detail?: BootMarkDetail): string {
  if (detail === undefined) return '';
  if (typeof detail === 'string') return ` ${detail}`;
  try {
    return ` ${JSON.stringify(detail)}`;
  } catch {
    return ' [detail]';
  }
}

export function bootMark(label: string, detail?: BootMarkDetail): void {
  if (!isBootLogEnabled()) return;
  const now = Date.now();
  const elapsed = now - bootOrigin;
  const delta = now - lastMarkMs;
  lastMarkMs = now;
  marks.push({ label, elapsed, delta, at: now, detail });
  console.log(`[boot] ${label} +${elapsed}ms (Δ${delta}ms)${formatDetail(detail)}`);
}

export function bootSummary(phase: string): void {
  if (!isBootLogEnabled() || marks.length === 0) return;
  const maxLabelLen = Math.max(...marks.map((m) => m.label.length), 5);
  console.log(`[boot] ── ${phase} summary ──`);
  for (const m of marks) {
    const pad = m.label.padEnd(maxLabelLen);
    console.log(
      `[boot]   ${pad}  +${String(m.elapsed).padStart(6)}ms  Δ${String(m.delta).padStart(6)}ms${formatDetail(m.detail)}`,
    );
  }
}

export async function bootTimed<T>(
  label: string,
  fn: () => Promise<T>,
  detail?: BootMarkDetail,
): Promise<T> {
  bootMark(`${label}:start`, detail);
  try {
    return await fn();
  } finally {
    bootMark(`${label}:done`);
  }
}

export function bootTimedSync<T>(label: string, fn: () => T, detail?: BootMarkDetail): T {
  bootMark(`${label}:start`, detail);
  try {
    return fn();
  } finally {
    bootMark(`${label}:done`);
  }
}

export function getBootMarks(): readonly BootMark[] {
  return marks;
}

/** @internal test helper */
export function resetBootLogForTests(): void {
  marks.length = 0;
  lastMarkMs = Date.now();
}
