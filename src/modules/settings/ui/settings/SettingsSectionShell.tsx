import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import SettingsSectionNav, { type SettingsNavSection } from './SettingsSectionNav';
import { SettingsSectionActionsProvider } from './SettingsSectionContext';
import {
  findSettingsScrollContainer,
  scrollOffsetForSection,
} from './settingsScrollContainer';

export { SETTINGS_PAGE_SCROLL_SELECTOR } from './settingsScrollContainer';

export type SettingsScrollPersistence = {
  write: (scrollTop: number, scrollHeight: number) => void;
  restore: (container: HTMLElement) => void;
  beginProgrammatic: (scrollTop: number, scrollHeight: number) => void;
};

interface Props {
  ariaLabel: string;
  navLabel: string;
  sections: readonly SettingsNavSection[];
  idPrefix: string;
  scrollCache: SettingsScrollPersistence;
  active: boolean;
  initialSection?: string;
  header?: ReactNode;
  children: ReactNode;
}

function findSectionElement(
  shell: HTMLElement | null,
  idPrefix: string,
  id: string,
): HTMLElement | null {
  const sectionId = `${idPrefix}-${id}`;
  return (
    shell?.querySelector<HTMLElement>(`:scope [id="${sectionId}"]`) ??
    document.getElementById(sectionId)
  );
}

export default function SettingsSectionShell({
  ariaLabel,
  navLabel,
  sections,
  idPrefix,
  scrollCache,
  active,
  initialSection,
  header,
  children,
}: Props) {
  const [activeSection, setActiveSection] = useState(initialSection ?? sections[0]?.id ?? '');
  const mainRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLElement | null>(null);
  const activeSectionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollToSection = useCallback(
    (id: string) => {
      const attempt = (triesLeft: number) => {
        const shell = shellRef.current ?? mainRef.current?.closest('.settings-section-shell');
        const container = findSettingsScrollContainer(mainRef.current);
        const el = findSectionElement(shell instanceof HTMLElement ? shell : null, idPrefix, id);
        if (!container || !el) {
          if (triesLeft > 0) requestAnimationFrame(() => attempt(triesLeft - 1));
          return;
        }

        const targetTop = scrollOffsetForSection(el, container);
        scrollCache.beginProgrammatic(targetTop, container.scrollHeight);
        container.scrollTo({ top: targetTop, behavior: 'smooth' });
      };

      requestAnimationFrame(() => attempt(4));
    },
    [idPrefix, scrollCache],
  );

  useEffect(() => {
    if (!active) return;
    const container = findSettingsScrollContainer(mainRef.current);
    if (!container) return;

    shellRef.current = mainRef.current?.closest('.settings-section-shell') ?? null;

    scrollCache.restore(container);

    let sectionObserver: IntersectionObserver | null = null;

    const onScroll = () => {
      scrollCache.write(container.scrollTop, container.scrollHeight);
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    const attachSectionObserver = () => {
      sectionObserver?.disconnect();
      sectionObserver = null;
      if (container.clientHeight === 0) return;

      const shell = shellRef.current;
      const sectionElements = sections
        .map((s) => findSectionElement(shell, idPrefix, s.id))
        .filter((el): el is HTMLElement => el != null);
      if (sectionElements.length === 0) return;

      sectionObserver = new IntersectionObserver(
        (entries) => {
          const visible = entries
            .filter((e) => e.isIntersecting)
            .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
          if (!visible?.target.id) return;
          const sectionId = visible.target.id.replace(`${idPrefix}-`, '');
          if (activeSectionTimerRef.current) clearTimeout(activeSectionTimerRef.current);
          activeSectionTimerRef.current = setTimeout(() => {
            setActiveSection(sectionId);
          }, 120);
        },
        { root: container, rootMargin: '-10% 0px -55% 0px', threshold: [0, 0.15, 0.4] },
      );

      for (const el of sectionElements) sectionObserver.observe(el);
    };

    attachSectionObserver();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            scrollCache.restore(container);
            attachSectionObserver();
          })
        : null;
    resizeObserver?.observe(container);

    return () => {
      container.removeEventListener('scroll', onScroll);
      resizeObserver?.disconnect();
      sectionObserver?.disconnect();
      if (activeSectionTimerRef.current) clearTimeout(activeSectionTimerRef.current);
    };
  }, [active, idPrefix, scrollCache, sections]);

  const sectionActions = {
    activeSection,
    setActiveSection,
    scrollToSection,
  };

  return (
    <section className="settings-section-shell" aria-label={ariaLabel}>
      <div className="settings-section-nav-chips-wrap">
        <SettingsSectionNav
          variant="chips"
          sections={sections}
          active={activeSection}
          onSelect={setActiveSection}
          onScrollTo={scrollToSection}
          idPrefix={idPrefix}
          navLabel={navLabel}
        />
      </div>

      <div className="settings-section-layout">
        <aside className="settings-section-nav-aside">
          <SettingsSectionNav
            variant="sidebar"
            sections={sections}
            active={activeSection}
            onSelect={setActiveSection}
            onScrollTo={scrollToSection}
            idPrefix={idPrefix}
            navLabel={navLabel}
          />
        </aside>

        <div className="settings-section-main" ref={mainRef}>
          {header}
          <SettingsSectionActionsProvider value={sectionActions}>
            {children}
          </SettingsSectionActionsProvider>
        </div>
      </div>
    </section>
  );
}
