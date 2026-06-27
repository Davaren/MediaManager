/** Application shell — bootstrap, session, navigation, library composition. */
export { default as AppContent } from './AppContent';
export { default as AppBootstrap } from './AppBootstrap';
export { default as AppShell } from './AppShell';
export { LibraryView } from '@modules/library';
export type { LibraryViewProps } from '@modules/library';
export { AppBootstrapProvider, useAppBootstrap } from './AppBootstrapContext';
export type { AppBootstrapContextValue } from './AppBootstrapContext';
export * from './nav/buildNavTree';
export * from './nav/descriptions';
export * from './nav/types';
export * from './appLoadLog';
export * from './shellSettings';
export * from './deferSettingsRefetch';
