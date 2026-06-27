import { useState } from 'react';
import { EFFECT_CATALOG, type EffectParams, type EffectType } from '../../engine/filters/effects';
import Dialog from '../../../../components/ui/Dialog';

interface Props {
  open: boolean;
  effectType: EffectType | null;
  onClose: () => void;
  onApply: (type: EffectType, params: EffectParams, label: string) => void;
}

function paramLabel(key: string): string {
  return key.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase());
}

export default function EffectParamsDialog({ open, effectType, onClose, onApply }: Props) {
  const entry = EFFECT_CATALOG.find((e) => e.type === effectType);
  const [params, setParams] = useState<EffectParams>(entry?.defaults ?? {});

  if (!entry) return null;

  const keys = Object.keys(entry.defaults) as (keyof EffectParams)[];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={entry.label}
      className="editor-dialog-root"
      panelClassName="editor-dialog-panel"
    >
      <div className="editor-dialog-form">
        {keys.length === 0 ? (
          <p className="editor-dialog-hint">Apply {entry.label} with default settings.</p>
        ) : (
          keys.map((key) => (
            <label key={key} className="editor-dialog-slider">
              {paramLabel(String(key))}
              <input
                type="range"
                min={1}
                max={key === 'angle' ? 360 : key === 'intensity' ? 64 : 20}
                value={Number(params[key] ?? entry.defaults[key] ?? 1)}
                onChange={(e) => setParams((p) => ({ ...p, [key]: Number(e.target.value) }))}
              />
              <span>{params[key] ?? entry.defaults[key]}</span>
            </label>
          ))
        )}
        <div className="editor-dialog-actions">
          <button type="button" className="button-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="button-primary"
            onClick={() => {
              onApply(entry.type, params, entry.label);
              onClose();
            }}
          >
            Apply
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function EffectsList({
  onSelect,
}: {
  onSelect: (type: EffectType) => void;
}) {
  const categories = [...new Set(EFFECT_CATALOG.map((e) => e.category))];
  return (
    <div className="editor-effects-list">
      {categories.map((cat) => (
        <div key={cat} className="editor-effects-category">
          <h3>{cat}</h3>
          {EFFECT_CATALOG.filter((e) => e.category === cat).map((e) => (
            <button key={e.type} type="button" className="editor-effects-item" onClick={() => onSelect(e.type)}>
              {e.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
