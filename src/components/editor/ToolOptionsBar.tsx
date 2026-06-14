import type { ToolId } from '../../editor/tools/types';

interface Props {
  tool: ToolId;
  options: Record<string, number | boolean | string>;
  onChange: (options: Record<string, number | boolean | string>) => void;
}

export default function ToolOptionsBar({ tool, options, onChange }: Props) {
  const set = (key: string, value: number | boolean | string) =>
    onChange({ ...options, [key]: value });

  return (
    <div className="editor-options-bar">
      {(tool === 'brush' || tool === 'eraser' || tool === 'clone' || tool === 'recolor' || tool === 'fill-paint') && (
        <>
          <label>
            Size
            <input
              type="range"
              min={1}
              max={200}
              value={Number(options.brushSize)}
              onChange={(e) => set('brushSize', Number(e.target.value))}
            />
            <span>{options.brushSize}px</span>
          </label>
          {tool !== 'eraser' && tool !== 'fill-paint' && (
            <>
              <label>
                Hardness
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Number(options.brushHardness)}
                  onChange={(e) => set('brushHardness', Number(e.target.value))}
                />
              </label>
            </>
          )}
          {tool !== 'eraser' && (
            <label>
              Opacity
              <input
                type="range"
                min={1}
                max={100}
                value={Number(options.brushOpacity)}
                onChange={(e) => set('brushOpacity', Number(e.target.value))}
              />
            </label>
          )}
        </>
      )}

      {(tool === 'magic-wand' || tool === 'bucket' || tool === 'fill-paint' || tool === 'recolor') && (
        <>
          <label>
            Tolerance
            <input
              type="range"
              min={0}
              max={128}
              value={Number(options.tolerance)}
              onChange={(e) => set('tolerance', Number(e.target.value))}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={options.contiguous !== false}
              onChange={(e) => set('contiguous', e.target.checked)}
            />
            Contiguous
          </label>
        </>
      )}

      {tool.includes('select') || tool === 'lasso' || tool === 'magic-wand' ? (
        <label>
          Mode
          <select
            value={String(options.selectionMode)}
            onChange={(e) => set('selectionMode', e.target.value)}
          >
            <option value="replace">Replace</option>
            <option value="add">Add</option>
            <option value="subtract">Subtract</option>
            <option value="intersect">Intersect</option>
          </select>
        </label>
      ) : null}

      {(tool.includes('shape') || tool === 'freeform') && (
        <>
          <label>
            Width
            <input
              type="number"
              min={1}
              max={50}
              value={Number(options.strokeWidth)}
              onChange={(e) => set('strokeWidth', Number(e.target.value))}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={options.shapeFill === true}
              onChange={(e) => set('shapeFill', e.target.checked)}
            />
            Fill
          </label>
        </>
      )}

      {tool === 'gradient' && (
        <label>
          <input
            type="checkbox"
            checked={options.gradientTransparent === true}
            onChange={(e) => set('gradientTransparent', e.target.checked)}
          />
          Transparent end
        </label>
      )}

      {tool === 'fill-paint' && (
        <span className="editor-options-hint">Click to fill · drag to paint</span>
      )}

      {tool === 'text' && (
        <span className="editor-options-hint">Drag a box on the canvas to add text</span>
      )}
    </div>
  );
}
