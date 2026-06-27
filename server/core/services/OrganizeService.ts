import * as fs from 'fs';
import * as path from 'path';
import type {
  CleanupEmptyDirsOptions,
  CleanupEmptyDirsResult,
  DupeScanOptions,
  ImageRepairOptions,
  ImageRepairResult,
  ImageStraightenOptions,
  ImageStraightenResult,
  OrganizeOptions,
  OrganizePlan,
  PhotoRecord,
  RestoreStraightenResult,
  StraightenPhotoResult,
} from '../../../src/shared/types';
import { findDuplicates, resolveDupeScanLocationIds } from '../duplicates';
import {
  applyInPlaceRepair,
  isRepairablePath,
  scanAndRepairImages,
} from '../imageRepair';
import { applyOrganize, isManagedPath, planMoveToFolder, planOrganize } from '../organizer';
import { countLivePhotoBundles } from '../appleMediaBundle';
import { linkLivePhotosForLocation } from '../livePhotoLink';
import { isBackupLocation, isReadOnlyLocation } from '../backups/detect';
import { removeEmptyDirs } from '../emptyDirs';
import { resolvePhotoDiskPath } from '../backups/resolve';
import {
  postFileContentUpdate,
  hasStraightenBackup,
  restoreStraightenBackup,
  scanAndStraightenImages,
  straightenSinglePhoto,
} from '../imageStraighten';
import type { MediaManagerDeps } from './deps';
import type { ScanService } from './ScanService';

export class OrganizeService {
  private dupeScanCancelled = false;
  private dupeScanChain: Promise<unknown> = Promise.resolve();
  private imageRepairCancelled = false;
  private imageRepairChain: Promise<unknown> = Promise.resolve();
  private imageStraightenCancelled = false;
  private imageStraightenChain: Promise<unknown> = Promise.resolve();

  constructor(
    private deps: MediaManagerDeps,
    private scan: ScanService,
  ) {}

  validateManagedFolder(picked: string): void {
    if (!isManagedPath(picked, this.deps.settings.get().locations)) {
      throw new Error('Choose a folder inside one of your managed locations.');
    }
  }

