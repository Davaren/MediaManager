export interface SettingsNavSection {
  id: string;
  label: string;
}

interface Props {
  sections: readonly SettingsNavSection[];
  active: string;
  onSelect: (id: string) => void;
  onScrollTo: (id: string) => void;
  variant: 'sidebar' | 'chips';
  idPrefix: string;
  navLabel: string;
}

export default function SettingsSectionNav({
  sections,
  active,
  onSelect,
  onScrollTo,
  variant,
  idPrefix,
  navLabel,
}: Props) {
  const go = (id: string) => {
    onSelect(id);
    onScrollTo(id);
  };

  if (variant === 'chips') {
    return (
      <div className="settings-section-nav-chips" role="navigation" aria-label={navLabel}>
        {sections.map((section) => (
          <button
            key={section.id}
            type="button"
            className={`settings-section-nav-chip${active === section.id ? ' settings-section-nav-chip--active' : ''}`}
            aria-current={active === section.id ? 'true' : undefined}
            onClick={() => go(section.id)}
          >
            {section.label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <nav className="settings-section-nav" aria-label={navLabel}>
      {sections.map((section) => (
        <a
          key={section.id}
          href={`#${idPrefix}-${section.id}`}
          className={`settings-section-nav-link${active === section.id ? ' settings-section-nav-link--active' : ''}`}
          aria-current={active === section.id ? 'true' : undefined}
          onClick={(e) => {
            e.preventDefault();
            go(section.id);
          }}
        >
          {section.label}
        </a>
      ))}
    </nav>
  );
}
