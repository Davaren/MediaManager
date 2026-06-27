import type { Settings } from '../shared/types';
import { DEFAULT_AI_SETTINGS } from '../shared/types';

/** Safe defaults for shell chrome before settings hydrate from the server. */
export const DEFAULT_SHELL_SETTINGS: Settings = {
  locations: [],
  theme: 'system',
  embedMetadataOnSave: false,
  scanOnLoad: false,
  hideLivePhotoCompanions: true,
  hideNsfw: true,
  preserveAppleOriginalsOnExport: true,
  ai: DEFAULT_AI_SETTINGS,
  geo: {},
};
