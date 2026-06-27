import { useState } from 'react';
import type { AdjustmentParams, AdjustmentType } from '../../engine/filters/adjustments';
import Dialog from '../../../../components/ui/Dialog';

interface Props {
  open: boolean;
  type: AdjustmentType;
  onClose: () => void;
  onApply: (type: AdjustmentType, params: AdjustmentParams, label: string) => void;
}

const TITLES: Record<AdjustmentType, string> = {
  'brightness-contrast': 'Brightness / Contrast',
  'hue-saturation': 'Hue / Saturation',
  levels: 'Levels',
  curves: 'Curves',
  'auto-level': 'Auto Level',
  'black-white': 'Black & White',
  sepia: 'Sepia',
  invert: 'Invert',
  posterize: 'Posterize',
};

export default function AdjustmentDialog({ open, type, onClose, onApply }: Props) {
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [hue, setHue] = useState(0);
  const [saturation, setSaturation] = useState(0);
  const [lightness, setLightness] = useState(0);
  const [posterizeLevels, setPosterizeLevels] = useState(8);
  const [inBlack, setInBlack] = useState(0);
  const [inWhite, setInWhite] = useState(255);
  const [gamma, setGamma] = useState(1);

  const handleApply = () => {
    switch (type) {
      case 'brightness-contrast':
        onApply(type, { brightness, contrast }, TITLES[type]);
        break;
      case 'hue-saturation':
        onApply(type, { hue, saturation, lightness }, TITLES[type]);
        break;
      case 'levels':
        onApply(type, { inBlack, inWhite, gamma }, TITLES[type]);
        break;
      case 'posterize':
        onApply(type, { posterizeLevels }, TITLES[type]);
        break;
      case 'auto-level':
      case 'black-white':
      case 'sepia':
      case 'invert':
        onApply(type, {}, TITLES[type]);
        break;
      case 'curves':
        onApply(type, {}, TITLES[type]);
        break;
    }
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={TITLES[type]}
      className="editor-dialog-root"
      panelClassName="editor-dialog-panel"
    >
      <div className="editor-dialog-form">
        {type === 'brightness-contrast' && (
          <>
            <label className="editor-dialog-slider">
              Brightness
              <input type="range" min={-100} max={100} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} />
              <span>{brightness}</span>
            </label>
            <label className="editor-dialog-slider">
              Contrast
              <input type="range" min={-100} max={100} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} />
              <span>{contrast}</span>
            </label>
          </>
        )}
        {type === 'hue-saturation' && (
          <>
            <label className="editor-dialog-slider">
              Hue
              <input type="range" min={-180} max={180} value={hue} onChange={(e) => setHue(Number(e.target.value))} />
              <span>{hue}</span>
            </label>
            <label className="editor-dialog-slider">
              Saturation
              <input type="range" min={-100} max={100} value={saturation} onChange={(e) => setSaturation(Number(e.target.value))} />
              <span>{saturation}</span>
            </label>
            <label className="editor-dialog-slider">
              Lightness
              <input type="range" min={-100} max={100} value={lightness} onChange={(e) => setLightness(Number(e.target.value))} />
              <span>{lightness}</span>
            </label>
          </>
        )}
        {type === 'levels' && (
          <>
            <label className="editor-dialog-slider">
              Input black
              <input type="range" min={0} max={255} value={inBlack} onChange={(e) => setInBlack(Number(e.target.value))} />
              <span>{inBlack}</span>
            </label>
            <label className="editor-dialog-slider">
              Input white
              <input type="range" min={0} max={255} value={inWhite} onChange={(e) => setInWhite(Number(e.target.value))} />
              <span>{inWhite}</span>
            </label>
            <label className="editor-dialog-slider">
              Gamma
              <input type="range" min={10} max={300} value={gamma * 100} onChange={(e) => setGamma(Number(e.target.value) / 100)} />
              <span>{gamma.toFixed(2)}</span>
            </label>
          </>
        )}
        {type === 'posterize' && (
          <label className="editor-dialog-slider">
            Levels
            <input type="range" min={2} max={32} value={posterizeLevels} onChange={(e) => setPosterizeLevels(Number(e.target.value))} />
            <span>{posterizeLevels}</span>
          </label>
        )}
        {(type === 'auto-level' || type === 'black-white' || type === 'sepia' || type === 'invert') && (
          <p className="editor-dialog-hint">This adjustment will be applied to the active layer.</p>
        )}
        {type === 'curves' && (
          <p className="editor-dialog-hint">Curves uses default S-curve adjustment on the active layer.</p>
        )}
        <div className="editor-dialog-actions">
          <button type="button" className="button-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="button-primary" onClick={handleApply}>
            Apply
          </button>
        </div>
      </div>
    </Dialog>
  );
}
