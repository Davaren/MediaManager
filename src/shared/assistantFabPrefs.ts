const STORAGE_KEY = 'assistantFabPosition';

export interface AssistantFabPosition {
  x: number;
  y: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function loadAssistantFabPosition(): AssistantFabPosition | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const data = JSON.parse(saved) as Partial<AssistantFabPosition>;
    if (typeof data.x !== 'number' || typeof data.y !== 'number') return null;
    if (!Number.isFinite(data.x) || !Number.isFinite(data.y)) return null;
    return { x: data.x, y: data.y };
  } catch {
    return null;
  }
}

export function saveAssistantFabPosition(position: AssistantFabPosition): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(position));
  } catch {
    /* ignore */
  }
}

export function clampAssistantFabPosition(
  position: AssistantFabPosition,
  fabSize = 52,
  margin = 12,
): AssistantFabPosition {
  const viewport = window.visualViewport ?? window;
  const maxX = viewport.width - fabSize - margin;
  const maxY = viewport.height - fabSize - margin;
  return {
    x: clamp(position.x, margin, Math.max(margin, maxX)),
    y: clamp(position.y, margin, Math.max(margin, maxY)),
  };
}
