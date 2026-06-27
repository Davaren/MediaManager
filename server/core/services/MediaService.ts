import * as fs from 'fs';
import * as path from 'path';
import type {
  EditorSavePayload,
  ExportOptions,
  TrashOptions,
  TrashResult,
} from '../../../src/shared/types';
import {
  exportImage,
  hasEdits,
  loadBaseImage,
  loadProject,
  readProject,
  renderPath,
  resolveEffectivePhotoPath,
  revertProject,
  saveProject,
} from '../edits';
import { getMetadataStore } from '../metadata';
import { syncPhotoCatalogRow } from '../library/queryIndex';
import { readScanEmbeddedHints } from '../scanEmbedded';
import {
  discoverAaeSidecars,
  expandPhotoIdsForBundle,
  resolveBundleMembers,
} from '../appleMediaBundle';
import { getMotionVideoPath } from '../motionPhotoExtract';
import { getHeicDisplayPath, isHeicPath } from '../heic';
import { getTiffDisplayPath, isTiffPath } from '../tiff';
import { guessMediaContentType } from '../mediaServe';
import { needsVideoTranscodeForPlayback } from '../../../src/shared/mediaKind';
import { getVideoDisplayPath } from '../videoDisplay';
import { getFaceCrop } from '../ai/faceCrop';
import { getFacesStore } from '../ai/facesStore';
import {
  hasPersonAvatar,
  generatePersonAvatar,
  personAvatarPath,
} from '../ai/personAvatar';
import { getPeopleStore } from '../ai/peopleStore';
import { normalizeAiSettings } from '../ai/aiSettingsMigration';
import { refreshFacesForPhoto } from '../imageStraighten';
import { resolvePhotoDiskPath } from '../backups/resolve';
import { getTempDir } from '../paths';
import { removeEmptyDirs } from '../emptyDirs';
import { photoId } from '../scanner';
import { getThumbnail } from '../thumbnails';
import type { MediaManagerDeps } from './deps';
import type { MediaFileResult } from './types';
import type { OrganizeService } from './OrganizeService';
import type { ScanService } from './ScanService';
import { applyPhotoChanges } from '../photoChangePipeline';

export class MediaService {
  constructor(
    private deps: MediaManagerDeps,
    private scan: ScanService,
    private organize: OrganizeService,
  ) {}

  hasEdits(photoId: string): boolean {
    return hasEdits(photoId);
  }

  getEditProject(photoId: string) {
    try {
      return loadProject(photoId);
    } catch (err) {
      console.warn(`[PhotoManager] Ignoring corrupt edit project for ${photoId}:`, err);
      return null;
    }
  }

  saveEditProject(payload: EditorSavePayload): boolean {
    const prior = readProject(payload.project.photoId);
    saveProject(payload);

    const photo = this.deps.index.get(payload.project.photoId);
    const geometryChanged =
      !prior ||
      prior.width !== payload.project.width ||
      prior.height !== payload.project.height ||
      (photo !== undefined &&
        (photo.width !== payload.project.width || photo.height !== payload.project.height));

    if (photo) {
      applyPhotoChanges(
        this.deps,
        [
          {
            photoId: photo.id,
            scope: geometryChanged ? 'geometry' : 'edit-overlay',
            nextRecord: geometryChanged
              ? {
                  ...photo,
                  width: payload.project.width,
                  height: payload.project.height,
                }
              : photo,
            clearThumbnail: true,
            clearDisplayCache: true,
          },
        ],
        { emit: !geometryChanged, flush: !geometryChanged },
      );
    }

    if (geometryChanged && photo) {
      const location = this.deps.settings.getLocation(photo.locationId);
      void resolvePhotoDiskPath(photo, location)
        .then((diskPath) =>
          refreshFacesForPhoto(
            this.deps,
            this.deps.index.get(payload.project.photoId) ?? photo,
            diskPath,
            normalizeAiSettings(this.deps.settings.get().ai),
          ),
        )
        .finally(() => {
          applyPhotoChanges(
            this.deps,
            [
              {
                photoId: payload.project.photoId,
                scope: 'geometry',
                refreshSummary: true,
                scheduleReviewRebuild: true,
              },
            ],
            { emit: true, flush: true },
          );
        });
      return true;
    }

    if (!photo) {
      this.deps.emit('photos:changed', null);
    }
    return true;
  }

