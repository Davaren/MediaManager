export type RuntimePlatform = 'win32' | 'darwin' | 'linux' | 'web' | 'ios' | 'android';

export interface PlatformCapabilities {
  managedFolders: boolean;
  organizeFiles: boolean;
  aiAnalysis: boolean;
  revealInFolder: boolean;
  openExternal: boolean;
  recycleBin: boolean;
  videoThumbnails: boolean;
  libraryAssistant: boolean;
}

declare global {
  interface Window {
    __MEDIA_MANAGER_ELECTRON__?: boolean;
    runtimePlatform?: NodeJS.Platform;
    Capacitor?: {
      getPlatform(): string;
      convertFileSrc(path: string): string;
      isNativePlatform(): boolean;
    };
  }
}

export function isCapacitorNative(): boolean {
  return typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.();
}

export function isMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const platform = window.Capacitor?.getPlatform?.();
  return platform === 'ios' || platform === 'android';
}

export function isElectron(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window.__MEDIA_MANAGER_ELECTRON__ === true ||
      !!(window as Window & { api?: unknown }).api) &&
    !isMobile()
  );
}

export function isBrowser(): boolean {
  return typeof window !== 'undefined' && !isElectron() && !isMobile();
}

export function getRuntimePlatform(): RuntimePlatform {
  if (isMobile()) {
    const platform = window.Capacitor?.getPlatform?.();
    if (platform === 'ios' || platform === 'android') return platform;
  }
  if (isElectron()) {
    return (window.runtimePlatform ?? 'win32') as RuntimePlatform;
  }
  return 'web';
}

export function isMacOS(): boolean {
  return getRuntimePlatform() === 'darwin';
}

function electronCapabilities(): PlatformCapabilities {
  return {
    managedFolders: true,
    organizeFiles: true,
    aiAnalysis: true,
    revealInFolder: true,
    openExternal: true,
    recycleBin: true,
    videoThumbnails: true,
    libraryAssistant: true,
  };
}

function browserCapabilities(): PlatformCapabilities {
  return {
    managedFolders: true,
    organizeFiles: true,
    aiAnalysis: true,
    revealInFolder: false,
    openExternal: false,
    recycleBin: false,
    videoThumbnails: true,
    libraryAssistant: true,
  };
}

function mobileCapabilities(): PlatformCapabilities {
  return {
    managedFolders: true,
    organizeFiles: false,
    aiAnalysis: false,
    revealInFolder: false,
    openExternal: false,
    recycleBin: true,
    videoThumbnails: false,
    libraryAssistant: true,
  };
}

export function getCapabilities(): PlatformCapabilities {
  if (isMobile()) return mobileCapabilities();
  if (isElectron()) return electronCapabilities();
  return browserCapabilities();
}

export function supportsRevealInExplorer(): boolean {
  return getCapabilities().revealInFolder;
}

export function supportsRecycleBin(): boolean {
  return getCapabilities().recycleBin;
}

export function supportsOpenExternal(): boolean {
  return getCapabilities().openExternal;
}

export function supportsOrganizeFiles(): boolean {
  return getCapabilities().organizeFiles;
}

export function supportsAiAnalysis(): boolean {
  return getCapabilities().aiAnalysis;
}

export function supportsLibraryAssistant(): boolean {
  return getCapabilities().libraryAssistant;
}

export function supportsImageRepair(): boolean {
  return !isMobile();
}

export function supportsImageStraighten(): boolean {
  return !isMobile();
}

export function supportsMetadataEmbed(): boolean {
  return !isMobile();
}

export function trashDestinationLabel(): string {
  if (!supportsRecycleBin()) return 'delete';
  return isMacOS() ? 'Trash' : 'Recycle Bin';
}
