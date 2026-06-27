import { describe, expect, it } from 'vitest';
import {
  findSettingsScrollContainer,
  scrollOffsetForSection,
} from './settingsScrollContainer';

describe('findSettingsScrollContainer', () => {
  it('prefers .settings-page-scroll ancestor', () => {
    const scroll = document.createElement('div');
    scroll.className = 'settings-page-scroll';
    const main = document.createElement('div');
    main.className = 'settings-section-main';
    scroll.append(main);
    document.body.append(scroll);

    expect(findSettingsScrollContainer(main)).toBe(scroll);
    scroll.remove();
  });

  it('walks up to the nearest overflow:auto parent', () => {
    const scroll = document.createElement('div');
    Object.defineProperty(scroll, 'parentElement', { value: document.body, configurable: true });
    const main = document.createElement('div');
    main.className = 'settings-section-main';
    scroll.append(main);
    document.body.append(scroll);

    const original = window.getComputedStyle;
    window.getComputedStyle = (el: Element) => {
      if (el === scroll) {
        return { overflowY: 'auto' } as CSSStyleDeclaration;
      }
      return original(el);
    };

    try {
      expect(findSettingsScrollContainer(main)).toBe(scroll);
    } finally {
      window.getComputedStyle = original;
      scroll.remove();
    }
  });
});

describe('scrollOffsetForSection', () => {
  it('computes target offset inside the scroll container', () => {
    const container = document.createElement('div');
    const section = document.createElement('section');
    section.id = 'general-settings-library';
    container.append(section);
    document.body.append(container);

    Object.defineProperty(container, 'scrollTop', { value: 100, writable: true, configurable: true });
    container.getBoundingClientRect = () =>
      ({ top: 0, left: 0, right: 0, bottom: 400, width: 0, height: 400 }) as DOMRect;
    section.getBoundingClientRect = () =>
      ({ top: 250, left: 0, right: 0, bottom: 300, width: 0, height: 50 }) as DOMRect;

    expect(scrollOffsetForSection(section, container, 12)).toBe(338);

    container.remove();
  });
});
