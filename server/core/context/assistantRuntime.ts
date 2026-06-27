import type {
  AnalyzeOptions,
  DupeScanOptions,
  FindSimilarOptions,
  OrganizeOptions,
  OrganizePlan,
  PhotosQueryOptions,
  PhotoRecord,
  PersonWithStats,
  SaveAssistantGeneratedImageRequest,
  SaveAssistantGeneratedImageResult,
  StartGenerationRequest,
} from '../../../src/shared/types';
import * as fs from 'fs';
import { personAvatarPath } from '../ai/personAvatar';
import type { GenerationReferenceJobDeps } from '../ai/generationReferenceResolve';
import type { AiService } from '../services/AiService';
import type { QueryService } from '../services/QueryService';
import type { AssistantHost } from './assistantDeps';

export interface AssistantRuntimeServices {
  queryService: Pick<QueryService, 'queryPhotos' | 'queryPhotosCount'>;
  listPeople: AssistantHost['listPeople'];
  getLocations: AssistantHost['getLocations'];
  findSimilar: AssistantHost['findSimilar'];
  getPhotoAnalysis: AssistantHost['getPhotoAnalysis'];
  getPhotoMetadata: AssistantHost['getPhotoMetadata'];
  getPhoto: (id: string) => PhotoRecord | null | undefined;
  planOrganize: AssistantHost['planOrganize'];
  applyOrganize: AssistantHost['applyOrganize'];
  scanDupes: AssistantHost['scanDupes'];
  startAnalysis: AssistantHost['startAnalysis'];
}

export function buildAssistantHost(services: AssistantRuntimeServices): AssistantHost {
  return {
    queryPhotosCount: (options: PhotosQueryOptions) => services.queryService.queryPhotosCount(options),
    queryPhotos: (options: PhotosQueryOptions) => services.queryService.queryPhotos(options),
    listPeople: () => services.listPeople(),
    getLocations: () => services.getLocations(),
    findSimilar: (photoId: string, options?: FindSimilarOptions) =>
      services.findSimilar(photoId, options),
    getPhotoAnalysis: (photoId: string) => services.getPhotoAnalysis(photoId),
    getPhotoMetadata: (photoId: string) => services.getPhotoMetadata(photoId),
    getPhotoFilePath: (photoId: string) => services.getPhoto(photoId)?.path ?? null,
    planOrganize: (options: OrganizeOptions) => services.planOrganize(options),
    applyOrganize: (plan: OrganizePlan) => services.applyOrganize(plan),
    scanDupes: (options: DupeScanOptions) => services.scanDupes(options),
    startAnalysis: (options: AnalyzeOptions) => services.startAnalysis(options),
  };
}

export function buildGenerationReferenceDeps(services: {
  getPhoto: (id: string) => PhotoRecord | null | undefined;
  listPeople: () => PersonWithStats[];
  queryPhotos: QueryService['queryPhotos'];
}): GenerationReferenceJobDeps {
  return {
    getPhotoFilePath: (id) => services.getPhoto(id)?.path ?? null,
    listPeople: () => services.listPeople(),
    getPersonAvatarPath: (personId) => {
      const p = personAvatarPath(personId);
      try {
        return fs.existsSync(p) ? p : null;
      } catch {
        return null;
      }
    },
    queryPhotos: (options) => services.queryPhotos(options),
  };
}

export function enrichStartGenerationRequest(
  request: StartGenerationRequest,
  listPeople: () => PersonWithStats[],
): StartGenerationRequest {
  let req = request;
  if (!req.subject?.trim()) {
    req = { ...req, subject: req.prompt };
  }
  if (req.personId && !req.subjectPersonName) {
    const person = listPeople().find((p) => p.id === req.personId);
    if (person) {
      req = { ...req, subjectPersonName: person.name };
    }
  }
  return req;
}

export async function saveAssistantGeneratedImage(
  request: SaveAssistantGeneratedImageRequest,
  getGenerationPreview: AiService['getGenerationPreview'],
): Promise<SaveAssistantGeneratedImageResult> {
  const { downloadGeneratedImageBuffer, suggestGeneratedMediaFilename } = await import(
    '../ai/saveGeneratedImage'
  );
  try {
    const kind = request.kind ?? 'image';
    const proxyMatch = request.url.match(/\/ai\/generate\/([^/]+)\/preview/);
    let buffer: Buffer;
    let mime: string;
    let ext: string;
    if (proxyMatch) {
      const preview = await getGenerationPreview(proxyMatch[1]!);
      buffer = preview.buffer;
      mime = preview.mimeType;
      const { extensionFromMime } = await import('../ai/saveGeneratedImage');
      ext = extensionFromMime(mime, kind);
    } else {
      const downloaded = await downloadGeneratedImageBuffer(request.url, kind);
      buffer = downloaded.buffer;
      mime = downloaded.mime;
      ext = downloaded.ext;
    }
    const filename = suggestGeneratedMediaFilename(request.prompt, ext, kind, {
      personName: request.subjectPersonName,
    });
    return {
      ok: true,
      filename,
      mimeType: mime,
      dataBase64: buffer.toString('base64'),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
