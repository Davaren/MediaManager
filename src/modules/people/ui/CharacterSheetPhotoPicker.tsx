import { useCallback, useState } from 'react';
import { api } from '../../../api';
import WindowedMediaGrid from '../../../components/WindowedMediaGrid';
import FaceThumb from './FaceThumb';
import { usePhotoCellTap } from '../../../hooks/usePhotoCellTap';
import { useViewport } from '../../../hooks/useViewport';
import { loadViewMode } from '../../../shared/viewMode';

interface Props {
  personId: string;
  onPick: (photoId: string, faceId?: string) => void;
  onCancel: () => void;
}

export default function CharacterSheetPhotoPicker({ personId, onPick, onCancel }: Props) {
  const { touchPrimary } = useViewport();
  const { handleClick: handlePhotoCellTap } = usePhotoCellTap(touchPrimary);
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);
  const [faceIds, setFaceIds] = useState<string[]>([]);

  const onPhotoTap = useCallback(
    async (photoId: string) => {
      setSelectedPhotoId(photoId);
      const summary = await api.listPersonFaces(personId);
      const photoFaces = summary.faces.filter((f) => f.photoId === photoId);
      if (photoFaces.length <= 1) {
        onPick(photoId, photoFaces[0]?.faceId);
        return;
      }
      setFaceIds(photoFaces.map((f) => f.faceId));
    },
    [onPick, personId],
  );

  return (
    <div className="character-sheet-photo-picker">
      <div className="dialog-actions">
        <button type="button" className="button-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <div className="character-sheet-photo-picker-grid">
        <WindowedMediaGrid
          queryOptions={{ personIds: [personId], sort: 'date-desc', limit: 200 }}
          viewMode={loadViewMode()}
          onPreview={() => {}}
          onOpen={(id) => {
            handlePhotoCellTap(id, () => void onPhotoTap(id));
          }}
        />
      </div>
      {selectedPhotoId && faceIds.length > 1 ? (
        <div>
          <p>Select face:</p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {faceIds.map((faceId) => (
              <button
                key={faceId}
                type="button"
                className="button-secondary"
                onClick={() => onPick(selectedPhotoId, faceId)}
              >
                <FaceThumb faceId={faceId} personId={personId} size="md" />
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
