import type {
  PersonWithStats,
  StartGenerationRequest,
} from '../../../src/shared/types';
import type { CharacterSheetEraKey } from '../../../src/shared/characterSheet';
import { resolvePersonNames } from '../../../src/shared/assistantSearch';
import type { AssistantScreenContext } from '../../../src/shared/types';
import * as fs from 'fs';
import { imagePathToBase64Jpeg } from './imageDecode';
import { personAvatarPath } from './personAvatar';
import {
  maxSelectedReferencePhotos,
  tooManySelectedReply,
} from '../../../src/shared/generationReference';
import {
  layoutGenerationReferences,
  type GenerationReferenceLayout,
} from './generationReferenceLayout';
import type { LibraryAssistantDeps } from './agentTools/execute';
import {
  ensurePersonAvatarForGeneration,
  loadAvatarFullFrameBase64,
  loadAvatarPortraitBase64,
  loadPhotoPortraitBase64,
  pickTopPersonReferencePhotos,
  rankReferencePhotoIdsForPerson,
  type PersonReferenceArgs,
} from './agentTools/personReference';
import { loadCharacterSheetGenerationBuffers } from './characterSheetGenerationLoad';

export type GenerationReferenceResolveResult =
  | {
      layout: GenerationReferenceLayout;
      autoPicked: boolean;
      droppedPhotoIds?: string[];
      referenceNotice?: string;
      characterSheetEraLabel?: string;
    }
  | { error: string };

function resolvePhotoIdList(
  args: Record<string, unknown>,
  context?: AssistantScreenContext,
): string[] {
  const fromArgs = Array.isArray(args.referencePhotoIds)
    ? args.referencePhotoIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];
  if (fromArgs.length > 0) return fromArgs.map((id) => id.trim());

  if (typeof args.referencePhotoId === 'string' && args.referencePhotoId.trim()) {
    return [args.referencePhotoId.trim()];
  }

  if (context?.selectedPhotoIds?.length) {
    return [...context.selectedPhotoIds];
  }

  if (context?.focusPhotoId) return [context.focusPhotoId];

  return [];
}

function resolvePersonIdAndName(
  args: Record<string, unknown>,
  people: PersonWithStats[],
  context?: AssistantScreenContext,
): { personId?: string; personName?: string; error?: string } {
  let personId = typeof args.personId === 'string' ? args.personId.trim() : undefined;
  let personName = '';

  if (!personId && context?.personId) {
    personId = context.personId;
    personName = context.personName ?? '';
  }

  if (!personId && Array.isArray(args.personNames) && args.personNames.length > 0) {
    const resolution = resolvePersonNames(
      args.personNames.filter((n): n is string => typeof n === 'string'),
      people,
    );
    if (resolution.ambiguous.length > 0) {
      return { error: `Which "${resolution.ambiguous[0].name}" did you mean?` };
    }
    if (resolution.ids.length === 0) {
      return { error: `Unknown person: ${args.personNames.join(', ')}` };
    }
    personId = resolution.ids[0];
    personName =
      people.find((p) => p.id === personId)?.name ??
      (typeof args.personNames[0] === 'string' ? args.personNames[0] : 'Unknown');
  } else if (personId) {
    personName = people.find((p) => p.id === personId)?.name ?? personId;
  }

  return { personId, personName };
}

export function countGuardPhotoIds(
  photoIds: string[],
  max: number,
): { ok: true } | { error: string } {
  if (photoIds.length > max) {
    return { error: tooManySelectedReply(photoIds.length, max) };
  }
  return { ok: true };
}

