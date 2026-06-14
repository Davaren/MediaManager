import { BLEND_MODES } from '../../editor/blend';
import type { EditorDocument } from '../../editor/document';

interface Props {
  doc: EditorDocument;
  tick: number;
  onChange: () => void;
}

export default function LayersPanel({ doc, tick, onChange }: Props) {
  void tick;

  return (
    <>
      <div className="layers-list">
        {[...doc.layers].reverse().map((layer) => (
          <div
            key={layer.meta.id}
            className={`layer-row ${layer.meta.id === doc.activeLayerId ? 'active' : ''}`}
            onClick={() => {
              doc.setActiveLayer(layer.meta.id);
              onChange();
            }}
          >
            <button
              className="layer-vis"
              onClick={(e) => {
                e.stopPropagation();
                layer.meta.visible = !layer.meta.visible;
                onChange();
              }}
            >
              {layer.meta.visible ? '👁' : '○'}
            </button>
            <input
              className="layer-name"
              value={layer.meta.name}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                layer.meta.name = e.target.value;
                onChange();
              }}
            />
            <select
              className="layer-blend"
              value={layer.meta.blendMode}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                layer.meta.blendMode = e.target.value as typeof layer.meta.blendMode;
                onChange();
              }}
            >
              {BLEND_MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <input
              type="range"
              min={0}
              max={100}
              className="layer-opacity"
              value={Math.round(layer.meta.opacity * 100)}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                layer.meta.opacity = Number(e.target.value) / 100;
                onChange();
              }}
            />
            <button
              className="layer-delete"
              title="Delete layer"
              onClick={(e) => {
                e.stopPropagation();
                if (doc.deleteLayer(layer.meta.id)) onChange();
              }}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

export function LayersPanelActions({ doc, onChange }: Pick<Props, 'doc' | 'onChange'>) {
  return (
    <>
      <button title="Add layer" onClick={() => { doc.addLayer(); onChange(); }}>+</button>
      <button
        title="Duplicate"
        onClick={() => {
          doc.duplicateLayer(doc.activeLayerId);
          onChange();
        }}
      >
        ⧉
      </button>
      <button
        title="Merge down"
        onClick={() => {
          doc.mergeDown(doc.activeLayerId);
          onChange();
        }}
      >
        ⬇
      </button>
      <button title="Flatten" onClick={() => { doc.flatten(); onChange(); }}>▤</button>
    </>
  );
}