  revertEdits(photoId: string): boolean {
    const hadEdits = hasEdits(photoId);
    revertProject(photoId);

    const photo = this.deps.index.get(photoId);
    if (photo) {
      applyPhotoChanges(
        this.deps,
        [
          {
            photoId,
            scope: hadEdits ? 'geometry' : 'edit-overlay',
            nextRecord: photo,
            clearThumbnail: true,
            clearDisplayCache: true,
            clearHashes: true,
          },
        ],
        { emit: !hadEdits, flush: !hadEdits },
      );
    }

    if (hadEdits && photo) {
      const location = this.deps.settings.getLocation(photo.locationId);
      void resolvePhotoDiskPath(photo, location)
        .then((diskPath) =>
          refreshFacesForPhoto(
            this.deps,
            this.deps.index.get(photoId) ?? photo,
            diskPath,
            normalizeAiSettings(this.deps.settings.get().ai),
          ),
        )
        .finally(() => {
          applyPhotoChanges(
            this.deps,
            [{ photoId, scope: 'geometry', refreshSummary: true, scheduleReviewRebuild: true }],
            { emit: true, flush: true },
          );
        });
    } else {
      if (!photo) {
        this.deps.emit('photos:changed', null);
      }
    }
    return true;
  }

  getEditBaseUrl(photoId: string): string {
    const photo = this.deps.index.get(photoId);
    if (!photo) throw new Error('Photo not found');
    return `edit-base://photo/${photoId}`;
  }

  async exportEditedImage(options: ExportOptions) {
    const { index, settings, emit } = this.deps;
    const photo = index.get(options.photoId);
    if (!photo) throw new Error('Photo not found');
    const result = await exportImage(photo.path, options, { trashItem: this.deps.trashItem });

    if (options.mode === 'overwrite') {
      const stat = fs.statSync(result.path);
      revertProject(options.photoId);
      const embedded = await readScanEmbeddedHints(result.path, photo.ext);
      const nextRecord = {
        ...photo,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      };
      syncPhotoCatalogRow(nextRecord, getMetadataStore(), {
        embeddedCapture: embedded.embeddedCapture,
      });
      applyPhotoChanges(
        this.deps,
        [
          {
            photoId: options.photoId,
            scope: 'pixels',
            nextRecord: {
              ...photo,
              size: stat.size,
              mtimeMs: stat.mtimeMs,
            },
            clearHashes: true,
            clearThumbnail: true,
            clearDisplayCache: true,
          },
        ],
        { emit: false, flush: false },
      );
      const location = settings.getLocation(photo.locationId);
      void resolvePhotoDiskPath(photo, location)
        .then((diskPath) =>
          refreshFacesForPhoto(
            this.deps,
            this.deps.index.get(options.photoId) ?? photo,
            diskPath,
            normalizeAiSettings(this.deps.settings.get().ai),
          ),
        )
        .finally(() => {
          applyPhotoChanges(
            this.deps,
            [
              {
                photoId: options.photoId,
                scope: 'pixels',
                refreshSummary: true,
                scheduleReviewRebuild: true,
              },
            ],
            { emit: true, flush: true },
          );
        });
    } else {
      const newId = photoId(result.path);
      const location = settings.getLocation(photo.locationId);
      if (location) {
        const stat = fs.statSync(result.path);
        index.upsert({
          id: newId,
          path: result.path,
          locationId: photo.locationId,
          name: path.basename(result.path),
          ext: path.extname(result.path).toLowerCase(),
          kind: 'photo',
          size: stat.size,
          mtimeMs: stat.mtimeMs,
        });
      }
    }

    index.flush();
    if (options.mode !== 'overwrite') {
      emit('photos:changed', null);
    }
    return result;
  }