export async function resolveGenerationReferenceLayout(
  args: Record<string, unknown>,
  people: PersonWithStats[],
  deps: LibraryAssistantDeps,
  getPersonAvatarPath: (personId: string) => string | null,
  context?: AssistantScreenContext,
): Promise<GenerationReferenceResolveResult> {
  const getPhotoFilePath = deps.getPhotoFilePath;
  if (!getPhotoFilePath) {
    return { error: 'Photo file access is not available for generation references.' };
  }

  let photoIds = resolvePhotoIdList(args, context);

  const { personId, personName, error: personError } = resolvePersonIdAndName(args, people, context);
  if (personError) return { error: personError };

  const personInScope = Boolean(personId);
  let autoPicked = false;
  let droppedPhotoIds: string[] = [];
  let referenceNotice: string | undefined;
  let characterSheetEraLabel: string | undefined;

  const personArgs: PersonReferenceArgs = {
    personId,
    personNames: Array.isArray(args.personNames)
      ? args.personNames.filter((n): n is string => typeof n === 'string')
      : undefined,
    year: typeof args.year === 'number' ? args.year : undefined,
    dateFrom: typeof args.dateFrom === 'string' ? args.dateFrom : undefined,
    dateTo: typeof args.dateTo === 'string' ? args.dateTo : undefined,
    relativeDate: typeof args.relativeDate === 'string' ? args.relativeDate : undefined,
    search: typeof args.search === 'string' ? args.search : undefined,
  };

  if (personId) {
    await ensurePersonAvatarForGeneration(personId);
  }

  const avatarPath = personId ? getPersonAvatarPath(personId) : null;

  const [avatarPortraitBase64, avatarFullFrameBase64] = personId
    ? await Promise.all([
        loadAvatarPortraitBase64(personId, avatarPath),
        loadAvatarFullFrameBase64(personId, avatarPath),
      ])
    : [undefined, undefined];

  const avatarAvailable = Boolean(avatarPortraitBase64 || avatarFullFrameBase64);
  const maxPhotos = maxSelectedReferencePhotos({ personInScope, avatarAvailable });
  const guard = countGuardPhotoIds(photoIds, maxPhotos);
  if ('error' in guard) return guard;

  if (personId && photoIds.length > 0) {
    const ranked = rankReferencePhotoIdsForPerson(photoIds, personId, maxPhotos);
    droppedPhotoIds = ranked.dropped;
    if (ranked.photoIds.length === 0) {
      return {
        error: personName
          ? `No usable face references for ${personName} in selected photos.`
          : 'No usable face references in selected photos.',
      };
    }
    photoIds = ranked.photoIds;
  }

  if (photoIds.length === 0 && personId) {
    const useSheet = args.useCharacterReferenceSheet !== false;
    const eraKey =
      typeof args.characterSheetEraKey === 'string'
        ? (args.characterSheetEraKey as CharacterSheetEraKey)
        : undefined;

    if (useSheet) {
      const sheetLoad = await loadCharacterSheetGenerationBuffers(personId, eraKey);
      if (sheetLoad && !('incomplete' in sheetLoad)) {
        const layout = layoutGenerationReferences({
          avatarPortraitBase64: sheetLoad.ipAdapterImages[0],
          avatarFullFrameBase64: sheetLoad.editImages[0],
          photoIds: [],
          photoFullFrameBase64: sheetLoad.editImages,
          photoPortraitBase64: sheetLoad.ipAdapterImages,
          personId,
          personName: personName || undefined,
          personInScope,
        });
        return {
          layout,
          autoPicked: false,
          characterSheetEraLabel: sheetLoad.eraLabel,
        };
      }
      if (sheetLoad && 'incomplete' in sheetLoad) {
        referenceNotice = sheetLoad.notice;
      }
    }

    const picked = pickTopPersonReferencePhotos(personId, personArgs, deps, maxPhotos);
    if (picked.length > 0) {
      photoIds = picked.map((p) => p.photoId);
      autoPicked = true;
    }
  }

  const photoFullFrameBase64: (string | undefined)[] = [];
  const photoPortraitBase64: (string | undefined)[] = [];

  for (const photoId of photoIds) {
    const filePath = getPhotoFilePath(photoId);
    if (!filePath) {
      photoFullFrameBase64.push(undefined);
      photoPortraitBase64.push(undefined);
      continue;
    }
    const fullFrame = await imagePathToBase64Jpeg(filePath, photoId);
    photoFullFrameBase64.push(fullFrame ?? undefined);
    if (personId) {
      const portrait = await loadPhotoPortraitBase64(photoId, personId, getPhotoFilePath);
      photoPortraitBase64.push(portrait ?? undefined);
    } else {
      photoPortraitBase64.push(undefined);
    }
  }

  const layout = layoutGenerationReferences({
    avatarPortraitBase64,
    avatarFullFrameBase64,
    photoIds,
    photoFullFrameBase64,
    photoPortraitBase64,
    personId,
    personName: personName || undefined,
    personInScope,
  });

  const hasAnyRef =
    layout.editImages.some(Boolean) || layout.ipAdapterImages.some(Boolean);
  if (!hasAnyRef && personInScope) {
    return {
      error: personName
        ? `No likeness or photo references available for ${personName}.`
        : 'No reference images available for generation.',
    };
  }

  return {
    layout,
    autoPicked,
    droppedPhotoIds: droppedPhotoIds.length > 0 ? droppedPhotoIds : undefined,
    referenceNotice,
    characterSheetEraLabel,
  };
}

