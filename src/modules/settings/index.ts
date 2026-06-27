import { lazy } from 'react';

export type { SettingsModuleDeps } from './orchestration/register';
export { registerSettingsOrchestration } from './orchestration/register';
export type { SettingsTab } from './ui/SettingsView';

export { default as SettingsShell } from './ui/SettingsShell';
export { default as AiSettingsPanel } from './ui/AiSettingsPanel';
export { default as GeneralSettingsPanel } from './ui/GeneralSettingsPanel';
export { default as SettingsSectionShell } from './ui/settings/SettingsSectionShell';
export { settingsScrollPersistence } from './ui/settingsScrollCache';
export {
  readAiSettingsScroll,
  writeAiSettingsScroll,
  beginAiSettingsProgrammaticScroll,
  restoreAiSettingsScroll,
  aiSettingsScrollPersistence,
} from './ui/ai/aiSettingsScrollCache';
export { getModalityProvider } from './ui/ai/aiSettingsHelpers';
export { default as DebugBypassPanel } from './ui/debug/DebugBypassPanel';
export const SettingsView = lazy(() => import('./ui/SettingsView'));
