import { isBackupLocationKind } from '../../../backupPhotos';
import { locationDisplayName } from '../../../format';
import type { ManagedLocation } from '../../../shared/types';

interface Props {
  locations: ManagedLocation[];
  scopeIds: Set<string>;
  onToggle: (id: string) => void;
  selectedPhotoIds?: string[];
  emptyMessage?: string;
  showBackupWarning?: boolean;
}

export default function WizardLocationScopePicker({
  locations,
  scopeIds,
  onToggle,
  selectedPhotoIds,
  emptyMessage = 'Add a folder location first from the sidebar.',
  showBackupWarning = true,
}: Props) {
  if (selectedPhotoIds && selectedPhotoIds.length > 0) {
    return (
      <p className="wizard-warning" role="status">
        {selectedPhotoIds.length} selected photo(s) from the library will be analyzed.
      </p>
    );
  }

  if (locations.length === 0) {
    return <p className="subtitle">{emptyMessage}</p>;
  }

  const backupInScope = [...scopeIds].some((id) => {
    const loc = locations.find((l) => l.id === id);
    return loc && isBackupLocationKind(loc.kind);
  });

  return (
    <>
      {showBackupWarning && backupInScope && (
        <p className="wizard-warning" role="alert">
          Phone backup locations are included. Analysis runs on backup media only — changes are
          stored in the app, not in the backup files.
        </p>
      )}
      {locations.map((loc) => (
        <label key={loc.id} className="check-row">
          <input type="checkbox" checked={scopeIds.has(loc.id)} onChange={() => onToggle(loc.id)} />
          <span>{locationDisplayName(loc)}</span>
          <span className="path">{loc.path}</span>
        </label>
      ))}
    </>
  );
}
