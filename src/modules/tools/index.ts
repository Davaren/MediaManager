import { lazy } from 'react';

export type { ToolsModuleDeps } from './orchestration/register';
export { registerToolsOrchestration } from './orchestration/register';

export { default as ToolShell } from './ui/ToolShell';
export { default as WizardLocationScopePicker } from './ui/WizardLocationScopePicker';

export const OrganizeWizard = lazy(() => import('./ui/OrganizeWizard'));
export const DuplicateWizard = lazy(() => import('./ui/DuplicateWizard'));
export const ImageRepairWizard = lazy(() => import('./ui/ImageRepairWizard'));
export const StraightenWizard = lazy(() => import('./ui/StraightenWizard'));
export const AnalyzeWizard = lazy(() => import('./ui/AnalyzeWizard'));
export const EmbedMetadataWizard = lazy(() => import('./ui/EmbedMetadataWizard'));
export const PhoneBackupExportWizard = lazy(() => import('./ui/PhoneBackupExportWizard'));
