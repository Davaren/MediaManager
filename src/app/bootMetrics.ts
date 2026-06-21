/** Dev-only boot performance marks for shell vs data readiness. */
export function markShellPaint(): void {
  if (!import.meta.env.DEV) return;
  try {
    performance.mark('shell-paint');
  } catch {
    // Ignore when Performance API unavailable.
  }
}

export function markLibraryDataReady(): void {
  if (!import.meta.env.DEV) return;
  try {
    performance.mark('library-data-ready');
    performance.measure('boot-to-library-data', 'shell-paint', 'library-data-ready');
  } catch {
    // Ignore when marks missing or API unavailable.
  }
}
