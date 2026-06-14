import type { MediaManagerApi } from './shared/api.types';
import { createHttpApi } from './httpApiClient';
import { getCapabilities } from './platform';
import { isElectron, isMobile } from './platform';
import { createMobileApi } from './platform/mobile';

declare global {
  interface Window {
    api: MediaManagerApi;
    runtimePlatform?: NodeJS.Platform;
    electronFs?: {
      getPathForFile(file: File): string;
    };
  }
}

function createApi(): MediaManagerApi {
  if (isElectron()) {
    return window.api;
  }
  if (isMobile()) {
    return createMobileApi();
  }
  return createHttpApi();
}

export const capabilities = getCapabilities();
export const api: MediaManagerApi = createApi();
