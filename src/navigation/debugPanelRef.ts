interface DebugPanelHandlers {
  open: () => void;
  close: () => void;
  toggle: () => void;
  isOpen: () => boolean;
}

const handlersRef: { current: DebugPanelHandlers | null } = { current: null };

export function registerDebugPanel(handlers: DebugPanelHandlers): void {
  handlersRef.current = handlers;
}

export function unregisterDebugPanel(): void {
  handlersRef.current = null;
}

export function openDebugPanel(): void {
  handlersRef.current?.open();
}

export function closeDebugPanel(): void {
  handlersRef.current?.close();
}

export function toggleDebugPanel(): void {
  if (!handlersRef.current) return;
  if (handlersRef.current.isOpen()) {
    handlersRef.current.close();
    return;
  }
  handlersRef.current.open();
}

export function isDebugPanelOpen(): boolean {
  return handlersRef.current?.isOpen() ?? false;
}
