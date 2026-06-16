import { View } from 'react-native';

/** Web/Electron stub — native screens are disabled via enableScreens(false). */
export function enableScreens() {}
export function enableFreeze() {}
export function screensEnabled() {
  return false;
}
export function freezeEnabled() {
  return false;
}

export const Screen = View;
export const InnerScreen = View;
export const ScreenContext = null;
export const ScreenContainer = View;
export const ScreenStack = View;
export const ScreenStackItem = View;
export const FullWindowOverlay = View;
export const ScreenFooter = View;
export const ScreenContentWrapper = View;
export const SearchBar = () => null;

export const ScreenStackHeaderConfig = View;
export const ScreenStackHeaderSubview = View;
export const ScreenStackHeaderLeftView = View;
export const ScreenStackHeaderCenterView = View;
export const ScreenStackHeaderRightView = View;
export const ScreenStackHeaderBackButtonImage = View;
export const ScreenStackHeaderSearchBarView = View;

export function isSearchBarAvailableForCurrentPlatform() {
  return false;
}
export function executeNativeBackPress() {
  return false;
}

export const compatibilityFlags = {};
export const featureFlags = {};

export function useTransitionProgress() {
  return { progress: 0, closing: 0, goingForward: 0 };
}
