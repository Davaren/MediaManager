/** Skip global shortcuts while the user is typing or a modal dialog has focus. */
export function shouldIgnoreAppShortcuts(e: KeyboardEvent): boolean {
  const target = e.target;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return !!target.closest('[role="dialog"]');
}
