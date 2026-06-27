export const SETTINGS_PAGE_SCROLL_SELECTOR = '.settings-page-scroll';

const SCROLLABLE_OVERFLOW = new Set(['auto', 'scroll', 'overlay']);

/** Nearest ancestor that actually scrolls settings section content. */
export function findSettingsScrollContainer(anchor: HTMLElement | null): HTMLElement | null {
  if (!anchor) return null;

  const preferred = anchor.closest(SETTINGS_PAGE_SCROLL_SELECTOR);
  if (preferred instanceof HTMLElement) return preferred;

  let node: HTMLElement | null = anchor.parentElement;
  while (node) {
    const { overflowY } = getComputedStyle(node);
    if (SCROLLABLE_OVERFLOW.has(overflowY)) return node;
    node = node.parentElement;
  }

  return anchor;
}

export const SETTINGS_SECTION_SCROLL_OFFSET = 12;

export function scrollOffsetForSection(
  sectionEl: HTMLElement,
  container: HTMLElement,
  offset = SETTINGS_SECTION_SCROLL_OFFSET,
): number {
  const top =
    sectionEl.getBoundingClientRect().top -
    container.getBoundingClientRect().top +
    container.scrollTop;
  return Math.max(0, top - offset);
}
