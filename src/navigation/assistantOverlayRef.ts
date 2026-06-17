interface AssistantOverlayHandlers {
  open: () => void;
  close: () => void;
  toggle: () => void;
  isOpen: () => boolean;
}

const handlersRef: { current: AssistantOverlayHandlers | null } = { current: null };

export function registerAssistantOverlay(handlers: AssistantOverlayHandlers): void {
  handlersRef.current = handlers;
}

export function unregisterAssistantOverlay(): void {
  handlersRef.current = null;
}

export function openAssistantOverlay(): void {
  handlersRef.current?.open();
}

export function closeAssistantOverlay(): void {
  handlersRef.current?.close();
}

export function toggleAssistantOverlay(): void {
  handlersRef.current?.toggle();
}

export function isAssistantOverlayOpen(): boolean {
  return handlersRef.current?.isOpen() ?? false;
}
