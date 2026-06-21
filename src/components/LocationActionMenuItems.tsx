import { isBackupLocation } from '../backupPhotos';
import type { ManagedLocation } from '../shared/types';
import { MenuItem } from './ui/Menu';
import ActionSheet, { ActionSheetButton } from './ui/ActionSheet';

export interface LocationActionHandlers {
  location: ManagedLocation;
  onBrowseMedia: (location: ManagedLocation) => void;
  onOpenPhoneBrowser: (location: ManagedLocation) => void;
  onExportBackup: (location: ManagedLocation) => void;
  onMergeBackups?: (location: ManagedLocation) => void;
  canMergeBackups?: boolean;
  onRename: (location: ManagedLocation) => void;
  onRescan: (location: ManagedLocation) => void;
  onUnlock: (location: ManagedLocation) => void;
  onRemove: (location: ManagedLocation) => void;
  onClose: () => void;
}

function runAction(handlers: LocationActionHandlers, action: () => void) {
  action();
  handlers.onClose();
}

export function LocationActionMenuItems(handlers: LocationActionHandlers) {
  const { location } = handlers;
  const locked = !!location.backupMeta?.locked;
  const isBackup = isBackupLocation(location);
  const select = (action: () => void) => () => runAction(handlers, action);

  return (
    <>
      {isBackup && (
        <>
          <MenuItem
            title={locked ? 'Unlock backup first' : undefined}
            onSelect={select(() =>
              locked ? handlers.onUnlock(location) : handlers.onBrowseMedia(location),
            )}
          >
            Browse media
          </MenuItem>
          <MenuItem
            disabled={locked}
            title={locked ? 'Unlock backup first' : undefined}
            onSelect={select(() => handlers.onOpenPhoneBrowser(location))}
          >
            Open phone browser
          </MenuItem>
          <MenuItem
            disabled={locked}
            title={locked ? 'Unlock backup first' : undefined}
            onSelect={select(() => handlers.onExportBackup(location))}
          >
            Export backup…
          </MenuItem>
          {handlers.canMergeBackups && handlers.onMergeBackups && (
            <MenuItem
              disabled={locked}
              title={locked ? 'Unlock backup first' : undefined}
              onSelect={select(() => handlers.onMergeBackups!(location))}
            >
              Merge backups…
            </MenuItem>
          )}
        </>
      )}
      {locked && (
        <MenuItem onSelect={select(() => handlers.onUnlock(location))}>Unlock backup…</MenuItem>
      )}
      <MenuItem onSelect={select(() => handlers.onRename(location))}>Rename…</MenuItem>
      <MenuItem
        disabled={locked}
        title={locked ? 'Unlock backup first' : undefined}
        onSelect={select(() => handlers.onRescan(location))}
      >
        Rescan
      </MenuItem>
      <MenuItem variant="danger" onSelect={select(() => handlers.onRemove(location))}>
        Remove location…
      </MenuItem>
    </>
  );
}

export function LocationActionSheet({
  handlers,
  title,
}: {
  handlers: LocationActionHandlers;
  title: string;
}) {
  const { location, onClose } = handlers;
  const locked = !!location.backupMeta?.locked;
  const isBackup = isBackupLocation(location);
  const select = (action: () => void) => () => runAction(handlers, action);

  return (
    <ActionSheet open title={title} onClose={onClose}>
      {isBackup && (
        <>
          <ActionSheetButton
            onClick={select(() =>
              locked ? handlers.onUnlock(location) : handlers.onBrowseMedia(location),
            )}
          >
            Browse media
          </ActionSheetButton>
          <ActionSheetButton
            onClick={() => {
              if (locked) return;
              runAction(handlers, () => handlers.onOpenPhoneBrowser(location));
            }}
          >
            Open phone browser
          </ActionSheetButton>
          <ActionSheetButton
            onClick={() => {
              if (locked) return;
              runAction(handlers, () => handlers.onExportBackup(location));
            }}
          >
            Export backup…
          </ActionSheetButton>
          {handlers.canMergeBackups && handlers.onMergeBackups && (
            <ActionSheetButton
              onClick={() => {
                if (locked) return;
                runAction(handlers, () => handlers.onMergeBackups!(location));
              }}
            >
              Merge backups…
            </ActionSheetButton>
          )}
        </>
      )}
      {locked && (
        <ActionSheetButton onClick={select(() => handlers.onUnlock(location))}>
          Unlock backup…
        </ActionSheetButton>
      )}
      <ActionSheetButton onClick={select(() => handlers.onRename(location))}>Rename…</ActionSheetButton>
      <ActionSheetButton
        onClick={() => {
          if (locked) return;
          runAction(handlers, () => handlers.onRescan(location));
        }}
      >
        Rescan
      </ActionSheetButton>
      <ActionSheetButton onClick={select(() => handlers.onRemove(location))}>
        Remove location…
      </ActionSheetButton>
    </ActionSheet>
  );
}
