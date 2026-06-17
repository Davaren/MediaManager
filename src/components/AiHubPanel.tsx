import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import AnalyzeWizard from './AnalyzeWizard';
import ReviewPanel from './ReviewPanel';
import ViewLoading from './ViewLoading';
import AiHubShell, { AI_HUB_TAB_LABELS } from './AiHubShell';
import type { PreviewPaneHandlers } from './PreviewPane';
import type { AiSettings, ManagedLocation } from '../shared/types';
import { DEFAULT_AI_SETTINGS } from '../shared/types';

const PeoplePanel = lazy(() => import('./PeoplePanel'));

export type AiHubTab = 'review' | 'analyze' | 'people';

export type PersonPhotoPreviewHandlers = Omit<PreviewPaneHandlers, 'onNavigate' | 'onClose' | 'onOpenFullscreen'>;

interface Props {
  locations: ManagedLocation[];
  selectedPhotoIds?: string[];
  settings?: AiSettings;
  activeTab: AiHubTab;
  onTabChange: (tab: AiHubTab) => void;
  toolbarTitle?: string;
  leadingSlot?: ReactNode;
  forceReanalyze: boolean;
  onForceReanalyzeChange: (value: boolean) => void;
  reviewBadgeCount?: number;
  onReviewBadgeChange?: (count: number) => void;
  onPhotosChanged: () => void;
  onSettingsUpdated?: (ai: AiSettings) => void;
  onOpenPhoto?: (
    photoId: string,
    opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] },
  ) => void;
  photoPreviewHandlers?: PersonPhotoPreviewHandlers;
  personFilter?: string | null;
  onFilterPerson?: (personId: string | null) => void;
  selectedPersonId?: string;
  onSelectPerson?: (personId: string) => void;
  drillIn?: boolean;
  onPersonDeleted?: () => void;
  resumeTaskId?: string | null;
  onResumeConsumed?: () => void;
}

export default function AiHubPanel({
  locations,
  selectedPhotoIds,
  settings,
  activeTab,
  onTabChange,
  toolbarTitle,
  leadingSlot,
  forceReanalyze,
  onForceReanalyzeChange,
  reviewBadgeCount = 0,
  onReviewBadgeChange,
  onPhotosChanged,
  onSettingsUpdated,
  onOpenPhoto,
  photoPreviewHandlers,
  personFilter,
  onFilterPerson,
  selectedPersonId,
  onSelectPerson,
  drillIn = false,
  onPersonDeleted,
  resumeTaskId,
  onResumeConsumed,
}: Props) {
  const [localReviewCount, setLocalReviewCount] = useState(reviewBadgeCount);

  useEffect(() => {
    setLocalReviewCount(reviewBadgeCount);
  }, [reviewBadgeCount]);

  const resolvedTitle =
    activeTab === 'people' && toolbarTitle ? toolbarTitle : AI_HUB_TAB_LABELS[activeTab];

  return (
    <AiHubShell
      activeTab={activeTab}
      onTabChange={onTabChange}
      reviewBadgeCount={localReviewCount}
      title={resolvedTitle}
      leadingSlot={leadingSlot}
    >
      {activeTab === 'people' ? (
        <Suspense fallback={<ViewLoading />}>
          <PeoplePanel
            personFilter={personFilter}
            onFilterPerson={onFilterPerson}
            onPhotosChanged={onPhotosChanged}
            onNavigateReview={() => onTabChange('review')}
            onOpenPhoto={onOpenPhoto}
            photoPreviewHandlers={photoPreviewHandlers}
            selectedPersonId={selectedPersonId}
            onSelectPerson={onSelectPerson}
            drillIn={drillIn}
            onPersonDeleted={onPersonDeleted}
          />
        </Suspense>
      ) : activeTab === 'analyze' ? (
        <AnalyzeWizard
          locations={locations}
          selectedPhotoIds={selectedPhotoIds}
          forceReanalyze={forceReanalyze}
          onForceReanalyzeChange={onForceReanalyzeChange}
          onPhotosChanged={onPhotosChanged}
          onReviewFaces={() => onTabChange('review')}
          resumeTaskId={resumeTaskId}
          onResumeConsumed={onResumeConsumed}
        />
      ) : (
        <ReviewPanel
          settings={{ ...DEFAULT_AI_SETTINGS, ...settings }}
          onSettingsUpdated={onSettingsUpdated}
          onPhotosChanged={onPhotosChanged}
          onOpenPhoto={onOpenPhoto}
          onQueueUpdated={(count) => {
            setLocalReviewCount(count);
            onReviewBadgeChange?.(count);
          }}
          embedded
        />
      )}
    </AiHubShell>
  );
}
