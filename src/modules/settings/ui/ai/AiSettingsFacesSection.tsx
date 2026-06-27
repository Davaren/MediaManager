import type { AiSettings, VideoFaceMode } from '../../../../shared/types';
import {
  DEFAULT_CLUSTER_THRESHOLD,
  DEFAULT_FACE_MATCH_MIN_MARGIN,
  DEFAULT_FACE_MATCH_MIN_SCORE,
} from '../../../../shared/types';
import SegmentedControl from '../../../../components/ui/SegmentedControl';
import { likenessSettingsPatch, type LikenessValues } from '../../../../shared/likenessPresets';
import {
  autoAssignSettingsPatch,
  type AutoAssignValues,
} from '../../../../shared/autoAssignPresets';
import AutoAssignPresetControl, { autoAssignStateFromSettings } from '../../../../components/AutoAssignPresetControl';
import LikenessPresetControl, { likenessStateFromSettings } from '../../../../components/LikenessPresetControl';
import { patchCapability } from './aiSettingsHelpers';

interface Props {
  draft: AiSettings;
  settings: AiSettings;
  saving: boolean;
  save: (partial: Partial<AiSettings>) => Promise<void>;
  setDraft: React.Dispatch<React.SetStateAction<AiSettings>>;
  reembedding: boolean;
  reembedMessage: string | null;
  onReembed: () => void;
}

export default function AiSettingsFacesSection({
  draft,
  settings,
  saving,
  save,
  setDraft,
  reembedding,
  reembedMessage,
  onReembed,
}: Props) {
  return (
    <section id="ai-settings-faces" aria-labelledby="ai-settings-faces-title">
      <h3 id="ai-settings-faces-title" className="settings-section-title">
        Face matching
      </h3>

      <LikenessPresetControl
        preset={draft.likenessPreset ?? likenessStateFromSettings(draft).preset}
        values={{
          faceClusterThreshold: draft.faceClusterThreshold ?? DEFAULT_CLUSTER_THRESHOLD,
          faceMatchMinScore: draft.faceMatchMinScore ?? DEFAULT_FACE_MATCH_MIN_SCORE,
          faceMatchMinMargin: draft.faceMatchMinMargin ?? DEFAULT_FACE_MATCH_MIN_MARGIN,
        }}
        disabled={saving}
        onPresetChange={(preset, values) => {
          void save(likenessSettingsPatch(preset, values));
          setDraft((d) => ({ ...d, ...likenessSettingsPatch(preset, values) }));
        }}
        onValuesChange={(values: LikenessValues) => {
          const patch = likenessSettingsPatch('custom', values);
          setDraft((d) => ({ ...d, ...patch }));
        }}
        onValuesBlur={() => {
          if ((draft.likenessPreset ?? 'custom') !== 'custom') return;
          const saved = likenessStateFromSettings(settings);
          const current = likenessStateFromSettings(draft);
          if (
            current.values.faceClusterThreshold !== saved.values.faceClusterThreshold ||
            current.values.faceMatchMinScore !== saved.values.faceMatchMinScore ||
            current.values.faceMatchMinMargin !== saved.values.faceMatchMinMargin
          ) {
            void save(likenessSettingsPatch('custom', current.values));
          }
        }}
      />

      <div className="ai-capability-card" style={{ marginTop: 'var(--space-4)' }}>
        <div className="ai-capability-card-body">
          <div className="settings-field-group">
            <span className="settings-field-label">Video face detection</span>
            <p className="settings-section-desc">
              Map people in videos by analyzing poster frames or multiple samples across the clip.
            </p>
            <SegmentedControl<VideoFaceMode>
              aria-label="Video face detection"
              value={draft.videoFaceMode ?? 'poster'}
              options={[
                { value: 'off', label: 'Off' },
                { value: 'poster', label: 'Poster frame' },
                { value: 'multi_sample', label: 'Multi-sample' },
              ]}
              onChange={(value) => {
                void save({ videoFaceMode: value });
                setDraft((d) => ({ ...d, videoFaceMode: value }));
              }}
            />
          </div>
        </div>
      </div>

      <div className="ai-capability-card" style={{ marginTop: 'var(--space-4)' }}>
        <div className="ai-capability-card-body">
          <label className="wizard-check">
            <input
              type="checkbox"
              checked={draft.faceAutoAssignEnabled ?? false}
              disabled={saving}
              onChange={(e) => {
                const patch = patchCapability(draft, 'faceAutoAssign', e.target.checked);
                patch.faceAutoAssignEnabled = e.target.checked;
                void save(patch);
                setDraft((d) => ({ ...d, ...patch }));
              }}
            />
            Auto-assign known people during analysis
          </label>

          {(draft.faceAutoAssignEnabled ?? false) && (
            <div className="settings-field-group">
              <AutoAssignPresetControl
                preset={draft.faceAutoAssignPreset ?? autoAssignStateFromSettings(draft).preset}
                values={autoAssignStateFromSettings(draft).values}
                disabled={saving}
                useSliders={false}
                onPresetChange={(preset, values) => {
                  void save(autoAssignSettingsPatch(preset, values));
                  setDraft((d) => ({ ...d, ...autoAssignSettingsPatch(preset, values) }));
                }}
                onValuesChange={(values: AutoAssignValues) => {
                  const patch = autoAssignSettingsPatch('custom', values);
                  setDraft((d) => ({ ...d, ...patch }));
                }}
                onValuesBlur={() => {
                  if ((draft.faceAutoAssignPreset ?? 'custom') !== 'custom') return;
                  const saved = autoAssignStateFromSettings(settings);
                  const current = autoAssignStateFromSettings(draft);
                  if (
                    current.values.faceAutoAssignMinScore !== saved.values.faceAutoAssignMinScore ||
                    current.values.faceAutoAssignMinMargin !== saved.values.faceAutoAssignMinMargin
                  ) {
                    void save(autoAssignSettingsPatch('custom', current.values));
                  }
                }}
              />
            </div>
          )}

          <label className="wizard-check">
            <input
              type="checkbox"
              checked={draft.facePlaceholderAutoCreate ?? false}
              disabled={saving}
              onChange={(e) => {
                const patch = patchCapability(draft, 'facePlaceholderCreate', e.target.checked);
                patch.facePlaceholderAutoCreate = e.target.checked;
                void save(patch);
                setDraft((d) => ({ ...d, ...patch }));
              }}
            />
            Auto-create placeholder people for unmatched face clusters
          </label>

          <button
            type="button"
            className="button-secondary"
            disabled={reembedding || saving}
            onClick={onReembed}
          >
            {reembedding ? 'Re-embedding faces…' : 'Re-embed all faces'}
          </button>
          {reembedMessage && <p className="settings-section-desc">{reembedMessage}</p>}
        </div>
      </div>
    </section>
  );
}
