import { useState } from 'react';
import type { PhoneMessageLink, PhotoSummary } from '../../shared/types';
import type { PreviewDetailsTab } from '../../shared/layoutPrefs';
import { loadLayoutPrefs, updateLayoutPrefs } from '../../shared/layoutPrefs';
import MessageSourceActions from '../MessageSourceActions';
import MetadataEditor from '../MetadataEditor';
import CollapsibleSection from './CollapsibleSection';
import PhotoAiSection from './PhotoAiSection';
import PhotoMetaDetails from './PhotoMetaDetails';

const TABS: { id: PreviewDetailsTab; label: string }[] = [
  { id: 'summary', label: 'Summary' },
  { id: 'edit', label: 'Edit' },
];

interface Props {
  photo: PhotoSummary;
  photoPath?: string | null;
  similarDistance?: number;
  tab: PreviewDetailsTab;
  onTabChange: (tab: PreviewDetailsTab) => void;
  canAnalyze?: boolean;
  isAnalyzing?: boolean;
  onPersonClick?: (name: string) => void;
  onSceneClick?: (tag: string) => void;
  onMetadataSaved?: () => void;
  embedMetadataOnSave?: boolean;
  onViewInMessages?: (link: PhoneMessageLink) => void;
  onRescan?: (locationId: string) => void;
  compact?: boolean;
  showTabs?: boolean;
}

export default function PhotoInfoPanel({
  photo,
  photoPath,
  similarDistance,
  tab,
  onTabChange,
  canAnalyze,
  isAnalyzing,
  onPersonClick,
  onSceneClick,
  onMetadataSaved,
  embedMetadataOnSave,
  onViewInMessages,
  onRescan,
  compact,
  showTabs = true,
}: Props) {
  const [detailsExpanded, setDetailsExpanded] = useState(
    () => loadLayoutPrefs().previewDetailsExpanded,
  );

  const toggleSection = (key: 'details' | 'ai') => {
    setDetailsExpanded((prev) => {
      const next = !prev;
      updateLayoutPrefs({
        previewDetailsExpanded: next,
        previewDetailsTab: key === 'ai' ? 'edit' : 'summary',
      });
      return next;
    });
  };

  return (
    <div className={`photo-info-panel${compact ? ' photo-info-panel--compact' : ''}`}>
      {showTabs && (
        <div className="photo-info-tabs" role="tablist">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              className={`photo-info-tab${tab === id ? ' active' : ''}`}
              aria-selected={tab === id}
              onClick={() => onTabChange(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="photo-info-panel-body" role="tabpanel">
        {tab === 'summary' && (
          <CollapsibleSection
            title="Details"
            collapsed={!detailsExpanded}
            onToggle={() => toggleSection('details')}
          >
            <div className="preview-meta">
              <PhotoMetaDetails photo={photo} photoPath={photoPath} similarDistance={similarDistance} />
              <MessageSourceActions
                photo={photo}
                compact={compact}
                onViewInMessages={onViewInMessages}
                onRescan={onRescan}
              />
            </div>
          </CollapsibleSection>
        )}
        {tab === 'edit' && (
          <div className="photo-info-edit-panel">
            {canAnalyze && (
              <CollapsibleSection
                title="AI analysis"
                collapsed={!detailsExpanded}
                onToggle={() => toggleSection('ai')}
              >
                <PhotoAiSection
                  analysis={photo.analysis}
                  isAnalyzing={isAnalyzing}
                  onPersonClick={onPersonClick}
                  onSceneClick={onSceneClick}
                  compact={compact}
                />
              </CollapsibleSection>
            )}
            <MetadataEditor
              photoId={photo.id}
              initial={photo.metadata}
              geo={photo.geo}
              analysisSummary={photo.analysis}
              embedMetadataOnSave={embedMetadataOnSave}
              canEmbedToFile={!photo.fromBackup}
              onSaved={onMetadataSaved}
            />
          </div>
        )}
      </div>
    </div>
  );
}
