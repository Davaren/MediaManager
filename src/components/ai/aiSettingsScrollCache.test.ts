import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  beginAiSettingsProgrammaticScroll,
  restoreAiSettingsScroll,
  writeAiSettingsScroll,
} from './aiSettingsScrollCache';

describe('aiSettingsScrollCache', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    writeAiSettingsScroll(0, 0);
  });

  afterEach(() => {
    vi.advanceTimersByTime(2000);
    vi.useRealTimers();
  });

  it('restores scroll when content layout shifts upward unexpectedly', () => {
    writeAiSettingsScroll(400, 1000);
    const container = document.createElement('div');
    Object.defineProperty(container, 'scrollHeight', { value: 1200, configurable: true });
    container.scrollTop = 200;

    restoreAiSettingsScroll(container);

    expect(container.scrollTop).toBe(600);
  });

  it('does not restore during programmatic section navigation', () => {
    writeAiSettingsScroll(800, 1000);
    beginAiSettingsProgrammaticScroll(0, 1000);

    const container = document.createElement('div');
    Object.defineProperty(container, 'scrollHeight', { value: 1000, configurable: true });
    container.scrollTop = 120;

    restoreAiSettingsScroll(container);

    expect(container.scrollTop).toBe(120);
  });
});
