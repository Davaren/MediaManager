import type { AiProfileRecommendation, AiSettings } from '../../../../shared/types';

interface Props {
  draft: AiSettings;
  saving: boolean;
  save: (partial: Partial<AiSettings>) => Promise<void>;
  hardware: AiProfileRecommendation | null;
}

export default function AiSettingsPerformanceSection({
  draft,
  saving,
  save,
  hardware,
}: Props) {
  return (
    <section id="ai-settings-performance" aria-labelledby="ai-settings-performance-title">
      <h3 id="ai-settings-performance-title" className="settings-section-title">
        Performance
      </h3>
      <div className="ai-capability-card">
        <div className="ai-capability-card-body">
          <label className="metadata-field">
            <span>Analyze parallelism</span>
            <select
              value={String(
                Math.min(
                  draft.analyzeParallelism ?? hardware?.performanceLimits.analyzePhotoConcurrency ?? 1,
                  hardware?.performanceLimits.recommendedMaxAnalyzeParallelism ?? 4,
                ),
              )}
              disabled={saving}
              onChange={(e) => void save({ analyzeParallelism: Number(e.target.value) })}
            >
              {Array.from(
                { length: hardware?.performanceLimits.recommendedMaxAnalyzeParallelism ?? 4 },
                (_, i) => i + 1,
              ).map((n) => (
                <option key={n} value={n}>
                  {n} photo{n === 1 ? '' : 's'} at a time
                </option>
              ))}
            </select>
          </label>
          <label className="metadata-field ai-settings-checkbox">
            <input
              type="checkbox"
              checked={draft.debugAnalysisTiming === true}
              disabled={saving}
              onChange={(e) => void save({ debugAnalysisTiming: e.target.checked })}
            />
            <span>Log analyze step timings to server console</span>
          </label>
        </div>
      </div>
    </section>
  );
}
