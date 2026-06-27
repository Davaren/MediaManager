/** Persists General/Debug settings scroll when switching top-level settings tabs. */
type SectionKey = 'general' | 'debug';

const caches: Record<SectionKey, { scrollTop: number; scrollHeight: number }> = {
  general: { scrollTop: 0, scrollHeight: 0 },
  debug: { scrollTop: 0, scrollHeight: 0 },
};

const suppressRestoreUntil: Record<SectionKey, number> = {
  general: 0,
  debug: 0,
};

export function writeSettingsScroll(
  section: SectionKey,
  scrollTop: number,
  scrollHeight: number,
): void {
  caches[section].scrollTop = scrollTop;
  caches[section].scrollHeight = scrollHeight;
}

export function beginSettingsProgrammaticScroll(
  section: SectionKey,
  scrollTop: number,
  scrollHeight: number,
): void {
  writeSettingsScroll(section, scrollTop, scrollHeight);
    suppressRestoreUntil[section] = Date.now() + 1500;
}

export function restoreSettingsScroll(section: SectionKey, container: HTMLElement): void {
  if (Date.now() < suppressRestoreUntil[section]) return;

  const { scrollTop: savedTop, scrollHeight: savedHeight } = caches[section];
  if (savedTop <= 0) return;

  const heightDelta = savedHeight > 0 ? container.scrollHeight - savedHeight : 0;
  const targetTop = Math.max(0, savedTop + heightDelta);

  if (Math.abs(container.scrollTop - targetTop) > 2) {
    container.scrollTop = targetTop;
  }

  caches[section].scrollTop = container.scrollTop;
  caches[section].scrollHeight = container.scrollHeight;
}

export function settingsScrollPersistence(section: SectionKey) {
  return {
    write: (scrollTop: number, scrollHeight: number) =>
      writeSettingsScroll(section, scrollTop, scrollHeight),
    restore: (container: HTMLElement) => restoreSettingsScroll(section, container),
    beginProgrammatic: (scrollTop: number, scrollHeight: number) =>
      beginSettingsProgrammaticScroll(section, scrollTop, scrollHeight),
  };
}
