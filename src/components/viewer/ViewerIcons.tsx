interface IconProps {
  size?: number;
  className?: string;
}

const defaults = { size: 20, className: undefined as string | undefined };

function svgProps({ size, className }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true,
  };
}

export function IconChevronLeft({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })}>
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}

export function IconChevronRight({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })}>
      <path d="M9 18l6-6-6-6" />
    </svg>
  );
}

export function IconClose({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })}>
      <path d="M18 6L6 18M6 6l12 12" />
    </svg>
  );
}

export function IconInfo({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })}>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4M12 8h.01" />
    </svg>
  );
}

export function IconFaces({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })}>
      <circle cx="12" cy="10" r="3" />
      <path d="M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662" />
    </svg>
  );
}

export function IconPlay({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })} fill="currentColor" stroke="none">
      <path d="M8 5.14v13.72a1 1 0 0 0 1.5.87l11.02-6.86a1 1 0 0 0 0-1.74L9.5 4.27A1 1 0 0 0 8 5.14z" />
    </svg>
  );
}

export function IconPause({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })} fill="currentColor" stroke="none">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  );
}

export function IconMaximize({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })}>
      <path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" />
    </svg>
  );
}

export function IconEdit({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

export function IconDownload({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="M7 10l5 5 5-5" />
      <path d="M12 15V3" />
    </svg>
  );
}

export function IconSlideshow({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })}>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="M10 9l5 3-5 3V9z" />
    </svg>
  );
}

export function IconSparkles({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })}>
      <path d="M9.94 2.06 8 7l-1.94-4.94L1 2.06 5.06 4 1 5.94 5.06 8 1 9.94 5.06 12 8 16.94 9.94 12 14 9.94 9.94 8 14 5.06z" />
      <path d="M19 8l-1.2 3-3 1.2 3 1.2L19 16.4l1.2-3 3-1.2-3-1.2z" />
    </svg>
  );
}

export function IconRotateCcw({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })}>
      <path d="M3 2v6h6" />
      <path d="M21 12A9 9 0 0 0 6 5.3L3 8" />
      <path d="M21 22v-6h-6" />
      <path d="M3 12a9 9 0 0 0 15 6.7l3-2.7" />
    </svg>
  );
}

export function IconRotateCw({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })}>
      <path d="M21 2v6h-6" />
      <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
      <path d="M3 22v-6h6" />
      <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
    </svg>
  );
}

/** Level / upright indicator for auto-straighten. */
export function IconStraighten({ size = defaults.size, className }: IconProps) {
  return (
    <svg {...svgProps({ size, className })}>
      <rect x="4" y="6" width="16" height="12" rx="1" />
      <path d="M12 9v6" />
      <path d="M9.5 10.5 12 9l2.5 1.5" />
    </svg>
  );
}