  async resolveThumbnail(id: string): Promise<MediaFileResult | null> {
    const { index, settings } = this.deps;
    const photo = index.get(id);
    if (!photo) return null;
    const location = settings.getLocation(photo.locationId);
    try {
      const diskPath = await resolvePhotoDiskPath(photo, location);
      const override = renderPath(id, photo.locationId);
      const generate = () =>
        getThumbnail(
          photo.id,
          diskPath,
          photo.kind,
          override ?? undefined,
          photo.ext,
          photo.locationId,
        );
      let thumb: Awaited<ReturnType<typeof getThumbnail>>;
      try {
        thumb = await generate();
      } catch {
        if (isRepairablePath(diskPath, photo.kind)) {
          const repair = await applyInPlaceRepair(diskPath);
          if (repair.status === 'repaired') {
            console.info(`[PhotoManager] Repaired corrupt image: ${photo.name}`);
            this.organize.postRepairUpdate(photo, diskPath);
            this.deps.emit('photos:changed', null);
            thumb = await generate();
          } else {
            return null;
          }
        } else {
          return null;
        }
      }
      if (thumb.durationMs !== undefined && photo.durationMs === undefined) {
        index.upsert({ ...photo, durationMs: thumb.durationMs });
      }
      return { path: thumb.path, contentType: 'image/webp' };
    } catch {
      return null;
    }
  }

  async resolveMotion(id: string): Promise<MediaFileResult | null> {
    const { index, settings } = this.deps;
    const photo = index.get(id);
    if (!photo || photo.livePhotoCompanionId) return null;
    if (!photo.isLivePhoto) return null;
    const location = settings.get().locations.find((l) => l.id === photo.locationId);
    try {
      const diskPath = await resolvePhotoDiskPath(photo, location);
      const motionPath = await getMotionVideoPath(photo.id, diskPath, photo.locationId);
      if (!motionPath || !fs.existsSync(motionPath)) return null;
      return { path: motionPath, contentType: 'video/mp4' };
    } catch {
      return null;
    }
  }

  async resolveMedia(id: string, opts?: { original?: boolean }): Promise<MediaFileResult | null> {
    const { index, settings } = this.deps;
    const photo = index.get(id);
    if (!photo) return null;
    const location = settings.getLocation(photo.locationId);
    const override = renderPath(id, photo.locationId);
    try {
      const diskPath = override ?? (await resolvePhotoDiskPath(photo, location));
      if (isHeicPath(diskPath)) {
        const display = await getHeicDisplayPath(
          photo.id,
          diskPath,
          override ?? undefined,
          photo.locationId,
        );
        if (!fs.existsSync(display)) return null;
        return { path: display, contentType: 'image/jpeg' };
      }
      if (isTiffPath(diskPath, photo.ext)) {
        const display = await getTiffDisplayPath(photo.id, diskPath, override ?? undefined);
        if (!fs.existsSync(display)) return null;
        return { path: display, contentType: 'image/jpeg' };
      }
      if (!fs.existsSync(diskPath)) return null;
      if (
        !opts?.original &&
        photo.kind === 'video' &&
        needsVideoTranscodeForPlayback(photo.ext)
      ) {
        try {
          const display = await getVideoDisplayPath(
            photo.id,
            diskPath,
            override ?? undefined,
            photo.locationId,
          );
          if (fs.existsSync(display)) {
            return { path: display, contentType: 'video/mp4' };
          }
        } catch (err) {
          console.warn(
            `[PhotoManager] Video transcode failed for ${photo.name}, serving original:`,
            err,
          );
        }
      }
      return { path: diskPath, contentType: guessMediaContentType(diskPath) };
    } catch {
      return null;
    }
  }

  async resolveEditBase(id: string): Promise<MediaFileResult | null> {
    const { index, settings } = this.deps;
    const photo = index.get(id);
    if (!photo) return null;
    const location = settings.getLocation(photo.locationId);
    try {
      const diskPath = await resolvePhotoDiskPath(photo, location);
      const buf = await loadBaseImage(diskPath);
      const tmp = path.join(getTempDir(), `pm-edit-base-${id}.png`);
      fs.writeFileSync(tmp, buf);
      return { path: tmp, contentType: 'image/png' };
    } catch {
      return null;
    }
  }

  async readEditBaseImage(photoId: string): Promise<string | null> {
    const result = await this.resolveEditBase(photoId);
    if (!result) return null;
    return fs.readFileSync(result.path).toString('base64');
  }

