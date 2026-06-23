import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useBackgroundTaskActions } from '../context/BackgroundTasks';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { isBackupPhoto } from '../backupPhotos';
import { folderName } from '../format';
import { toErrorMessage } from '../lib/errors';
import type { ManagedLocation, OrganizePlan, PhotoSummary } from '../shared/types';
import Dialog, { DialogFooter } from './ui/Dialog';

interface Props {
  photos: PhotoSummary[];
  locations: ManagedLocation[];
  onClose: () => void;
  onMoved: () => void;
}

export default function SendToFolderDialog({ photos, locations, onClose, onMoved }: Props) {
  const { startOrganizeApply } = useBackgroundTaskActions();
  const [destDir, setDestDir] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [plan, setPlan] = useState<OrganizePlan | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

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
    setPlanError(null);
    void api
      .planMoveToFolder(photoIds, destDir)
      .then((next) => {
        if (!cancelled) setPlan(next);
      })
      .catch((err) => {
        if (!cancelled) {
          setPlan(null);
          setPlanError(toErrorMessage(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [destDir, photoIdsKey, photoIds]);

  const { loading: browsing, error: browseError, run: browse } = useAsyncAction(
    useCallback(async () => {
      const picked = await api.pickFolder(destDir || defaultPath);
      if (picked) setDestDir(picked);
    }, [destDir, defaultPath]),
  );

  const { loading: creating, error: createError, run: createFolder } = useAsyncAction(
    useCallback(async () => {
      if (!newFolderName.trim()) return;
      const created = await api.createFolder(destDir, newFolderName.trim());
      setNewFolderName('');
      setDestDir(created);
    }, [destDir, newFolderName]),
  );

  const busy = browsing || creating;
  const error = planError ?? browseError ?? createError;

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
  const bundleCount = plan?.livePhotoBundleCount ?? 0;
  const copyMode =
    plan?.copyOnly ?? photos.every((photo) => isBackupPhoto(photo, locations));
  const matchedLocation = locations.find((l) => {
    const root = l.path.replace(/\\/g, '/').toLowerCase();
    const dest = destDir.replace(/\\/g, '/').toLowerCase();
    return dest === root || dest.startsWith(`${root}/`);
  });

  return (
    <Dialog open onClose={onClose} title="Send to Folder" panelClassName="send-to-folder-dialog">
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
                {bundleCount > 0 && (
                  <>
                    {' '}
                    Includes {bundleCount} Live Photo bundle{bundleCount === 1 ? '' : 's'} (companion
                    videos and .AAE sidecars move together).
                  </>
                )}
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

        <DialogFooter>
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
        </DialogFooter>
    </Dialog>
  );
}