export function pickRemoteProviderReferenceBase64(
  layout: GenerationReferenceLayout,
): string | undefined {
  for (const ip of layout.ipAdapterImages) {
    if (ip) return ip;
  }
  for (const edit of layout.editImages) {
    if (edit) return edit;
  }
  return undefined;
}

/** Subset of library deps used when resolving references for AI Hub / startGeneration. */
export type GenerationReferenceJobDeps = Pick<
  LibraryAssistantDeps,
  'getPhotoFilePath' | 'listPeople' | 'getPersonAvatarPath' | 'queryPhotos'
>;

export async function enrichStartGenerationRequest(
  request: StartGenerationRequest,
  deps: GenerationReferenceJobDeps,
): Promise<StartGenerationRequest | { error: string }> {
  if (
    request.kind !== 'image' ||
    request.editReferenceImagesBase64?.some(Boolean) ||
    request.ipAdapterReferenceImagesBase64?.some(Boolean)
  ) {
    return request;
  }

  const photoIds =
    request.referencePhotoIds?.filter((id) => id.trim().length > 0) ??
    (request.referencePhotoId?.trim() ? [request.referencePhotoId.trim()] : []);
  const personId = request.personId?.trim();

  if (photoIds.length === 0 && !personId) return request;

  const getPhotoFilePath = deps.getPhotoFilePath;
  if (!getPhotoFilePath) {
    return { error: 'Photo file access is not available for generation references.' };
  }

  const people = deps.listPeople();
  const args: Record<string, unknown> = {
    referencePhotoIds: photoIds.length ? photoIds : undefined,
    personId,
    characterSheetEraKey: request.characterSheetEraKey,
    useCharacterReferenceSheet: request.useCharacterReferenceSheet,
  };
  const getAvatar =
    deps.getPersonAvatarPath ??
    ((id: string) => {
      const p = personAvatarPath(id);
      try {
        return fs.existsSync(p) ? p : null;
      } catch {
        return null;
      }
    });

  const resolved = await resolveGenerationReferenceLayout(args, people, deps, getAvatar);
  if ('error' in resolved) return resolved;

  const { layout } = resolved;
  const hasRefs = layout.editImages.some(Boolean) || layout.ipAdapterImages.some(Boolean);
  if (!hasRefs && photoIds.length === 0) return request;

  return {
    ...request,
    referencePhotoId: layout.referencePhotoIds?.[0] ?? request.referencePhotoId,
    editReferenceImagesBase64: layout.editImages,
    ipAdapterReferenceImagesBase64: layout.ipAdapterImages,
    personReference: Boolean(
      layout.personId && layout.ipAdapterImages.some(Boolean),
    ),
  };
}
