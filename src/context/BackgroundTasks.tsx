import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { orchestrationBusRef, subscribeOrchestrationBusReady } from '../orchestration/busRef';
import { publishTaskCompletedIfTerminal } from '../orchestration/publishTaskCompleted';
import { api } from '../api';
import { deleteProgressLabel, deleteProgressTitle } from '../deleteCopy';
import { locationDisplayName } from '../format';
import { formatProgressCount } from '../shared/progressLabel';
import {
  createProgressCoalescer,
  isImmediateTaskPatch,
  type ProgressCoalescer,
} from '../shared/coalesceProgress';
import type {
  AnalyzeOptions,
  PhoneBackupExportOptions,
  BackgroundTask,
  PhoneBackupExportResult,
  BackgroundTaskKind,
  BackgroundTaskStatus,
  DupeGroup,
  DupeScanOptions,
  ImageRepairOptions,
  ImageRepairResult,
  ImageStraightenOptions,
  ImageStraightenResult,
  MetadataEmbedScope,
  MetadataEmbedResult,
  ManagedLocation,
  OrganizePlan,
  OrganizeResult,
  ScanProgress,
  SourceScanResult,
  TrashResult,
} from '../shared/types';

type TaskMap = Map<string, BackgroundTask>;

interface BackgroundTasksContextValue {
  tasks: BackgroundTask[];
  visibleTasks: BackgroundTask[];
  runningTasks: BackgroundTask[];
  syncScanLocations: (locations: ManagedLocation[]) => void;
  registerScanErrorHandler: (handler: ((progress: ScanProgress) => void) | null) => () => void;
  startDupeScan: (options: DupeScanOptions) => string;
  startOrganizeApply: (plan: OrganizePlan, title?: string) => string;
  startDupeTrash: (
    ids: string[],
    options?: { title?: string; cleanupEmptyDirs?: boolean; onComplete?: () => void },
  ) => string;
  startAiAnalysis: (options?: AnalyzeOptions, onComplete?: () => void) => string;
  startImageRepair: (options: ImageRepairOptions, onComplete?: () => void) => string;
  startImageStraighten: (options: ImageStraightenOptions, onComplete?: () => void) => string;
  startMetadataEmbed: (scope: MetadataEmbedScope, title?: string, onComplete?: () => void) => string;
  startPhoneBackupExport: (options: PhoneBackupExportOptions, onComplete?: () => void) => string;
  cancelTask: (taskId: string) => void;
  dismissTask: (taskId: string) => void;
  getTask: (taskId: string) => BackgroundTask | undefined;
  findTask: (kind: BackgroundTaskKind, status?: BackgroundTaskStatus) => BackgroundTask | undefined;
}

const BackgroundTasksContext = createContext<BackgroundTasksContextValue | null>(null);

const BackgroundTaskStateContext = createContext<{
  tasks: BackgroundTask[];
  visibleTasks: BackgroundTask[];
  runningTasks: BackgroundTask[];
} | null>(null);

const SourceScanRunningContext = createContext(false);

const BackgroundTaskActionsContext = createContext<Omit<
  BackgroundTasksContextValue,
  'tasks' | 'visibleTasks' | 'runningTasks'
> | null>(null);

function scanProgressLabel(progress: ScanProgress): string {
  switch (progress.phase) {
    case 'syncing-catalog':
      return progress.stepTotal
        ? formatProgressCount(progress.stepDone ?? 0, progress.stepTotal, 'Syncing catalog')
        : 'Syncing catalog';
    case 'linking-live-photos':
      return progress.stepTotal
        ? formatProgressCount(progress.stepDone ?? 0, progress.stepTotal, 'Linking Live Photos')
        : 'Linking Live Photos';
    case 'flushing':
      return 'Saving index';
    case 'done':
      return 'Done';
    default:
      if (progress.found > 0) {
        return formatProgressCount(progress.processed, progress.found, 'Starting scan');
      }
      if (progress.processed > 0) {
        return formatProgressCount(progress.processed, progress.processed);
      }
      return 'Starting scan';
  }
}

function scanTaskTitle(locations: ManagedLocation[], locationId: string): string {
  const location = locations.find((loc) => loc.id === locationId);
  if (!location) return 'Scanning source';
  return `Scanning ${locationDisplayName(location)}`;
}

