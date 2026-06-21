const iconProps = {
  width: 18,
  height: 18,
  fill: 'none' as const,
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

export function NavIcon({ id }: { id: string }) {
  if (id === 'browse') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden {...iconProps}>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <circle cx="8.5" cy="10.5" r="1.75" />
        <path d="M21 16l-5.5-4.5L9 16" />
      </svg>
    );
  }
  if (id === 'all-locations') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden {...iconProps}>
        <path d="M12 4 3 9l9 5 9-5-9-5z" />
        <path d="M3 14l9 5 9-5" />
      </svg>
    );
  }
  if (id === 'all' || id.startsWith('all-in:') || id === 'loc' || id.startsWith('loc:')) {
    return (
      <svg viewBox="0 0 24 24" aria-hidden {...iconProps}>
        <path d="M4 7h5l2 2h9v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z" />
      </svg>
    );
  }
  if (id === 'ios-backup') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden {...iconProps}>
        <rect x="7" y="3" width="10" height="18" rx="2" />
        <path d="M11 6h2" />
      </svg>
    );
  }
  if (id === 'android-backup') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden {...iconProps}>
        <rect x="7" y="4" width="10" height="16" rx="2" />
        <path d="M9.5 8v1M14.5 8v1M10 12h4" />
      </svg>
    );
  }
  if (id === 'people') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden {...iconProps}>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 19.5c0-3.5 2.9-5.5 6.5-5.5s6.5 2 6.5 5.5" />
        <circle cx="17" cy="9" r="2.5" />
        <path d="M15 19.5c.4-2.2 2-3.5 4.5-3.5 1.4 0 2.6.4 3.5 1.2" />
      </svg>
    );
  }
  if (id === 'tools') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden {...iconProps}>
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
      </svg>
    );
  }
  if (id === 'duplicates' || id === 'organize' || id === 'repair' || id === 'edit') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden {...iconProps}>
        <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l4.3 1.3L14.7 6.3z" />
        <path d="m15 5 4 4" />
      </svg>
    );
  }
  if (id === 'settings' || id === 'general' || id === 'ai' || id === 'debug') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden {...iconProps}>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </svg>
    );
  }
  if (id === 'tasks') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden {...iconProps}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    );
  }
  if (id === 'add') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden {...iconProps}>
        <path d="M12 5v14M5 12h14" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden {...iconProps}>
      <rect x="4" y="4" width="16" height="16" rx="3" />
    </svg>
  );
}

export function locationNavIconId(loc: { kind: string }): string {
  if (loc.kind === 'ios-backup') return 'ios-backup';
  if (loc.kind === 'android-backup') return 'android-backup';
  return 'loc';
}
