import type { AiCapabilityStatus, AiSettings } from '../../../../shared/types';
import type { AiSettingsSectionId } from '../../../../shared/aiCapabilities';
import { useSettingsSectionActions } from '../settings/SettingsSectionContext';
import { providerLabel, statusPill } from './aiSettingsHelpers';

interface Props {
  capabilityStatus: AiCapabilityStatus | null;
  onNavigate?: (section: AiSettingsSectionId) => void;
  onScrollTo?: (section: AiSettingsSectionId) => void;
  draft: AiSettings;
  settings: AiSettings;
  saving: boolean;
  onSharedKeyChange: (key: string) => void;
  onSharedKeyBlur: () => void;
}

const OVERVIEW_TILES: {
  section: AiSettingsSectionId;
  capability: keyof AiCapabilityStatus;
  title: string;
}[] = [
  { section: 'captions', capability: 'visionCaptions', title: 'Captions' },
  { section: 'assistant', capability: 'libraryAssistantChat', title: 'Assistant' },
  { section: 'assistant', capability: 'imageGeneration', title: 'Image gen' },
  { section: 'assistant', capability: 'videoGeneration', title: 'Video gen' },
  { section: 'assistant', capability: 'tts', title: 'TTS' },
  { section: 'assistant', capability: 'voiceRealtime', title: 'Voice' },
];

export default function AiSettingsOverview({
  capabilityStatus,
  onNavigate,
  onScrollTo,
  draft,
  settings,
  saving,
  onSharedKeyChange,
  onSharedKeyBlur,
}: Props) {
  const sectionActions = useSettingsSectionActions();
  const goTo = (id: AiSettingsSectionId) => {
    if (sectionActions) {
      sectionActions.setActiveSection(id);
      sectionActions.scrollToSection(id);
      return;
    }
    onNavigate?.(id);
    onScrollTo?.(id);
  };

  return (
    <section id="ai-settings-overview" aria-labelledby="ai-settings-overview-title">
      <h3 id="ai-settings-overview-title" className="settings-section-title">
        Overview
      </h3>
      <p className="settings-section-desc">
        AI settings are organized by capability. Your existing configuration was preserved on upgrade.
      </p>

      <div className="ai-overview-grid" aria-live="polite">
        {OVERVIEW_TILES.map((tile) => {
          const entry = capabilityStatus?.[tile.capability];
          const pill = statusPill(entry);
          const subtitle = entry?.enabled
            ? entry.available
              ? providerLabel(entry.provider)
              : pill.label.replace(/^[●○⚠✕]\s*/, '')
            : 'Off';
          return (
            <button
              key={tile.capability}
              type="button"
              className="ai-overview-tile"
              onClick={() => goTo(tile.section)}
            >
              <p className="ai-overview-tile-title">{tile.title}</p>
              <p className="ai-overview-tile-status">{subtitle}</p>
            </button>
          );
        })}
      </div>

      <div className="ai-provider-panel" style={{ marginTop: 'var(--space-4)' }}>
        <label className="metadata-field">
          <span>Shared API key</span>
          <input
            type="password"
            value={draft.remoteLlmApiKey ?? ''}
            placeholder={draft.hasRemoteLlmApiKey ? '••••••••' : undefined}
            disabled={saving}
            onChange={(e) => onSharedKeyChange(e.target.value)}
            onBlur={onSharedKeyBlur}
          />
          <span className="metadata-hint">
            Used by modalities with &quot;Use shared API key&quot; enabled. Rotate here once.
          </span>
        </label>
      </div>
    </section>
  );
}
