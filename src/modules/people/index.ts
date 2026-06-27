export type { PeopleModuleDeps } from './orchestration/register';
export { registerPeopleOrchestration } from './orchestration/register';
export { registerPeopleBusSubscribers } from './orchestration/busSubscribers';
export type { AiHubTab, PersonPhotoPreviewHandlers } from './ui/AiHubPanel';
export { default as AiHubPanel } from './ui/AiHubPanel';
export { default as AiHubShell, AI_HUB_TAB_LABELS } from './ui/AiHubShell';
export { default as PeoplePanel } from './ui/PeoplePanel';
export { default as PersonDetailPane } from './ui/PersonDetailPane';
export { default as ReviewPanel } from './ui/ReviewPanel';
export { default as GeneratePanel } from './ui/GeneratePanel';
export { default as PeopleListPane } from './ui/PeopleListPane';
export { default as FaceOverlay } from './ui/FaceOverlay';
export { default as FaceAssignDialog } from './ui/FaceAssignDialog';
export { default as FaceThumb } from './ui/FaceThumb';
export { default as FaceReviewCard } from './ui/FaceReviewCard';
export type { FaceReviewFilter } from './ui/FaceReviewCard';
export { default as CharacterReferenceSheetBuilder } from './ui/CharacterReferenceSheetBuilder';
export type { PersonViewerContext, PersonPhotoViewerContextMenuState } from './ui/PersonPhotoViewerContextMenu';
export { default as PersonPhotoViewerContextMenu } from './ui/PersonPhotoViewerContextMenu';
export { default as PersonPicker } from './ui/PersonPicker';
export {
  arraysEqual,
  resolveReviewIndex,
  resolveTagReviewIndex,
  shouldDeferAdvanceAfterAssign,
} from './ui/reviewNavigation';
