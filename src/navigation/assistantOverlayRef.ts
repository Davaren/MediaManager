interface AssistantOverlayHandlers {
  open: () => void;
  close: () => void;
  toggle: () => void;
  isOpen: () => boolean;
  canOpen?: () => boolean;
}

const handlersRef: { current: AssistantOverlayHandlers | null } = { current: null };

function canOpenAssistant(): boolean {
  return handlersRef.current?.canOpen?.() !== false;
}

export function registerAssistantOverlay(handlers: AssistantOverlayHandlers): void {
  handlersRef.current = handlers;
}

export function unregisterAssistantOverlay(): void {
  handlersRef.current = null;
}

export function openAssistantOverlay(): void {
  if (!canOpenAssistant()) return;
  handlersRef.current?.open();
}

export function closeAssistantOverlay(): void {
  handlersRef.current?.close();
}

export function toggleAssistantOverlay(): void {
  if (!handlersRef.current) return;
  if (handlersRef.current.isOpen()) {
    handlersRef.current.close();
    return;
  }
  if (!canOpenAssistant()) return;
  handlersRef.current.open();
}

export function isAssistantOverlayOpen(): boolean {
  return handlersRef.current?.isOpen() ?? false;
}
