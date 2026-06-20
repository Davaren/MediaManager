import * as fs from 'fs';
import type {
  MetadataEmbedItem,
  MetadataEmbedPlan,
  MetadataEmbedProgress,
  MetadataEmbedResult,
  MetadataEmbedScope,
  PhotoRecord,
} from '../../src/shared/types';
import {
  applyMetadataToFile,
  getUnsupportedEmbedReason,
  hasEmbeddableMetadata,
} from '../metadataEmbed';
import { postFileContentUpdate } from '../imageStraighten';
import type { MediaManagerDeps } from './deps';
import type { ScanService } from './ScanService';
import type { QueryService } from './QueryService';

export type EmbedSkipReason =
  | 'read_only'
  | 'no_metadata'
  | 'unsupported_format'
  | 'missing_file';

export interface EmbedEligibility {
  photoId: string;
  status: 'embeddable' | 'skipped';
  reason?: EmbedSkipReason;
}

function resolvePhotoIdsFromScope(
  scope: MetadataEmbedScope,
  deps: MediaManagerDeps,
  queryService: QueryService,
): string[] {
  if (scope.photoIds?.length) {
    return [...new Set(scope.photoIds)];
  }
  if (scope.query) {
    const snapshot = queryService.queryPhotosSnapshot({
      ...scope.query,
      limit: undefined,
      offset: undefined,
    });
    return snapshot.sortedIds;
  }
  if (scope.locationIds?.length) {
    const ids: string[] = [];
    for (const locationId of scope.locationIds) {
      ids.push(...deps.index.getIdsByLocation(locationId));
    }
    return [...new Set(ids)];
  }
  return [];
}

export class MetadataEmbedService {
  private embedCancelled = false;
  private embedChain: Promise<MetadataEmbedResult> = Promise.resolve({
    embedded: 0,
    skipped: 0,
    failed: 0,
    items: [],
  });

  constructor(
    private deps: MediaManagerDeps,
    private scan: ScanService,
    private queryService: QueryService,
  ) {}

  evaluatePhoto(photoId: string): EmbedEligibility {
    const photo = this.deps.index.get(photoId);
    if (!photo) {
      return { photoId, status: 'skipped', reason: 'missing_file' };
    }
    return this.evaluateRecord(photo);
  }

  private evaluateRecord(photo: PhotoRecord): EmbedEligibility {
    const metadata = this.deps.metadataStore.get(photo.id);
    if (!hasEmbeddableMetadata(metadata)) {
      return { photoId: photo.id, status: 'skipped', reason: 'no_metadata' };
    }
    if (this.scan.isReadOnlyLocationId(photo.locationId)) {
      return { photoId: photo.id, status: 'skipped', reason: 'read_only' };
    }
    const formatReason = getUnsupportedEmbedReason(photo.path, photo.kind);
    if (formatReason) {
      return { photoId: photo.id, status: 'skipped', reason: formatReason };
    }
    if (!fs.existsSync(photo.path)) {
      return { photoId: photo.id, status: 'skipped', reason: 'missing_file' };
    }
    return { photoId: photo.id, status: 'embeddable' };
  }

  planEmbedMetadata(scope: MetadataEmbedScope): MetadataEmbedPlan {
    const photoIds = resolvePhotoIdsFromScope(scope, this.deps, this.queryService);
    if (photoIds.length === 0) {
      throw new Error('No photos in scope.');
    }

    const skipped: MetadataEmbedPlan['skipped'] = [];
    const embeddable: string[] = [];
    let readOnly = 0;
    let unsupported = 0;

    for (const photoId of photoIds) {
      const eligibility = this.evaluatePhoto(photoId);
      if (eligibility.status === 'embeddable') {
        embeddable.push(photoId);
        continue;
      }
      skipped.push({ id: photoId, reason: eligibility.reason ?? 'missing_file' });
      if (eligibility.reason === 'read_only') readOnly++;
      if (eligibility.reason === 'unsupported_format') unsupported++;
    }

    return {
      photoIds,
      embeddable,
      skipped,
      readOnly,
      unsupported,
    };
  }

  async embedPhotoMetadata(photoId: string): Promise<MetadataEmbedItem> {
    const eligibility = this.evaluatePhoto(photoId);
    if (eligibility.status === 'skipped') {
      return {
        photoId,
        status: 'skipped',
        reason: eligibility.reason,
      };
    }

    const photo = this.deps.index.get(photoId)!;
    const metadata = this.deps.metadataStore.get(photoId)!;

    try {
      await applyMetadataToFile(photo.path, photo.kind, metadata, this.deps.trashItem);
      postFileContentUpdate(this.deps, photo, photo.path);
      this.deps.index.flush();
      return { photoId, status: 'embedded' };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      return { photoId, status: 'failed', error };
    }
  }

  async embedPhotos(
    photoIds: string[],
    onProgress?: (progress: MetadataEmbedProgress) => void,
    isCancelled: () => boolean = () => this.embedCancelled,
  ): Promise<MetadataEmbedResult> {
    const uniqueIds = [...new Set(photoIds)];
    const result: MetadataEmbedResult = {
      embedded: 0,
      skipped: 0,
      failed: 0,
      items: [],
    };
    const total = uniqueIds.length;

    onProgress?.({ phase: 'embedding', done: 0, total, label: 'Embedding metadata' });

    for (let i = 0; i < uniqueIds.length; i++) {
      if (isCancelled()) break;
      const photoId = uniqueIds[i]!;
      const item = await this.embedPhotoMetadata(photoId);
      result.items.push(item);
      if (item.status === 'embedded') result.embedded++;
      else if (item.status === 'skipped') result.skipped++;
      else result.failed++;

      onProgress?.({
        phase: 'embedding',
        done: i + 1,
        total,
        label: 'Embedding metadata',
        photoId,
      });
    }

    onProgress?.({ phase: 'done', done: total, total, label: 'Done' });
    return result;
  }

  async embedPhotosJob(
    scope: MetadataEmbedScope,
    onProgress?: (progress: MetadataEmbedProgress) => void,
  ): Promise<MetadataEmbedResult> {
    const plan = this.planEmbedMetadata(scope);
    const run = async () => {
      this.embedCancelled = false;
      const result = await this.embedPhotos(
        plan.embeddable,
        (p) => {
          onProgress?.(p);
          this.deps.emit('metadata-embed:progress', p);
        },
        () => this.embedCancelled,
      );
      if (result.embedded > 0) {
        this.deps.emit('photos:changed', null);
      }
      return result;
    };

    const result = this.embedChain.then(run, run);
    this.embedChain = result.then(
      () => ({
        embedded: 0,
        skipped: 0,
        failed: 0,
        items: [],
      }),
      () => ({
        embedded: 0,
        skipped: 0,
        failed: 0,
        items: [],
      }),
    );
    return result;
  }

  cancelEmbedMetadata(): void {
    this.embedCancelled = true;
  }
}
