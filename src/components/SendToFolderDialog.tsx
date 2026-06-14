import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useBackgroundTasks } from '../context/BackgroundTasks';
import { isBackupPhoto } from '../backupPhotos';
import { folderName } from '../format';
import type { ManagedLocation, OrganizePlan, PhotoSummary } from '../shared/types';

interface Props {
  photos: PhotoSummary[];
  locations: ManagedLocation[];
  onClose: () => void;
  onMoved: () => void;
}

export default function SendToFolderDialog({ photos, locations, onClose, onMoved }: Props) {
  const { startOrganizeApply } = useBackgroundTasks();
  const [destDir, setDestDir] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [plan, setPlan] = useState<OrganizePlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const defaultPath = useMemo(() => {
    if (photos.length === 0) return locations[0]?.path ?? '';
    const first = photos[0];
    const location = locations.find((l) => l.id === first.locationId);
    return location?.path ?? locations[0]?.path ?? '';
  }, [photos, locations]);

  const photoIds = useMemo(() => photos.map((p) => p.id), [photos]);
  const photoIdsKey = photoIds.join('|');

  useEffect(() => {
    setDestDir(defaultPath);
  }, [defaultPath]);

  useEffect(() => {
    if (!destDir) return;
    let cancelled = false;
    setError(null);
    void api
      .planMoveToFolder(photoIds, destDir)
      .then((next) => {
        if (!cancelled) setPlan(next);
      })
      .catch((err) => {
        if (!cancelled) {
          setPlan(null);
          setError(String(err instanceof Error ? err.message : err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [destDir, photoIdsKey, photoIds]);

  const browse = async () => {
    setBusy(true);
    setError(null);
    try {
      const picked = await api.pickFolder(destDir || defaultPath);
      if (picked) setDestDir(picked);
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  };

  const createFolder = async () => {
    if (!newFolderName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.createFolder(destDir, newFolderName.trim());
      setNewFolderName('');
      setDestDir(created);
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  };

  const move = () => {
    if (!plan || plan.moves.length === 0) return;
    const count = plan.moves.length;
    startOrganizeApply(
      plan,
      copyMode
        ? count === 1
          ? 'Copying 1 file to folder'
          : `Copying ${count} files to folder`
        : count === 1
          ? 'Moving 1 file to folder'
          : `Moving ${count} files to folder`,
    );
    onMoved();
    onClose();
  };

  const moveCount = plan?.moves.length ?? 0;
  const skipped = plan?.alreadyOrganized ?? 0;
  const copyMode =
    plan?.copyOnly ?? photos.every((photo) => isBackupPhoto(photo, locations));
  const matchedLocation = locations.find((l) => {
    const root = l.path.replace(/\\/g, '/').toLowerCase();
    const dest = destDir.replace(/\\/g, '/').toLowerCase();
    return dest === root || dest.startsWith(`${root}/`);
  });

  return (
    <div className="editor-dialog-backdrop" onClick={onClose}>
      <div
        className="editor-dialog send-to-folder-dialog"
        role="dialog"
        aria-labelledby="send-to-folder-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="send-to-folder-title">Send to Folder</h3>

        <p className="send-to-folder-summary">
          {copyMode
            ? `Copy ${photos.length} item${photos.length === 1 ? '' : 's'} into a folder inside your managed locations. The originals stay in the phone backup.`
            : `Move ${photos.length} item${photos.length === 1 ? '' : 's'} to a folder inside your managed locations. The library index updates immediately — no rescan needed.`}
        </p>

        <label className="send-to-folder-field">
          <span>Destination folder</span>
          <div className="send-to-folder-path-row">
            <input type="text" value={destDir} readOnly title={destDir} />
            <button className="button-secondary" disabled={busy} onClick={() => void browse()}>
              Browse…
            </button>
          </div>
          {destDir && (
            <span className="send-to-folder-hint">
              Location: {folderName(matchedLocation?.path ?? destDir)}
            </span>
          )}
        </label>

        <label className="send-to-folder-field">
          <span>Create new subfolder here</span>
          <div className="send-to-folder-path-row">
            <input
              type="text"
              value={newFolderName}
              placeholder="Folder name"
              disabled={busy || !destDir}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void createFolder();
              }}
            />
            <button
              className="button-secondary"
              disabled={busy || !newFolderName.trim() || !destDir}
              onClick={() => void createFolder()}
            >
              Create
            </button>
          </div>
        </label>

        {plan && (
          <div className="send-to-folder-plan">
            {moveCount > 0 ? (
              <p>
                {moveCount} file{moveCount === 1 ? '' : 's'} will be {copyMode ? 'copied' : 'moved'}
                {skipped > 0 ? ` (${skipped} already in this folder)` : ''}.
              </p>
            ) : (
              <p>All selected files are already in this folder.</p>
            )}
            {moveCount > 0 && moveCount <= 8 && (
              <ul>
                {plan.moves.slice(0, 8).map((move) => (
                  <li key={move.photoId} title={move.to}>
                    {move.renamed ? `${move.from} → ${move.to}` : move.to}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {error && <p className="send-to-folder-error">{error}</p>}

        <div className="editor-dialog-actions">
          <button className="button-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            className="button-primary"
            disabled={busy || !plan || moveCount === 0}
            onClick={move}
          >
            {copyMode ? 'Copy' : 'Move'} {moveCount > 0 ? moveCount : photos.length} file
            {moveCount === 1 ? '' : 's'}
          </button>
        </div>
      </div>
    </div>
  );
}
