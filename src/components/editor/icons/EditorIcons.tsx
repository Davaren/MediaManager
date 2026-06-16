import type { ReactNode } from 'react';
import type { ToolId } from '../../../editor/tools/types';

interface IconProps {
  size?: number;
  className?: string;
}

function Svg({ size = 20, className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {children}
    </svg>
  );
}

export function IconUndo({ size, className }: IconProps) {
  return (
    <Svg size={size} className={className}>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </Svg>
  );
}

export function IconRedo({ size, className }: IconProps) {
  return (
    <Svg size={size} className={className}>
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </Svg>
  );
}

export function IconBack({ size, className }: IconProps) {
  return (
    <Svg size={size} className={className}>
      <path d="m15 18-6-6 6-6" />
    </Svg>
  );
}

export function IconMore({ size, className }: IconProps) {
  return (
    <Svg size={size} className={className}>
      <circle cx="12" cy="5" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="19" r="1" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconEye({ size, className }: IconProps) {
  return (
    <Svg size={size} className={className}>
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </Svg>
  );
}

export function IconExport({ size, className }: IconProps) {
  return (
    <Svg size={size} className={className}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" x2="12" y1="15" y2="3" />
    </Svg>
  );
}

export function IconChevronDown({ size, className }: IconProps) {
  return (
    <Svg size={size} className={className}>
      <path d="m6 9 6 6 6-6" />
    </Svg>
  );
}

export function IconChevronUp({ size, className }: IconProps) {
  return (
    <Svg size={size} className={className}>
      <path d="m18 15-6-6-6 6" />
    </Svg>
  );
}

const TOOL_PATHS: Partial<Record<ToolId, ReactNode>> = {
  'rect-select': <rect x="3" y="3" width="18" height="18" rx="1" strokeDasharray="4 2" />,
  'ellipse-select': <ellipse cx="12" cy="12" rx="9" ry="7" strokeDasharray="4 2" />,
  lasso: <path d="M4 8c2-3 6-4 9-1s4 7 1 10-6 3-9 0" />,
  'magic-wand': <path d="m15 4 5 5-9 9H6v-5l9-9Z" />,
  move: <path d="M12 2v20M2 12h20M7 7l5-5 5 5M7 17l5 5 5-5" />,
  'move-pixels': <><path d="M5 9l-3 3 3 3" /><path d="M9 5l3-3 3 3" /><path d="M15 19l-3 3-3-3" /><path d="M19 9l3 3-3 3" /><rect x="7" y="7" width="10" height="10" rx="1" /></>,
  pencil: <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />,
  brush: <><path d="m9.06 11.9 8.07-8.06a2.85 2.83 0 1 1 4 4l-8.06 8.07" /><path d="M4 20h4" /></>,
  eraser: <path d="m7 21-4.3-4.3c-.9-.9-.9-2.3 0-3.2l9.6-9.6c.9-.9 2.3-.9 3.2 0l5.6 5.6c.9.9.9 2.3 0 3.2L13 21" />,
  bucket: <path d="m19 11-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0L19 11Z" />,
  'fill-paint': <><path d="M19 11-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0L19 11Z" /><path d="m5 2 5 5" /></>,
  gradient: <><circle cx="7" cy="7" r="4" /><circle cx="17" cy="17" r="4" /><path d="M10.5 10.5 13.5 13.5" /></>,
  clone: <><rect x="8" y="8" width="12" height="12" rx="1" /><path d="M4 16V6a2 2 0 0 1 2-2h10" /></>,
  recolor: <><circle cx="13.5" cy="6.5" r="2.5" /><path d="M17 3a8.1 8.1 0 0 1 2.9 6.2c0 4.4-3.6 8-8 8H4l3.5-3.5" /></>,
  picker: <path d="m2 22 1-1h3l9-9-3-3-9 9v3Z" />,
  text: <><path d="M4 7V4h16v3" /><path d="M9 20h6" /><path d="M12 4v16" /></>,
  'rect-shape': <rect x="3" y="5" width="18" height="14" rx="1" />,
  'ellipse-shape': <ellipse cx="12" cy="12" rx="9" ry="6" />,
  'line-shape': <line x1="5" y1="19" x2="19" y2="5" />,
  freeform: <path d="M4 16c2-6 6-10 10-10s8 4 8 8-4 6-8 6-6-2-10-4" />,
  crop: <><path d="M6 2v14a2 2 0 0 0 2 2h14" /><path d="M18 22V8a2 2 0 0 0-2-2H2" /></>,
  pan: <path d="M12 2v20M2 12h20" />,
  zoom: <><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /><path d="M11 8v6M8 11h6" /></>,
};

export function ToolIcon({ tool, size = 20, className }: { tool: ToolId } & IconProps) {
  const content = TOOL_PATHS[tool] ?? <circle cx="12" cy="12" r="4" />;
  return (
    <Svg size={size} className={className}>
      {content}
    </Svg>
  );
}