function createTask(
  kind: BackgroundTaskKind,
  title: string,
  extra: Partial<BackgroundTask> = {},
): BackgroundTask {
  return {
    id: crypto.randomUUID(),
    kind,
    title,
    status: 'running',
    progress: null,
    result: null,
    error: null,
    createdAt: Date.now(),
    dismissed: false,
    ...extra,
  };
}

function scanTaskProgress(progress: ScanProgress): BackgroundTask['progress'] {
  if (progress.phase === 'syncing-catalog' || progress.phase === 'linking-live-photos') {
    const total = progress.stepTotal ?? 1;
    return {
      done: progress.stepDone ?? 0,
      total,
      label: scanProgressLabel(progress),
      detail: progress.currentFolder,
    };
  }
  if (progress.phase === 'flushing') {
    return {
      done: 0,
      total: 1,
      label: scanProgressLabel(progress),
      detail: progress.currentFolder,
    };
  }
  const total = progress.found > 0 ? progress.found : Math.max(progress.processed, 1);
  return {
    done: progress.processed,
    total,
    label: scanProgressLabel(progress),
    detail: progress.currentFolder,
  };
}

function updateTask(map: TaskMap, id: string, patch: Partial<BackgroundTask>): TaskMap {
  const task = map.get(id);
  if (!task) return map;
  const next = new Map(map);
  next.set(id, { ...task, ...patch });
  return next;
}

