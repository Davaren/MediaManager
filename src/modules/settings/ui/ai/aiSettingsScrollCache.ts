/** Persists AI settings scroll across re-renders and remounts during background work. */
const cache = { scrollTop: 0, scrollHeight: 0 };
let suppressRestoreUntil = 0;

export function readAiSettingsScroll(): number {
  return cache.scrollTop;
}

export function writeAiSettingsScroll(scrollTop: number, scrollHeight: number): void {
  cache.scrollTop = scrollTop;
  cache.scrollHeight = scrollHeight;
}

/** Marks an intentional scroll-to-section so layout restore does not fight smooth scrolling. */
export function beginAiSettingsProgrammaticScroll(scrollTop: number, scrollHeight: number): void {
  cache.scrollTop = scrollTop;
  cache.scrollHeight = scrollHeight;
  suppressRestoreUntil = Date.now() + 1500;
}

/** Restore scroll when layout or re-renders knock the container away from the saved position. */
export function restoreAiSettingsScroll(container: HTMLElement): void {
  if (Date.now() < suppressRestoreUntil) return;

  const savedTop = cache.scrollTop;
  if (savedTop <= 0) return;

  const savedHeight = cache.scrollHeight;
  const heightDelta = savedHeight > 0 ? container.scrollHeight - savedHeight : 0;
  const targetTop = Math.max(0, savedTop + heightDelta);

  if (container.scrollTop < targetTop - 2) {
    container.scrollTop = targetTop;
  }

  cache.scrollTop = container.scrollTop;
  cache.scrollHeight = container.scrollHeight;
}

export const aiSettingsScrollPersistence = {
  write: writeAiSettingsScroll,
  restore: restoreAiSettingsScroll,
  beginProgrammatic: beginAiSettingsProgrammaticScroll,
};
