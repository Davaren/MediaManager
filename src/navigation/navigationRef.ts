import { createNavigationContainerRef } from '@react-navigation/native';
import type { ContentStackParamList, MobileStackParamList, NavPath } from '../app/nav/types';

export const mobileNavigationRef = createNavigationContainerRef<MobileStackParamList>();
export const contentNavigationRef = createNavigationContainerRef<ContentStackParamList>();

/** Desktop sidebar drill path, updated by ShellScreen. */
export const desktopMenuPathRef: { current: NavPath } = { current: [] };

/** Setter registered by ShellScreen for URL sync. */
export const desktopSetMenuPathRef: { current: ((path: NavPath) => void) | null } = {
  current: null,
};
