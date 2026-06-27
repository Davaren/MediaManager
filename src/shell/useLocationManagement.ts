import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useBackgroundTaskActions } from '../context/BackgroundTasks';
import { isBackupLocation } from '../backupPhotos';
import {
  shouldPromptBackupUnlockOnScanError,
} from '../shared/backupUnlock';
import { locationDisplayName } from '../format';
import { collectChildLocationIds } from '../locations';
import { extractDroppedPaths, hasFileDrop } from '../dropPaths';
import { isElectron } from '../platform';
import type { ManagedLocation, ScanProgress, Settings } from '../shared/types';
import type { LocationContextMenuState } from '../components/LocationContextMenu';

interface UseLocationManagementOptions {
  locations: ManagedLocation[];
  locationFilter: string;
  setLocationFilter: (id: string) => void;
  onNavigateLibrary: () => void;
  requestCatalogSync: (reason: string) => void;
  setSettings: (settings: Settings) => void;
  updateSettings: (patch: (prev: Settings) => Settings) => void;
  onRemoveError?: (message: string) => void;
}

export function useLocationManagement({
  locations,
  locationFilter,
  setLocationFilter,
  onNavigateLibrary,
  requestCatalogSync,
  setSettings,
  updateSettings,
  onRemoveError,
}: UseLocationManagementOptions) {
  const { registerScanErrorHandler } = useBackgroundTaskActions();
  const [unlockQueue, setUnlockQueue] = useState<ManagedLocation[]>([]);
  const unlockTarget = unlockQueue[0] ?? null;
  const [removeLocationTarget, setRemoveLocationTarget] = useState<ManagedLocation | null>(null);
  const [locationDropActive, setLocationDropActive] = useState(false);
  const [locationDropError, setLocationDropError] = useState<string | null>(null);
  const [renamingLocationId, setRenamingLocationId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [locationContextMenu, setLocationContextMenu] = useState<LocationContextMenuState | null>(
    null,
  );
  const [addLocationDialogOpen, setAddLocationDialogOpen] = useState(false);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const locationClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!locationDropError) return;
    const timer = setTimeout(() => setLocationDropError(null), 4000);
    return () => clearTimeout(timer);
  }, [locationDropError]);

  useEffect(() => {
    if (!renamingLocationId) return;
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
  }, [renamingLocationId]);

  const enqueueLockedBackups = useCallback((before: ManagedLocation[], after: ManagedLocation[]) => {
    const beforeIds = new Set(before.map((l) => l.id));
    const newLocked = after.filter(
      (l) =>
        !beforeIds.has(l.id) && l.backupMeta?.encrypted && l.backupMeta?.locked,
    );
    if (newLocked.length === 0) return;
    setUnlockQueue((prev) => {
      const seen = new Set(prev.map((l) => l.id));
      const toAdd = newLocked.filter((l) => !seen.has(l.id));
      return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
    });
  }, []);

  useEffect(() => {
    if (locations.length === 0) return;
    const timer = setTimeout(() => {
      setUnlockQueue((prev) => {
        const seen = new Set(prev.map((l) => l.id));
        const toAdd = locations.filter(
          (l) =>
            isBackupLocation(l) &&
            l.backupMeta?.encrypted &&
            l.backupMeta?.locked &&
            !seen.has(l.id),
        );
        return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [locations]);

  const advanceUnlockQueue = useCallback(() => {
    setUnlockQueue((prev) => prev.slice(1));
  }, []);

  const openUnlockDialogInternal = useCallback((loc: ManagedLocation) => {
    setUnlockQueue((prev) => {
      if (prev.some((l) => l.id === loc.id)) return prev;
      return [...prev, loc];
    });
  }, []);

  const handleScanUnlockPrompt = useCallback(
    (progress: ScanProgress) => {
      if (progress.phase !== 'error' || !progress.error) return;
      const loc = locations.find((l) => l.id === progress.locationId);
      if (
        loc &&
        isBackupLocation(loc) &&
        shouldPromptBackupUnlockOnScanError(loc.backupMeta?.encrypted, progress.error)
      ) {
        updateSettings((prev) => ({
          ...prev,
          locations: prev.locations.map((l) =>
            l.id === progress.locationId
              ? {
                  ...l,
                  backupMeta: { ...l.backupMeta, encrypted: true, locked: true },
                }
              : l,
          ),
        }));
        openUnlockDialogInternal({
          ...loc,
          backupMeta: { ...loc.backupMeta, encrypted: true, locked: true },
        });
      }
    },
    [locations, openUnlockDialogInternal, updateSettings],
  );

  useEffect(() => {
    return registerScanErrorHandler(handleScanUnlockPrompt);
  }, [registerScanErrorHandler, handleScanUnlockPrompt]);

  const addLocation = useCallback(
    (path?: string) => {
      const before = locations;
      api
        .addLocation(path)
        .then((s) => {
          setSettings(s);
          enqueueLockedBackups(before, s.locations);
        })
        .catch((err) => {
          setLocationDropError(err instanceof Error ? err.message : String(err));
        });
    },
    [locations, setSettings, enqueueLockedBackups],
  );

  const addLocationPaths = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) {
        setLocationDropError(
          isElectron()
            ? 'Drop a folder or phone backup to add it.'
            : 'Folder drag and drop is available in the desktop app.',
        );
        return;
      }
      setLocationDropError(null);
      let latest: Settings | null = null;
      let beforeLocations = locations;
      for (const p of paths) {
        try {
          const beforeCount = latest?.locations.length ?? beforeLocations.length;
          latest = await api.addLocation(p);
          setSettings(latest);
          enqueueLockedBackups(beforeLocations, latest.locations);
          beforeLocations = latest.locations;
          if (
            latest.locations.length <= beforeCount &&
            latest.locations.some((loc) => loc.path.toLowerCase() === p.toLowerCase())
          ) {
            setLocationDropError('That location is already added.');
          }
        } catch (err) {
          setLocationDropError(err instanceof Error ? err.message : String(err));
        }
      }
    },
    [locations, enqueueLockedBackups, setSettings],
  );

  const handleLocationDragEnter = useCallback((e: React.DragEvent) => {
    if (!hasFileDrop(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    setLocationDropActive(true);
  }, []);

  const handleLocationDragOver = useCallback((e: React.DragEvent) => {
    if (!hasFileDrop(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    setLocationDropActive(true);
  }, []);

  const handleLocationDragLeave = useCallback((e: React.DragEvent) => {
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setLocationDropActive(false);
  }, []);

  const handleLocationDrop = useCallback(
    (e: React.DragEvent) => {
      if (!hasFileDrop(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      setLocationDropActive(false);
      void addLocationPaths(extractDroppedPaths(e.dataTransfer));
    },
    [addLocationPaths],
  );

  const handleUnlockBackup = useCallback(
    async (password: string, rememberPassword: boolean) => {
      if (!unlockTarget) return;
      const updated = await api.unlockLocation(unlockTarget.id, password, rememberPassword);
      setSettings(updated);
      advanceUnlockQueue();
      requestCatalogSync('location-unlocked');
    },
    [unlockTarget, setSettings, advanceUnlockQueue, requestCatalogSync],
  );

  const confirmRemoveLocation = useCallback(
    async (locationId: string, purgeArtifacts: boolean) => {
      const removedIds = new Set([locationId, ...collectChildLocationIds(locations, locationId)]);
      try {
        const s = await api.removeLocation(locationId, { purgeArtifacts });
        setSettings(s);
        if (removedIds.has(locationFilter)) setLocationFilter('all');
        requestCatalogSync('location-removed');
      } catch (err) {
        onRemoveError?.(err instanceof Error ? err.message : String(err));
      }
    },
    [locations, locationFilter, setLocationFilter, setSettings, requestCatalogSync, onRemoveError],
  );

  const startLocationRename = useCallback((loc: ManagedLocation) => {
    setRenamingLocationId(loc.id);
    setRenameDraft(locationDisplayName(loc));
  }, []);

  const cancelLocationRename = useCallback(() => {
    setRenamingLocationId(null);
    setRenameDraft('');
  }, []);

  const commitLocationRename = useCallback(() => {
    if (!renamingLocationId) return;
    const id = renamingLocationId;
    const label = renameDraft;
    setRenamingLocationId(null);
    setRenameDraft('');
    void api.renameLocation(id, label).then(setSettings);
  }, [renamingLocationId, renameDraft, setSettings]);

  const handleLocationContextMenu = useCallback((e: React.MouseEvent, loc: ManagedLocation) => {
    e.preventDefault();
    setLocationContextMenu({ location: loc, x: e.clientX, y: e.clientY });
  }, []);

  const handleLocationLongPress = useCallback((loc: ManagedLocation) => {
    setLocationContextMenu({ location: loc, x: 0, y: 0, touch: true });
  }, []);

  const handleLocationClick = useCallback(
    (loc: ManagedLocation) => {
      if (renamingLocationId === loc.id) return;
      if (locationClickTimerRef.current) clearTimeout(locationClickTimerRef.current);
      locationClickTimerRef.current = setTimeout(() => {
        if (isBackupLocation(loc) && loc.backupMeta?.locked) {
          openUnlockDialogInternal(loc);
        } else {
          onNavigateLibrary();
          setLocationFilter(loc.id);
        }
        locationClickTimerRef.current = null;
      }, 250);
    },
    [renamingLocationId, onNavigateLibrary, setLocationFilter, openUnlockDialogInternal],
  );

  return {
    unlockTarget,
    removeLocationTarget,
    setRemoveLocationTarget,
    locationDropActive,
    locationDropError,
    renamingLocationId,
    renameDraft,
    setRenameDraft,
    renameInputRef,
    locationClickTimerRef,
    locationContextMenu,
    setLocationContextMenu,
    addLocation,
    addLocationPaths,
    handleLocationDragEnter,
    handleLocationDragOver,
    handleLocationDragLeave,
    handleLocationDrop,
    handleUnlockBackup,
    advanceUnlockQueue,
    openUnlockDialog: openUnlockDialogInternal,
    confirmRemoveLocation,
    startLocationRename,
    cancelLocationRename,
    commitLocationRename,
    handleLocationContextMenu,
    handleLocationLongPress,
    handleLocationClick,
    addLocationDialogOpen,
    setAddLocationDialogOpen,
  };
}
