import type { AiModality, AiProviderConnection } from '../../../../shared/aiProviders';
import { defaultGenerationTimeoutSec } from '../../../../shared/aiProviders';

interface Props {
  modality: AiModality;
  connection: AiProviderConnection;
  disabled?: boolean;
  onDraft: (connection: AiProviderConnection) => void;
  onCommit: (connection: AiProviderConnection) => void;
}

export default function GenerationTimeoutField({
  modality,
  connection,
  disabled,
  onDraft,
  onCommit,
}: Props) {
  const kind = modality === 'videoGeneration' ? 'video' : 'image';
  const defaultSec = defaultGenerationTimeoutSec(kind);
  const value = connection.generationTimeoutSec ?? '';

  return (
    <label className="metadata-field">
      <span>Generation timeout (seconds)</span>
      <input
        type="number"
        min={30}
        max={7200}
        step={30}
        value={value}
        placeholder={String(defaultSec)}
        disabled={disabled}
        onChange={(e) => {
          const raw = e.target.value.trim();
          const next = {
            ...connection,
            generationTimeoutSec: raw ? Number(raw) : undefined,
          };
          onDraft(next);
        }}
        onBlur={(e) => {
          const raw = e.target.value.trim();
          onCommit({
            ...connection,
            generationTimeoutSec: raw ? Number(raw) : undefined,
          });
        }}
      />
      <span className="metadata-hint">
        Max wait for generation to finish. Default {defaultSec}s (30s–2h). Leave blank to use the default.
      </span>
    </label>
  );
}
