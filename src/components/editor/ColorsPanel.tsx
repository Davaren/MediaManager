import { DEFAULT_PALETTE, hsvToRgb, rgbaToHex, rgbToHsv, type Rgba } from '../../editor/color';

interface Props {
  primary: Rgba;
  secondary: Rgba;
  onPrimaryChange: (c: Rgba) => void;
  onSecondaryChange: (c: Rgba) => void;
  onSwap: () => void;
}

export default function ColorsPanel({ primary, secondary, onPrimaryChange, onSecondaryChange, onSwap }: Props) {
  const hsv = rgbToHsv(primary.r, primary.g, primary.b);

  const setHue = (h: number) => {
    const { r, g, b } = hsvToRgb(h, hsv.s, hsv.v);
    onPrimaryChange({ ...primary, r, g, b });
  };

  return (
    <>
      <div className="color-swatches">
        <button
          className="color-swatch primary"
          style={{ background: rgbaToHex(primary) }}
          title="Primary"
        />
        <button className="color-swap" onClick={onSwap} title="Swap colors">
          ⇄
        </button>
        <button
          className="color-swatch secondary"
          style={{ background: rgbaToHex(secondary) }}
          title="Secondary"
          onClick={() => onSecondaryChange(primary)}
        />
      </div>
      <label className="color-field">
        Hue
        <input type="range" min={0} max={360} value={hsv.h} onChange={(e) => setHue(Number(e.target.value))} />
      </label>
      <label className="color-field">
        Hex
        <input
          type="text"
          value={rgbaToHex(primary)}
          onChange={(e) => {
            const v = e.target.value;
            if (/^#[0-9a-fA-F]{6}$/.test(v)) {
              const r = parseInt(v.slice(1, 3), 16);
              const g = parseInt(v.slice(3, 5), 16);
              const b = parseInt(v.slice(5, 7), 16);
              onPrimaryChange({ ...primary, r, g, b });
            }
          }}
        />
      </label>
      <label className="color-field">
        Alpha
        <input
          type="range"
          min={0}
          max={255}
          value={primary.a}
          onChange={(e) => onPrimaryChange({ ...primary, a: Number(e.target.value) })}
        />
      </label>
      <div className="color-palette">
        {DEFAULT_PALETTE.map((c, i) => (
          <button
            key={i}
            className="palette-chip"
            style={{ background: rgbaToHex(c) }}
            onClick={() => onPrimaryChange(c)}
          />
        ))}
      </div>
    </>
  );
}