  async readMediaImage(
    photoId: string,
  ): Promise<{ base64: string; contentType: string } | null> {
    const result = await this.resolveMedia(photoId);
    if (!result) return null;
    return {
      base64: fs.readFileSync(result.path).toString('base64'),
      contentType: result.contentType ?? guessMediaContentType(result.path),
    };
  }

  async resolveFaceCrop(faceId: string): Promise<MediaFileResult | null> {
    const meta = getFacesStore().getFaceCropMeta(faceId);
    if (!meta) return null;
    const photo = this.deps.index.get(meta.photoId);
    if (!photo || (photo.kind !== 'photo' && photo.kind !== 'video')) return null;
    const location = this.deps.settings.getLocation(photo.locationId);
    try {
      const diskPath = await resolvePhotoDiskPath(photo, location);
      const sourcePath = resolveEffectivePhotoPath(meta.photoId, diskPath);
      const cropPath = await getFaceCrop(faceId, sourcePath, meta.box, photo.id, photo.kind);
      return { path: cropPath, contentType: 'image/jpeg' };
    } catch {
      return null;
    }
  }

  async resolvePersonAvatar(personId: string): Promise<MediaFileResult | null> {
    const avatarPath = personAvatarPath(personId);
    if (hasPersonAvatar(personId)) {
      return { path: avatarPath, contentType: 'image/jpeg' };
    }

    const person = getPeopleStore().get(personId);
    const repFaceId = person?.representativeFaceId;
    if (!repFaceId) return null;

    if (await generatePersonAvatar(personId, repFaceId, person?.avatarCropBox)) {
      return { path: avatarPath, contentType: 'image/jpeg' };
    }
    return null;
  }

  async trashPhotos(ids: string[], options?: TrashOptions): Promise<TrashResult> {
    const { index, trashItem, emit, settings } = this.deps;
    const result: TrashResult = { trashed: [], failed: [] };
    const affectedLocationIds = new Set<string>();
    const expandedIds = expandPhotoIdsForBundle(ids, index);
    const trashed = new Set<string>();
    const pendingChanges: import('../photoChangePipeline').PhotoChangeRequest[] = [];

    const queueRemove = (id: string) => {
      pendingChanges.push({ photoId: id, scope: 'remove', remove: true, purgeArtifacts: true });
    };

    for (const id of expandedIds) {
      if (trashed.has(id)) continue;
      const photo = index.get(id);
      if (!photo) continue;
      if (this.scan.isReadOnlyLocationId(photo.locationId)) {
        result.failed.push({ id, error: 'Cannot delete media from a read-only phone backup.' });
        continue;
      }
      try {
        await trashItem(photo.path);
        for (const sidecar of discoverAaeSidecars(photo.path)) {
          if (fs.existsSync(sidecar)) await trashItem(sidecar);
        }
        affectedLocationIds.add(photo.locationId);
        queueRemove(id);
        result.trashed.push(id);
        trashed.add(id);

        const { companion } = resolveBundleMembers(photo, index);
        if (companion && !trashed.has(companion.id) && index.get(companion.id)) {
          try {
            await trashItem(companion.path);
            for (const sidecar of discoverAaeSidecars(companion.path)) {
              if (fs.existsSync(sidecar)) await trashItem(sidecar);
            }
            queueRemove(companion.id);
            result.trashed.push(companion.id);
            trashed.add(companion.id);
          } catch (err) {
            result.failed.push({
              id: companion.id,
              error: String((err as Error)?.message ?? err),
            });
          }
        }
      } catch (err) {
        result.failed.push({ id, error: String((err as Error)?.message ?? err) });
      }
    }

    if (pendingChanges.length > 0) {
      applyPhotoChanges(this.deps, pendingChanges, { emit: false, flush: false });
    }
    index.flush();
    emit('photos:changed', null);

    if (options?.cleanupEmptyDirs) {
      for (const location of settings.get().locations) {
        if (affectedLocationIds.has(location.id)) {
          await removeEmptyDirs(location.path);
        }
      }
    }

    return result;
  }
}
