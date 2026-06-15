import { useEffect, useState } from 'react';
import AnalyzeWizard from './AnalyzeWizard';
import ReviewPanel from './ReviewPanel';
import type { AiSettings, ManagedLocation } from '../shared/types';
import { DEFAULT_AI_SETTINGS } from '../shared/types';

export type AiHubTab = 'analyze' | 'review';

interface Props {
  locations: ManagedLocation[];
  selectedPhotoIds?: string[];
  settings?: AiSettings;
  activeTab: AiHubTab;
  onTabChange: (tab: AiHubTab) => void;
  forceReanalyze: boolean;
  onForceReanalyzeChange: (value: boolean) => void;
  reviewBadgeCount?: number;
  onPhotosChanged: () => void;
  onSettingsUpdated?: (ai: AiSettings) => void;
  onOpenPhoto?: (
    photoId: string,
    opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] },
  ) => void;
  resumeTaskId?: string | null;
  onResumeConsumed?: () => void;
}

export default function AiHubPanel({
  locations,
  selectedPhotoIds,
  settings,
  activeTab,
  onTabChange,
  forceReanalyze,
  onForceReanalyzeChange,
  reviewBadgeCount = 0,
  onPhotosChanged,
  onSettingsUpdated,
  onOpenPhoto,
  resumeTaskId,
  onResumeConsumed,
}: Props) {
  const [localReviewCount, setLocalReviewCount] = useState(reviewBadgeCount);

  useEffect(() => {
    setLocalReviewCount(reviewBadgeCount);
  }, [reviewBadgeCount]);

  const reviewCount = Math.max(localReviewCount, reviewBadgeCount);

  return (
    <div className="ai-hub-panel">
      <div className="ai-hub-tabs" role="tablist" aria-label="AI">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'analyze'}
          className={activeTab === 'analyze' ? 'active' : ''}
          onClick={() => onTabChange('analyze')}
        >
          Analyze
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'review'}
          className={activeTab === 'review' ? 'active' : ''}
          onClick={() => onTabChange('review')}
        >
          Review
          {reviewCount > 0 && <span className="ai-hub-tab-badge">{reviewCount}</span>}
        </button>
      </div>

      {activeTab === 'analyze' ? (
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
          onQueueUpdated={setLocalReviewCount}
          embedded
        />
      )}
    </div>
  );
}
