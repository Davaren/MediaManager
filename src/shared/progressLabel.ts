export interface ProgressCounts {
  done: number;
  total: number;
}

export function resolveProgressCounts(input: {
  done?: number;
  total?: number;
  workDone?: number;
  workTotal?: number;
} | null | undefined): ProgressCounts | null {
  if (!input) return null;
  const total = input.total ?? 0;
  if (total > 0) {
    return { done: input.done ?? 0, total };
  }
  const workTotal = input.workTotal ?? 0;
  if (workTotal > 0) {
    return { done: input.workDone ?? 0, total: workTotal };
  }
  return null;
}

export function formatProgressCount(
  done: number,
  total?: number,
  fallback = 'Working…',
): string {
  if (total != null && total > 0) return `${done} / ${total}`;
  return fallback;
}

export function hasProgressCounts(
  progress:
    | {
        done?: number;
        total?: number;
        workDone?: number;
        workTotal?: number;
      }
    | null
    | undefined,
): boolean {
  return resolveProgressCounts(progress) !== null;
}

export function formatTaskProgressLabel(
  progress:
    | {
        done?: number;
        total?: number;
        workDone?: number;
        workTotal?: number;
        label?: string;
      }
    | null
    | undefined,
  fallback = 'Working…',
): string {
  const counts = resolveProgressCounts(progress);
  if (counts) return formatProgressCount(counts.done, counts.total);
  if (progress?.label) return progress.label;
  return fallback;
}

export function progressPercent(
  progress:
    | {
        done?: number;
        total?: number;
        workDone?: number;
        workTotal?: number;
      }
    | null
    | undefined,
  completed = false,
): number {
  const counts = resolveProgressCounts(progress);
  if (counts) return Math.round((counts.done / counts.total) * 100);
  return completed ? 100 : 0;
}