  async createFolder(parentDir: string, name: string): Promise<string> {
    const trimmed = name.trim();
    if (!trimmed || /[<>:"/\\|?*]/.test(trimmed)) {
      throw new Error('Enter a valid folder name.');
    }
    const parent = path.resolve(parentDir);
    if (!isManagedPath(parent, this.deps.settings.get().locations)) {
      throw new Error('Parent folder must be inside a managed location.');
    }
    const dest = path.join(parent, trimmed);
    if (fs.existsSync(dest)) {
      throw new Error('A folder with that name already exists.');
    }
    await fs.promises.mkdir(dest);
    return dest;
  }

  planMoveToFolder(photoIds: string[], destDir: string): OrganizePlan {
    const { index } = this.deps;
    const photos = photoIds
      .map((id) => index.get(id))
      .filter((p): p is NonNullable<typeof p> => !!p);
    if (photos.length === 0) throw new Error('No photos selected.');
    const plan = planMoveToFolder(photos, destDir, this.deps.settings.get().locations, index);
    plan.livePhotoBundleCount = countLivePhotoBundles(photoIds, index);
    for (const move of plan.moves) {
      const photo = photos.find((p) => p.id === move.photoId);
      if (photo && this.scan.isReadOnlyLocationId(photo.locationId)) {
        move.copyOnly = true;
      }
    }
    if (plan.moves.length > 0 && plan.moves.every((m) => m.copyOnly)) {
      plan.copyOnly = true;
    }
    return plan;
  }

  planOrganize(options: OrganizeOptions): OrganizePlan {
    const { index } = this.deps;
    const photos = this.scan.getCandidatesByLocation(options.locationIds);
    const plan = planOrganize(photos, this.deps.settings.get().locations, options, index);
    plan.livePhotoBundleCount = countLivePhotoBundles(
      photos.map((p) => p.id),
      index,
    );
    return plan;
  }

  async cleanupEmptyDirs(options: CleanupEmptyDirsOptions): Promise<CleanupEmptyDirsResult> {
    const locations = this.deps.settings.get().locations;
    const idSet = new Set(options.locationIds);
    let removed = 0;
    for (const location of locations) {
      if (!idSet.has(location.id) || isReadOnlyLocation(location.kind)) continue;
      removed += await removeEmptyDirs(location.path);
    }
    return { removed };
  }

  async applyOrganize(plan: OrganizePlan) {
    const { index, settings, emit } = this.deps;
    const result = await applyOrganize(
      plan,
      index,
      settings.get().locations,
      (p) => emit('organize:progress', p),
      async (photo) => {
        const location = this.scan.getLocationById(photo.locationId);
        return resolvePhotoDiskPath(photo, location);
      },
    );

    const locationIds = new Set<string>();
    for (const move of plan.moves) {
      const photo = index.get(move.photoId);
      if (photo) locationIds.add(photo.locationId);
    }
    for (const locationId of locationIds) {
      const location = this.scan.getLocationById(locationId);
      await linkLivePhotosForLocation(locationId, index, {
        resolvePath: async (photo) => resolvePhotoDiskPath(photo, location),
      });
    }
    index.flush();

    emit('photos:changed', null);
    return result;
  }

  async scanDupes(options: DupeScanOptions) {
    const { index, settings, emit } = this.deps;
    const run = async () => {
      this.dupeScanCancelled = false;
      const locationIds = resolveDupeScanLocationIds(
        settings.get().locations,
        options.locationIds,
      );
      return findDuplicates(
        locationIds,
        index,
        options.includeSimilar,
        options.threshold,
        (p) => emit('dupes:progress', p),
        () => this.dupeScanCancelled,
      );
    };
    const result = this.dupeScanChain.then(run, run);
    this.dupeScanChain = result.then(
      () => undefined,
      (err) => {
        console.error('[OrganizeService] Duplicate scan failed:', err);
      },
    );
    return result;
  }

  cancelDupes(): void {
    this.dupeScanCancelled = true;
  }

  async repairImages(options: ImageRepairOptions = {}): Promise<ImageRepairResult> {
    const { index, settings, emit } = this.deps;
    const run = async () => {
      this.imageRepairCancelled = false;
      let photos: PhotoRecord[];
      if (options.photoIds && options.photoIds.length > 0) {
        photos = this.deps.repositories.catalog.getBatch(options.photoIds).filter((p) => p.kind === 'photo');
      } else {
        photos = this.getRepairCandidates(options.locationIds ?? []);
      }

      const items: { id: string; name: string; path: string }[] = [];
      for (const photo of photos) {
        if (!isRepairablePath(photo.path, photo.kind)) continue;
        const location = settings.get().locations.find((l) => l.id === photo.locationId);
        try {
          const diskPath = await resolvePhotoDiskPath(photo, location);
          items.push({ id: photo.id, name: photo.name, path: diskPath });
        } catch {
          // unreadable path: skip
        }
      }

      const result = await scanAndRepairImages(
        items,
        (p) => emit('repair:progress', p),
        () => this.imageRepairCancelled,
        { force: options.force },
      );

      for (const item of result.items) {
        if (item.status !== 'repaired') continue;
        const photo = index.get(item.id);
        const diskItem = items.find((i) => i.id === item.id);
        if (photo && diskItem) {
          this.postRepairUpdate(photo, diskItem.path);
        }
      }

      if (result.repaired > 0) emit('photos:changed', null);
      return result;
    };
    const result = this.imageRepairChain.then(run, run);
    this.imageRepairChain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  cancelImageRepair(): void {
    this.imageRepairCancelled = true;
  }

  postRepairUpdate(photo: PhotoRecord, diskPath: string): void {
    postFileContentUpdate(this.deps, photo, diskPath);
  }

  async straightenPhoto(photoId: string): Promise<StraightenPhotoResult> {
    const entry = await straightenSinglePhoto(this.deps, this.scan, photoId, {
      allowEdits: true,
      allowReapply: true,
    });
    if (entry.status === 'straightened') {
      this.deps.emit('photos:changed', null);
      return {
        ok: true,
        status: entry.status,
        degreesCw: entry.degreesCw,
        method: entry.method,
        confidence: entry.confidence,
        warning: entry.warning,
      };
    }
    return {
      ok: false,
      status: entry.status,
      reason: entry.reason,
    };
  }

  async restoreStraightenBackup(photoId: string): Promise<RestoreStraightenResult> {
    const result = await restoreStraightenBackup(this.deps, this.scan, photoId);
    if (result.ok) {
      this.deps.emit('photos:changed', null);
    }
    return result;
  }

  async hasStraightenBackup(photoId: string): Promise<boolean> {
    return hasStraightenBackup(this.deps, photoId);
  }

  async straightenImages(options: ImageStraightenOptions = {}): Promise<ImageStraightenResult> {
    const { index, settings, emit } = this.deps;
    const run = async () => {
      this.imageStraightenCancelled = false;
      let photos: PhotoRecord[];
      if (options.photoIds && options.photoIds.length > 0) {
        photos = this.deps.repositories.catalog.getBatch(options.photoIds).filter((p) => p.kind === 'photo');
      } else {
        photos = this.getRepairCandidates(options.locationIds ?? []);
      }

      const items: { id: string; name: string; path: string }[] = [];
      for (const photo of photos) {
        if (!isRepairablePath(photo.path, photo.kind)) continue;
        const location = settings.get().locations.find((l) => l.id === photo.locationId);
        try {
          const diskPath = await resolvePhotoDiskPath(photo, location);
          items.push({ id: photo.id, name: photo.name, path: diskPath });
        } catch {
          // unreadable path: skip
        }
      }

      const result = await scanAndStraightenImages(
        items,
        this.deps,
        this.scan,
        (p) => emit('straighten:progress', p),
        () => this.imageStraightenCancelled,
        { force: options.force },
      );

      if (result.straightened > 0) emit('photos:changed', null);
      return result;
    };
    const result = this.imageStraightenChain.then(run, run);
    this.imageStraightenChain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  cancelImageStraighten(): void {
    this.imageStraightenCancelled = true;
  }

  private getRepairCandidates(locationIds: string[]): PhotoRecord[] {
    const scannableIds = new Set(
      this.deps.settings
        .get()
        .locations.filter((l) => !isBackupLocation(l.kind))
        .map((l) => l.id),
    );
    const targetIds =
      locationIds.length === 0
        ? [...scannableIds]
        : locationIds.filter((id) => scannableIds.has(id));
    if (targetIds.length === 0) return [];
    const result: PhotoRecord[] = [];
    for (const locationId of targetIds) {
      this.deps.index.forEachByLocation(locationId, (p) => {
        if (p.kind === 'photo') result.push(p);
      });
    }
    return result;
  }
}
