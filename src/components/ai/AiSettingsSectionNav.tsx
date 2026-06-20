import { AI_SETTINGS_SECTIONS, type AiSettingsSectionId } from '../../shared/aiCapabilities';

interface Props {
  active: AiSettingsSectionId;
  onSelect: (id: AiSettingsSectionId) => void;
  onScrollTo: (id: AiSettingsSectionId) => void;
  variant: 'sidebar' | 'chips';
}

export default function AiSettingsSectionNav({
  active,
  onSelect,
  onScrollTo,
  variant,
}: Props) {
  const go = (id: AiSettingsSectionId) => {
    onSelect(id);
    onScrollTo(id);
  };

  if (variant === 'chips') {
    return (
      <div className="ai-settings-nav-chips" role="navigation" aria-label="AI settings sections">
        {AI_SETTINGS_SECTIONS.map((section) => (
          <button
            key={section.id}
            type="button"
            className={`ai-settings-nav-chip${active === section.id ? ' ai-settings-nav-chip--active' : ''}`}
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
    <nav className="ai-settings-nav" aria-label="AI settings sections">
      {AI_SETTINGS_SECTIONS.map((section) => (
        <a
          key={section.id}
          href={`#ai-settings-${section.id}`}
          className={`ai-settings-nav-link${active === section.id ? ' ai-settings-nav-link--active' : ''}`}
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
