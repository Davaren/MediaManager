import { describe, expect, it } from 'vitest';
import { restoreSettingsScroll, writeSettingsScroll } from './settingsScrollCache';

describe('settingsScrollCache', () => {
  it('restores scroll when content layout shifts', () => {
    writeSettingsScroll('general', 400, 1000);
    const container = document.createElement('div');
    Object.defineProperty(container, 'scrollHeight', { value: 1200, configurable: true });
    container.scrollTop = 200;

    restoreSettingsScroll('general', container);

    expect(container.scrollTop).toBe(600);
  });

  it('keeps separate scroll positions per section', () => {
    writeSettingsScroll('general', 300, 1000);
    writeSettingsScroll('debug', 800, 1000);

    const container = document.createElement('div');
    Object.defineProperty(container, 'scrollHeight', { value: 1000, configurable: true });
    container.scrollTop = 0;

    restoreSettingsScroll('debug', container);

    expect(container.scrollTop).toBe(800);
  });
});
