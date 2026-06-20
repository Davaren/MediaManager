import * as fs from 'fs';
import * as path from 'path';
import type { PhoneCategory } from '../../../../src/shared/types';
import { isBackupLocation } from '../detect';
import { backupDisplayName } from '../backupLocationLabel';
import { sortBackupsNewestFirst } from './dedupKeys';
import { runCategoryPipeline } from './categoryPipeline';
import { resolveBrowsePlatform, writePhoneBrowseHtml, type PhoneBrowseExportData } from './html';
import { createMediaDedupContext } from './mediaDedup';
import { formatExportReadme } from './markdown';
import { sanitizePathSegment, uniqueDirPath } from './sanitize';
import type {
  PhoneBackupExportEngineDeps,
  PhoneBackupExportEngineResult,
  PhoneBackupExportMode,
  PhoneBackupExportRequest,
} from './types';

function throwIfCancelled(isCancelled?: () => boolean): void {
  if (isCancelled?.()) throw new Error('Phone backup export cancelled.');
}

function validateSources(
  sourceLocations: PhoneBackupExportRequest['sourceLocations'],
  mode: 'single' | 'merge',
): void {
  if (sourceLocations.length === 0) {
    throw new Error('Select at least one phone backup.');
  }
  if (mode === 'merge' && sourceLocations.length < 2) {
    throw new Error('Select at least two phone backups to merge.');
  }

  for (const loc of sourceLocations) {
    if (!isBackupLocation(loc.kind)) {
      throw new Error('All selected locations must be phone backups.');
    }
    if (loc.backupMeta?.locked) {
      throw new Error(`Backup "${loc.label ?? loc.path}" is locked. Unlock it first.`);
    }
  }
}

function resolveRootDir(
  mode: 'single' | 'merge',
  parentDir: string,
  sources: PhoneBackupExportRequest['sourceLocations'],
  folderName?: string,
): string {
  if (mode === 'single') {
    const deviceName = backupDisplayName(sources[0]!);
    return uniqueDirPath(parentDir, `${sanitizePathSegment(deviceName)} Export`);
  }
  return uniqueDirPath(
    parentDir,
    sanitizePathSegment(folderName?.trim() ?? '') || 'Merged Backup',
  );
}

async function buildBrowseShell(
  mode: 'single' | 'merge',
  sources: PhoneBackupExportRequest['sourceLocations'],
  folderName: string | undefined,
  deps: PhoneBackupExportEngineDeps,
): Promise<PhoneBrowseExportData> {
  const exportedAt = new Date();
  const sorted = mode === 'merge' ? sortBackupsNewestFirst(sources) : sources;
  const primary = sorted[0]!;
  const browseCategories = new Set<PhoneCategory>();

  for (const loc of sorted) {
    const caps = await deps.phoneBrowser.getCapabilities(loc);
    for (const cat of caps.categories) browseCategories.add(cat);
  }

  const primaryCaps = await deps.phoneBrowser.getCapabilities(primary);

  if (mode === 'single') {
    return {
      device: {
        name: backupDisplayName(primary),
        platform: resolveBrowsePlatform(primary, primaryCaps.platform),
        osVersion: primaryCaps.device?.osVersion ?? primary.backupMeta?.productVersion,
        lastBackupDate:
          primaryCaps.device?.lastBackupDate ??
          (primary.backupMeta?.lastBackupDate
            ? Date.parse(primary.backupMeta.lastBackupDate) || undefined
            : undefined),
      },
      exportedAt,
      categories: [...browseCategories],
      chats: [],
      conversations: [],
      contacts: [],
      calendar: [],
      notes: [],
      mail: [],
      browserHistory: [],
      cameraRoll: [],
      music: [],
    };
  }

  return {
    device: {
      name: sanitizePathSegment(folderName?.trim() ?? '') || 'Merged Backup',
      platform: resolveBrowsePlatform(primary, primaryCaps.platform),
      osVersion: primary.backupMeta?.productVersion,
    },
    exportedAt,
    categories: [...browseCategories],
    chats: [],
    conversations: [],
    contacts: [],
    calendar: [],
    notes: [],
    mail: [],
    browserHistory: [],
    cameraRoll: [],
    music: [],
  };
}

export async function runPhoneBackupExport(
  request: PhoneBackupExportRequest,
  deps: PhoneBackupExportEngineDeps,
): Promise<PhoneBackupExportEngineResult> {
  const { parentDir, folderName, onProgress, isCancelled } = request;
  const mode: PhoneBackupExportMode =
    request.sourceLocations.length >= 2 ? 'merge' : 'single';
  validateSources(request.sourceLocations, mode);
  throwIfCancelled(isCancelled);

  const sources =
    mode === 'merge'
      ? sortBackupsNewestFirst(request.sourceLocations)
      : request.sourceLocations;

  const rootDir = resolveRootDir(mode, parentDir, sources, folderName);
  fs.mkdirSync(rootDir, { recursive: true });

  if (mode === 'merge') {
    onProgress?.({
      phase: 'hashing',
      done: 0,
      total: sources.length,
      label: 'Preparing merge',
    });
  }

  const browseData = await buildBrowseShell(mode, sources, folderName, deps);
  const dedup =
    mode === 'merge' ? createMediaDedupContext(deps.hashStore, deps.getLocation) : undefined;

  const ctx = {
    ...deps,
    mode,
    sources,
    rootDir,
    dedup,
    browseData,
    exported: [] as { category: string; count: number }[],
    errors: [] as { category: string; detail: string }[],
    media: { saved: 0, skippedDupes: 0, failed: 0 },
    onProgress,
    isCancelled,
  };

  await runCategoryPipeline(ctx);
  throwIfCancelled(isCancelled);

  const media = dedup
    ? { saved: dedup.saved, skippedDupes: dedup.skippedDupes, failed: dedup.failed }
    : {
        saved: ctx.media.saved,
        skippedDupes: 0,
        failed: ctx.media.failed,
      };

  const readmeSources =
    mode === 'merge'
      ? sources.map((loc) => ({
          deviceName: backupDisplayName(loc),
          lastBackupDate: loc.backupMeta?.lastBackupDate,
        }))
      : undefined;

  const readme = formatExportReadme({
    mode,
    sources: readmeSources,
    primaryLocation: mode === 'single' ? sources[0] : undefined,
    exportedAt: browseData.exportedAt,
    counts: ctx.exported,
    media,
  });
  fs.writeFileSync(path.join(rootDir, 'README.md'), readme, 'utf8');

  writePhoneBrowseHtml(rootDir, browseData);

  onProgress?.({
    phase: 'done',
    done: 1,
    total: 1,
    label: mode === 'merge' ? 'Merge complete' : 'Export complete',
  });

  return {
    rootDir,
    mode,
    sources: sources.map((loc) => ({
      locationId: loc.id,
      deviceName: backupDisplayName(loc),
    })),
    exported: ctx.exported,
    media,
    errors: ctx.errors,
  };
}