export function BackgroundTasksProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = useState<TaskMap>(new Map());
  const [sourceScanRunning, setSourceScanRunning] = useState(false);
  const activeDupeScanId = useRef<string | null>(null);
  const activeOrganizeId = useRef<string | null>(null);
  const activeAiAnalysisId = useRef<string | null>(null);
  const activeImageRepairId = useRef<string | null>(null);
  const activeImageStraightenId = useRef<string | null>(null);
  const activeMetadataEmbedId = useRef<string | null>(null);
  const activePhoneBackupExportId = useRef<string | null>(null);
  const activeSourceScanIds = useRef<Map<string, string>>(new Map());
  const scanLocationsRef = useRef<ManagedLocation[]>([]);
  const scanErrorHandlerRef = useRef<((progress: ScanProgress) => void) | null>(null);
  const cancelledIds = useRef<Set<string>>(new Set());
  const tasksRef = useRef<TaskMap>(tasks);
  tasksRef.current = tasks;
  const coalescerRef = useRef<ProgressCoalescer | null>(null);

  const syncScanLocations = useCallback((locations: ManagedLocation[]) => {
    scanLocationsRef.current = locations;
  }, []);

  const syncSourceScanRunningFlag = useCallback(() => {
    const running = activeSourceScanIds.current.size > 0;
    setSourceScanRunning((prev) => (prev === running ? prev : running));
  }, []);

  const registerScanErrorHandler = useCallback((handler: ((progress: ScanProgress) => void) | null) => {
    scanErrorHandlerRef.current = handler;
    return () => {
      if (scanErrorHandlerRef.current === handler) {
        scanErrorHandlerRef.current = null;
      }
    };
  }, []);

  const applyTaskPatches = useCallback((patches: Map<string, Partial<BackgroundTask>>) => {
    setTasks((prev) => {
      let next = prev;
      for (const [id, patch] of patches) {
        const before = next.get(id);
        next = updateTask(next, id, patch);
        const after = next.get(id);
        if (after) publishTaskCompletedIfTerminal(before, after);
      }
      return next;
    });
  }, []);

  const patchTask = useCallback((id: string, patch: Partial<BackgroundTask>) => {
    if (isImmediateTaskPatch(patch)) {
      coalescerRef.current?.flush();
      setTasks((prev) => {
        const before = prev.get(id);
        const next = updateTask(prev, id, patch);
        const after = next.get(id);
        if (after) publishTaskCompletedIfTerminal(before, after);
        return next;
      });
      return;
    }
    coalescerRef.current?.queue(id, patch);
  }, []);

  useEffect(() => {
    const coalescer = createProgressCoalescer(applyTaskPatches);
    coalescerRef.current = coalescer;
    return () => {
      coalescer.dispose();
      coalescerRef.current = null;
    };
  }, [applyTaskPatches]);

  useEffect(() => {
    let unsubs: Array<() => void> = [];

    const attach = () => {
      unsubs.forEach((u) => u());
      unsubs = [];
      const bus = orchestrationBusRef.current;
      if (!bus) return;

      unsubs.push(
        bus.onTopic('task.dupeProgress', (p) => {
          const id = activeDupeScanId.current;
          if (!id) return;
          const task = tasksRef.current.get(id);
          if (!task || task.status !== 'running') return;
          const label =
            p.phase === 'grouping'
              ? 'Comparing photos'
              : p.phase === 'done'
                ? 'Done'
                : p.workTotal && p.workTotal > 0
                  ? 'Hashing photos'
                  : 'Checking photos';
          patchTask(id, {
            progress: {
              done: p.done,
              total: p.total,
              label,
              workDone: p.workDone,
              workTotal: p.workTotal,
            },
          });
        }),
        bus.onTopic('task.organizeProgress', (p) => {
          const id = activeOrganizeId.current;
          if (!id) return;
          const task = tasksRef.current.get(id);
          if (!task || task.status !== 'running') return;
          patchTask(id, {
            progress: { done: p.done, total: p.total, label: 'Moving files' },
          });
        }),
        bus.onTopic('task.aiProgress', (p) => {
          let id = activeAiAnalysisId.current;
          if (!id) {
            for (const task of tasksRef.current.values()) {
              if (task.kind === 'ai-analysis' && task.status === 'running') {
                id = task.id;
                activeAiAnalysisId.current = id;
                break;
              }
            }
          }
          if (!id) return;
          const task = tasksRef.current.get(id);
          if (!task || task.status !== 'running') return;
          const label =
            p.label ??
            (p.phase === 'loading-models'
              ? 'Loading models'
              : p.phase === 'photo-done'
                ? 'Updating library'
                : 'Analyzing');
          patchTask(id, {
            progress: {
              done: p.done ?? 0,
              total: p.total ?? 0,
              label,
              detail:
                p.phase === 'analyzing' || p.phase === 'photo-done' ? label : undefined,
            },
          });
        }),
        bus.onTopic('task.repairProgress', (p) => {
          const id = activeImageRepairId.current;
          if (!id) return;
          const task = tasksRef.current.get(id);
          if (!task || task.status !== 'running') return;
          patchTask(id, {
            progress: {
              done: p.done,
              total: p.total,
              label: p.label ?? (p.phase === 'repairing' ? 'Repairing photos' : 'Checking photos'),
            },
          });
        }),
        bus.onTopic('task.straightenProgress', (p) => {
          const id = activeImageStraightenId.current;
          if (!id) return;
          const task = tasksRef.current.get(id);
          if (!task || task.status !== 'running') return;
          patchTask(id, {
            progress: {
              done: p.done,
              total: p.total,
              label: p.label ?? 'Straightening photos',
            },
          });
        }),
        bus.onTopic('task.metadataEmbedProgress', (p) => {
          const id = activeMetadataEmbedId.current;
          if (!id) return;
          const task = tasksRef.current.get(id);
          if (!task || task.status !== 'running') return;
          patchTask(id, {
            progress: {
              done: p.done,
              total: p.total,
              label: p.label ?? 'Embedding metadata',
            },
          });
        }),
        bus.onTopic('task.phoneBackupExportProgress', (p) => {
          const id = activePhoneBackupExportId.current;
          if (!id) return;
          const task = tasksRef.current.get(id);
          if (!task || task.status !== 'running') return;
          patchTask(id, {
            progress: {
              done: p.done,
              total: p.total,
              label: p.label ?? (task.title.includes('Merging') ? 'Merging backups' : 'Exporting backup'),
            },
          });
        }),
        bus.onTopic('task.scanProgress', (p) => {
          if (p.phase === 'error') {
            scanErrorHandlerRef.current?.(p);
            const taskId = activeSourceScanIds.current.get(p.locationId);
            if (!taskId) return;
            activeSourceScanIds.current.delete(p.locationId);
            syncSourceScanRunningFlag();
            patchTask(taskId, {
              status: 'failed',
              error: p.error ?? 'Scan failed',
              progress: {
                done: 0,
                total: 1,
                label: 'Scan failed',
              },
            });
            return;
          }

          if (p.phase === 'cancelled') {
            const taskId = activeSourceScanIds.current.get(p.locationId);
            if (!taskId) return;
            activeSourceScanIds.current.delete(p.locationId);
            syncSourceScanRunningFlag();
            const total = p.found > 0 ? p.found : Math.max(p.processed, 1);
            patchTask(taskId, {
              status: 'cancelled',
              result: { found: p.found, processed: p.processed },
              progress: {
                done: p.processed,
                total,
                label: 'Cancelled',
              },
            });
            return;
          }

          if (p.phase === 'done') {
            const taskId = activeSourceScanIds.current.get(p.locationId);
            if (!taskId) return;
            activeSourceScanIds.current.delete(p.locationId);
            syncSourceScanRunningFlag();
            const result: SourceScanResult = { found: p.found, processed: p.processed };
            const total = p.found > 0 ? p.found : Math.max(p.processed, 1);
            patchTask(taskId, {
              status: 'completed',
              result,
              progress: {
                done: p.processed,
                total,
                label: 'Done',
              },
            });
            return;
          }

          let taskId = activeSourceScanIds.current.get(p.locationId);
          if (!taskId) {
            coalescerRef.current?.flush();
            const task = createTask(
              'source-scan',
              scanTaskTitle(scanLocationsRef.current, p.locationId),
              { locationId: p.locationId },
            );
            taskId = task.id;
            activeSourceScanIds.current.set(p.locationId, taskId);
            syncSourceScanRunningFlag();
            setTasks((prev) =>
              new Map(prev).set(taskId!, {
                ...task,
                progress: scanTaskProgress(p),
              }),
            );
            return;
          }

          const task = tasksRef.current.get(taskId);
          if (!task || task.status !== 'running') return;
          patchTask(taskId, {
            title: scanTaskTitle(scanLocationsRef.current, p.locationId),
            progress: scanTaskProgress(p),
          });
        }),
      );
    };

    attach();
    const unsubReady = subscribeOrchestrationBusReady(attach);
    return () => {
      unsubReady();
      unsubs.forEach((u) => u());
    };
  }, [patchTask]);

  const startDupeScan = useCallback(
    (options: DupeScanOptions): string => {
      const existing = [...tasksRef.current.values()].find(
        (t) => t.kind === 'dupe-scan' && t.status === 'running',
      );
      if (existing) return existing.id;

      const task = createTask('dupe-scan', 'Scanning for duplicates');
      activeDupeScanId.current = task.id;
      setTasks((prev) =>
        new Map(prev).set(task.id, {
          ...task,
          progress: { done: 0, total: 0, label: 'Starting scan' },
        }),
      );

      void (async () => {
        try {
          const result = await api.scanDupes(options);
          if (cancelledIds.current.has(task.id)) return;
          if (activeDupeScanId.current === task.id) activeDupeScanId.current = null;
          patchTask(task.id, {
            status: 'completed',
            result,
            progress: { done: 1, total: 1, label: 'Done' },
          });
        } catch (err) {
          if (cancelledIds.current.has(task.id)) return;
          patchTask(task.id, {
            status: 'failed',
            error: String(err instanceof Error ? err.message : err),
          });
        } finally {
          if (activeDupeScanId.current === task.id) activeDupeScanId.current = null;
        }
      })();

      return task.id;
    },
    [patchTask],
  );

  const startOrganizeApply = useCallback(
    (plan: OrganizePlan, title?: string): string => {
      const existing = [...tasksRef.current.values()].find(
        (t) => t.kind === 'organize-apply' && t.status === 'running',
      );
      if (existing) return existing.id;

      const count = plan.moves.length;
      const copying = plan.copyOnly === true;
      const task = createTask(
        'organize-apply',
        title ??
          (copying
            ? count === 1
              ? 'Copying 1 file'
              : `Copying ${count} files`
            : count === 1
              ? 'Organizing 1 file'
              : `Organizing ${count} files`),
      );
      activeOrganizeId.current = task.id;
      setTasks((prev) =>
        new Map(prev).set(task.id, {
          ...task,
          progress: { done: 0, total: count, label: copying ? 'Copying files' : 'Moving files' },
        }),
      );

      void (async () => {
        try {
          const result = await api.applyOrganize(plan);
          patchTask(task.id, {
            status: 'completed',
            result,
            progress: { done: count, total: count, label: 'Done' },
          });
        } catch (err) {
          patchTask(task.id, {
            status: 'failed',
            error: String(err instanceof Error ? err.message : err),
          });
        } finally {
          if (activeOrganizeId.current === task.id) activeOrganizeId.current = null;
        }
      })();

      return task.id;
    },
    [patchTask],
  );

  const startDupeTrash = useCallback(
    (
      ids: string[],
      options?: { title?: string; cleanupEmptyDirs?: boolean; onComplete?: () => void },
    ): string => {
      const task = createTask(
        'dupe-trash',
        options?.title ?? deleteProgressTitle(ids.length),
      );
      setTasks((prev) =>
        new Map(prev).set(task.id, {
          ...task,
          progress: { done: 0, total: ids.length, label: deleteProgressLabel() },
        }),
      );

      void (async () => {
        try {
          const result = await api.trashPhotos(ids, {
            cleanupEmptyDirs: options?.cleanupEmptyDirs,
          });
          patchTask(task.id, {
            status: 'completed',
            result,
            progress: { done: ids.length, total: ids.length, label: 'Done' },
          });
          options?.onComplete?.();
        } catch (err) {
          patchTask(task.id, {
            status: 'failed',
            error: String(err instanceof Error ? err.message : err),
          });
        }
      })();

      return task.id;
    },
    [patchTask],
  );

  const startAiAnalysis = useCallback(
    (options?: AnalyzeOptions, onComplete?: () => void): string => {
      for (const task of tasksRef.current.values()) {
        if (task.kind === 'ai-analysis' && task.status === 'running') {
          cancelledIds.current.add(task.id);
          patchTask(task.id, { status: 'cancelled' });
        }
      }

      const task = createTask('ai-analysis', 'AI photo analysis');
      activeAiAnalysisId.current = task.id;
      setTasks((prev) =>
        new Map(prev).set(task.id, {
          ...task,
          progress: { done: 0, total: 0, label: 'Starting' },
        }),
      );

      void (async () => {
        try {
          const result = await api.startAnalysis(options);
          if (cancelledIds.current.has(task.id)) return;
          patchTask(task.id, {
            status: 'completed',
            result,
            progress: { done: 1, total: 1, label: 'Done' },
          });
          onComplete?.();
        } catch (err) {
          if (cancelledIds.current.has(task.id)) return;
          patchTask(task.id, {
            status: 'failed',
            error: String(err instanceof Error ? err.message : err),
          });
        } finally {
          if (activeAiAnalysisId.current === task.id) activeAiAnalysisId.current = null;
        }
      })();

      return task.id;
    },
    [patchTask],
  );

  const startImageRepair = useCallback(
    (options: ImageRepairOptions, onComplete?: () => void): string => {
      const existing = [...tasksRef.current.values()].find(
        (t) => t.kind === 'image-repair' && t.status === 'running',
      );
      if (existing) return existing.id;

      const task = createTask('image-repair', 'Repairing photos');
      activeImageRepairId.current = task.id;
      setTasks((prev) =>
        new Map(prev).set(task.id, {
          ...task,
          progress: { done: 0, total: 0, label: 'Starting repair' },
        }),
      );

      void (async () => {
        try {
          const result = await api.repairImages(options);
          if (cancelledIds.current.has(task.id)) return;
          if (activeImageRepairId.current === task.id) activeImageRepairId.current = null;
          patchTask(task.id, {
            status: 'completed',
            result,
            progress: { done: 1, total: 1, label: 'Done' },
          });
          onComplete?.();
        } catch (err) {
          if (cancelledIds.current.has(task.id)) return;
          patchTask(task.id, {
            status: 'failed',
            error: String(err instanceof Error ? err.message : err),
          });
        } finally {
          if (activeImageRepairId.current === task.id) activeImageRepairId.current = null;
        }
      })();

      return task.id;
    },
    [patchTask],
  );

  const startImageStraighten = useCallback(
    (options: ImageStraightenOptions, onComplete?: () => void): string => {
      const existing = [...tasksRef.current.values()].find(
        (t) => t.kind === 'image-straighten' && t.status === 'running',
      );
      if (existing) return existing.id;

      const task = createTask('image-straighten', 'Straightening photos');
      activeImageStraightenId.current = task.id;
      setTasks((prev) =>
        new Map(prev).set(task.id, {
          ...task,
          progress: { done: 0, total: 0, label: 'Starting straighten' },
        }),
      );

      void (async () => {
        try {
          const result = await api.straightenImages?.(options);
          if (!result) {
            throw new Error('Image straighten is unavailable — restart the app after updating.');
          }
          if (cancelledIds.current.has(task.id)) return;
          if (activeImageStraightenId.current === task.id) activeImageStraightenId.current = null;
          patchTask(task.id, {
            status: 'completed',
            result,
            progress: { done: 1, total: 1, label: 'Done' },
          });
          onComplete?.();
        } catch (err) {
          if (cancelledIds.current.has(task.id)) return;
          patchTask(task.id, {
            status: 'failed',
            error: String(err instanceof Error ? err.message : err),
          });
        } finally {
          if (activeImageStraightenId.current === task.id) activeImageStraightenId.current = null;
        }
      })();

      return task.id;
    },
    [patchTask],
  );

  const startMetadataEmbed = useCallback(
    (scope: MetadataEmbedScope, title?: string, onComplete?: () => void): string => {
      const existing = [...tasksRef.current.values()].find(
        (t) => t.kind === 'metadata-embed' && t.status === 'running',
      );
      if (existing) return existing.id;

      const task = createTask('metadata-embed', title ?? 'Embed metadata');
      activeMetadataEmbedId.current = task.id;
      setTasks((prev) =>
        new Map(prev).set(task.id, {
          ...task,
          progress: { done: 0, total: 0, label: 'Starting embed' },
        }),
      );

      void (async () => {
        try {
          const result = await api.embedPhotos(scope);
          if (cancelledIds.current.has(task.id)) return;
          if (activeMetadataEmbedId.current === task.id) activeMetadataEmbedId.current = null;
          patchTask(task.id, {
            status: 'completed',
            result,
            progress: { done: 1, total: 1, label: 'Done' },
          });
          onComplete?.();
        } catch (err) {
          if (cancelledIds.current.has(task.id)) return;
          patchTask(task.id, {
            status: 'failed',
            error: String(err instanceof Error ? err.message : err),
          });
        } finally {
          if (activeMetadataEmbedId.current === task.id) activeMetadataEmbedId.current = null;
        }
      })();

      return task.id;
    },
    [patchTask],
  );

  const startPhoneBackupExport = useCallback(
    (options: PhoneBackupExportOptions, onComplete?: () => void): string => {
      const existing = [...tasksRef.current.values()].find(
        (t) => t.kind === 'phone-backup-export' && t.status === 'running',
      );
      if (existing) return existing.id;

      const isMerge = options.sourceLocationIds.length >= 2;
      const task = createTask(
        'phone-backup-export',
        isMerge ? 'Merging phone backups' : 'Exporting phone backup',
      );
      activePhoneBackupExportId.current = task.id;
      setTasks((prev) =>
        new Map(prev).set(task.id, {
          ...task,
          progress: {
            done: 0,
            total: 0,
            label: isMerge ? 'Starting merge' : 'Starting export',
          },
        }),
      );

      void (async () => {
        try {
          const result = await api.exportPhoneBackups(options);
          if (cancelledIds.current.has(task.id)) return;
          if (activePhoneBackupExportId.current === task.id) {
            activePhoneBackupExportId.current = null;
          }
          patchTask(task.id, {
            status: 'completed',
            result,
            progress: { done: 1, total: 1, label: 'Done' },
          });
          onComplete?.();
        } catch (err) {
          if (cancelledIds.current.has(task.id)) return;
          patchTask(task.id, {
            status: 'failed',
            error: String(err instanceof Error ? err.message : err),
          });
        } finally {
          if (activePhoneBackupExportId.current === task.id) {
            activePhoneBackupExportId.current = null;
          }
        }
      })();

      return task.id;
    },
    [patchTask],
  );

  const cancelTask = useCallback(
    (taskId: string) => {
      const task = tasksRef.current.get(taskId);
      if (!task || task.status !== 'running') return;
      cancelledIds.current.add(taskId);
      if (task.kind === 'dupe-scan') void api.cancelDupes();
      if (task.kind === 'ai-analysis') void api.cancelAnalysis();
      if (task.kind === 'image-repair' && api.cancelImageRepair) void api.cancelImageRepair();
      if (task.kind === 'image-straighten' && api.cancelImageStraighten) void api.cancelImageStraighten();
      if (task.kind === 'metadata-embed' && api.cancelEmbedMetadata) void api.cancelEmbedMetadata();
      if (task.kind === 'phone-backup-export') {
        void api.cancelPhoneBackupExport();
      }
      if (task.kind === 'source-scan' && task.locationId) {
        void api.cancelLocationScan(task.locationId);
        activeSourceScanIds.current.delete(task.locationId);
        syncSourceScanRunningFlag();
      }
      patchTask(taskId, { status: 'cancelled' });
    },
    [patchTask, syncSourceScanRunningFlag],
  );

  const dismissTask = useCallback((taskId: string) => {
    patchTask(taskId, { dismissed: true });
  }, [patchTask]);

  const getTask = useCallback((taskId: string) => tasksRef.current.get(taskId), []);

  const findTask = useCallback(
    (kind: BackgroundTaskKind, status?: BackgroundTaskStatus) => {
      for (const task of tasksRef.current.values()) {
        if (task.kind === kind && (!status || task.status === status)) return task;
      }
      return undefined;
    },
    [],
  );

  const taskList = useMemo(() => [...tasks.values()].sort((a, b) => b.createdAt - a.createdAt), [tasks]);
  const visibleTasks = useMemo(
    () => taskList.filter((t) => !t.dismissed),
    [taskList],
  );
  const runningTasks = useMemo(
    () => visibleTasks.filter((t) => t.status === 'running'),
    [visibleTasks],
  );

  const actionsValue = useMemo(
    () => ({
      syncScanLocations,
      registerScanErrorHandler,
      startDupeScan,
      startOrganizeApply,
      startDupeTrash,
      startAiAnalysis,
      startImageRepair,
      startImageStraighten,
      startMetadataEmbed,
      startPhoneBackupExport,
      cancelTask,
      dismissTask,
      getTask,
      findTask,
    }),
    [
      syncScanLocations,
      registerScanErrorHandler,
      startDupeScan,
      startOrganizeApply,
      startDupeTrash,
      startAiAnalysis,
      startImageRepair,
      startImageStraighten,
      startMetadataEmbed,
      startPhoneBackupExport,
      cancelTask,
      dismissTask,
      getTask,
      findTask,
    ],
  );

  const stateValue = useMemo(
    () => ({ tasks: taskList, visibleTasks, runningTasks }),
    [taskList, visibleTasks, runningTasks],
  );

  const value = useMemo(
    () => ({
      ...stateValue,
      ...actionsValue,
    }),
    [stateValue, actionsValue],
  );

  return (
    <BackgroundTaskActionsContext.Provider value={actionsValue}>
      <SourceScanRunningContext.Provider value={sourceScanRunning}>
        <BackgroundTaskStateContext.Provider value={stateValue}>
          <BackgroundTasksContext.Provider value={value}>{children}</BackgroundTasksContext.Provider>
        </BackgroundTaskStateContext.Provider>
      </SourceScanRunningContext.Provider>
    </BackgroundTaskActionsContext.Provider>
  );
}

export function useBackgroundTaskState() {
  const ctx = useContext(BackgroundTaskStateContext);
  if (!ctx) throw new Error('useBackgroundTaskState must be used within BackgroundTasksProvider');
  return ctx;
}

export function useBackgroundTaskActions() {
  const ctx = useContext(BackgroundTaskActionsContext);
  if (!ctx) throw new Error('useBackgroundTaskActions must be used within BackgroundTasksProvider');
  return ctx;
}

export function useVisibleTaskCount(): number {
  return useBackgroundTaskState().visibleTasks.length;
}

export function useBackgroundTasks(): BackgroundTasksContextValue {
  const ctx = useContext(BackgroundTasksContext);
  if (!ctx) throw new Error('useBackgroundTasks must be used within BackgroundTasksProvider');
  return ctx;
}

/** Whether any source scan is active — updates on start/stop only, not per progress tick. */
export function useSourceScanRunning(): boolean {
  return useContext(SourceScanRunningContext);
}

export type { DupeGroup, OrganizeResult, TrashResult };
