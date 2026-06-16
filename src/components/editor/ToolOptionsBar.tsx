import type { ToolId } from '../../editor/tools/types';
import { IconChevronDown, IconChevronUp } from './icons/EditorIcons';
import { useEffect, useState } from 'react';

export function toolHasOptions(tool: ToolId): boolean {
  if (tool === 'brush' || tool === 'eraser' || tool === 'clone' || tool === 'recolor' || tool === 'fill-paint') {
    return true;
  }
  if (tool === 'magic-wand' || tool === 'bucket') return true;
  if (tool.includes('select') || tool === 'lasso') return true;
  if (tool.includes('shape') || tool === 'freeform') return true;
  if (tool === 'gradient' || tool === 'crop' || tool === 'text') return true;
  return false;
}

interface Props {
  tool: ToolId;
  options: Record<string, number | boolean | string>;
  onChange: (options: Record<string, number | boolean | string>) => void;
  variant?: 'desktop' | 'mobile';
  onApplyCrop?: () => void;
  touchPrimary?: boolean;
}

export default function ToolOptionsBar({
  tool,
  options,
  onChange,
  variant = 'desktop',
  onApplyCrop,
  touchPrimary = false,
}: Props) {
  const [expanded, setExpanded] = useState(variant === 'mobile');
  const set = (key: string, value: number | boolean | string) =>
    onChange({ ...options, [key]: value });

  useEffect(() => {
    if (variant === 'mobile' && toolHasOptions(tool)) {
      setExpanded(true);
    }
  }, [tool, variant]);

  const content = (
    <>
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

      {tool === 'clone' && (
        <span className="editor-options-hint">
          {touchPrimary ? 'Long-press canvas to set source' : 'Alt+click to set clone source'}
        </span>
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
            <span>{options.tolerance}</span>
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

      {tool === 'crop' && (
        <>
          <label>
            Aspect
            <select
              value={String(options.cropAspect)}
              onChange={(e) => set('cropAspect', e.target.value)}
            >
              <option value="free">Free</option>
              <option value="1:1">1:1</option>
              <option value="4:3">4:3</option>
              <option value="16:9">16:9</option>
              <option value="3:2">3:2</option>
            </select>
          </label>
          {onApplyCrop && (
            <button type="button" className="button-primary editor-options-apply" onClick={onApplyCrop}>
              Apply crop
            </button>
          )}
        </>
      )}

      {tool === 'fill-paint' && (
        <span className="editor-options-hint">Click to fill · drag to paint</span>
      )}

      {tool === 'text' && (
        <span className="editor-options-hint">Drag a box on the canvas to add text</span>
      )}
    </>
  );

  if (variant === 'mobile') {
    if (!toolHasOptions(tool)) return null;

    return (
      <div className="editor-options-bar editor-options-bar--mobile">
        <button
          type="button"
          className="editor-options-expand"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          Tool options {expanded ? <IconChevronDown size={16} /> : <IconChevronUp size={16} />}
        </button>
        <div className={`editor-options-mobile-body${expanded ? ' expanded' : ''}`}>{content}</div>
      </div>
    );
  }

  return <div className="editor-options-bar">{content}</div>;
}
