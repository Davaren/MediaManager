import type { PhoneBrowserSource } from '../../../../../src/shared/types';

export interface BrowserSourceInfo {
  source: PhoneBrowserSource;
  sourceLabel: string;
}

export function classifyBrowserHistoryPath(relativePath: string): BrowserSourceInfo {
  const n = relativePath.replace(/\\/g, '/').toLowerCase();

  if (n.includes('library/safari/history') || n.includes('/safari/history.db')) {
    return { source: 'safari', sourceLabel: 'Safari' };
  }
  if (n.includes('google/chrome') || n.includes('com.google.chrome')) {
    return { source: 'chrome', sourceLabel: 'Chrome' };
  }
  if (n.includes('samsungbrowser') || n.includes('samsung internet')) {
    return { source: 'samsung-internet', sourceLabel: 'Samsung Internet' };
  }
  if (n.includes('firefox') || n.includes('org.mozilla') || n.includes('/browser.db')) {
    return { source: 'firefox', sourceLabel: 'Firefox' };
  }
  if (n.includes('com.android.browser') || n.includes('browser2.db') || n.includes('browser.db')) {
    return { source: 'android-browser', sourceLabel: 'Android Browser' };
  }
  if (n.endsWith('/history') || n.endsWith('history.db')) {
    return { source: 'unknown', sourceLabel: 'Browser' };
  }

  return { source: 'unknown', sourceLabel: 'Browser' };
}
