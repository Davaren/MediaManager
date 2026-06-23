import type { AgentToolId } from '../../../../src/shared/agentTools';
import { agentToolDefinition } from '../../../../src/shared/agentTools';
import type { AssistantMessageBlock } from '../../../../src/shared/agentBlocks';
import { PHOTO_STRIP_MAX } from '../../../../src/shared/agentBlocks';
import type {
  AssistantChatResponse,
  PhotoSummary,
  PersonWithStats,
} from '../../../../src/shared/types';
import type { LibraryAssistantDeps } from './execute';

export interface PresentationContext {
  deps: LibraryAssistantDeps;
  people: PersonWithStats[];
  samplePhotos?: PhotoSummary[];
}

function toolLabel(toolId: AgentToolId): string {
  return agentToolDefinition(toolId)?.label ?? toolId;
}

function photoSummaryFromId(deps: LibraryAssistantDeps, id: string, name?: string): PhotoSummary | null {
  const result = deps.queryPhotos({ photoIds: [id], limit: 1 });
  const photo = result.sections.flatMap((s) => s.photos)[0];
  if (photo) return photo;
  if (name) {
    return {
      id,
      name,
      ext: '',
      kind: 'photo',
      size: 0,
      mtimeMs: 0,
      locationId: '',
    };
  }
  return null;
}

function photoSummariesFromIds(deps: LibraryAssistantDeps, ids: string[]): PhotoSummary[] {
  if (ids.length === 0) return [];
  const result = deps.queryPhotos({ photoIds: ids, limit: ids.length });
  const byId = new Map(
    result.sections.flatMap((s) => s.photos).map((photo) => [photo.id, photo]),
  );
  return ids
    .map((id) => byId.get(id) ?? photoSummaryFromId(deps, id))
    .filter((photo): photo is PhotoSummary => photo != null);
}

export function buildBlocksFromResponse(
  response: AssistantChatResponse,
  toolId: AgentToolId | string | undefined,
  ctx: PresentationContext,
): AssistantMessageBlock[] {
  const blocks: AssistantMessageBlock[] = [];

  if (response.reply?.trim()) {
    blocks.push({ type: 'text', content: response.reply });
  }

  if (toolId) {
    const label = toolLabel(toolId as AgentToolId);
    const summary =
      response.resultCount !== undefined
        ? `${response.resultCount} result${response.resultCount === 1 ? '' : 's'}`
        : response.reply?.split('\n')[0]?.slice(0, 80) ?? 'Done';
    blocks.push({
      type: 'tool_step',
      tool: toolId as AgentToolId,
      label,
      summary,
    });
  }

  const generationRefIds = response.pendingGeneration?.referencePhotoIds;
  const generationAvatar = response.pendingGeneration?.referencePersonAvatar;
  const generationAvatars = generationAvatar
    ? [
        {
          id: generationAvatar.id,
          name: generationAvatar.name ?? generationAvatar.id,
        },
      ]
    : undefined;
  if (generationRefIds?.length || generationAvatars?.length) {
    const avatarSlots = generationAvatars?.length ?? 0;
    const photoLimit = Math.max(0, PHOTO_STRIP_MAX - avatarSlots);
    const stripPhotos = generationRefIds?.length
      ? photoSummariesFromIds(ctx.deps, generationRefIds).slice(0, photoLimit)
      : [];
    blocks.push({
      type: 'photo_strip',
      photos: stripPhotos,
      referenceAvatars: generationAvatars,
      total: (generationRefIds?.length ?? 0) + avatarSlots,
    });
  } else if (ctx.samplePhotos && ctx.samplePhotos.length > 0) {
    blocks.push({
      type: 'photo_strip',
      photos: ctx.samplePhotos.slice(0, PHOTO_STRIP_MAX),
      total: response.resultCount ?? ctx.samplePhotos.length,
    });
  }

  if (
    response.suggestedFilters &&
    response.resultCount !== undefined &&
    !response.countOnly
  ) {
    blocks.push({
      type: 'search_result',
      filters: response.suggestedFilters,
      count: response.resultCount,
      summary: response.activeFiltersSummary ?? [],
      followUps: response.suggestedFollowUps,
      countOnly: response.countOnly,
    });
  } else if (response.countOnly && response.resultCount !== undefined) {
    blocks.push({
      type: 'search_result',
      filters: response.suggestedFilters ?? {},
      count: response.resultCount,
      summary: response.activeFiltersSummary ?? [],
      countOnly: true,
    });
  }

  if (response.suggestedSimilar) {
    const anchor =
      photoSummaryFromId(
        ctx.deps,
        response.suggestedSimilar.anchorId,
        response.suggestedSimilar.anchorName,
      ) ??
      ({
        id: response.suggestedSimilar.anchorId,
        name: response.suggestedSimilar.anchorName,
        ext: '',
        kind: 'photo' as const,
        size: 0,
        mtimeMs: 0,
        locationId: '',
      } satisfies PhotoSummary);
    const matches = response.suggestedSimilar.matchIds
      .slice(0, PHOTO_STRIP_MAX)
      .map((m) => {
        const photo = photoSummaryFromId(ctx.deps, m.id) ?? {
          id: m.id,
          name: m.id,
          ext: '',
          kind: 'photo' as const,
          size: 0,
          mtimeMs: 0,
          locationId: '',
        };
        return { photo, distance: m.distance };
      });
    blocks.push({ type: 'similar_result', anchor, matches });
  }

  if (response.disambiguation) {
    blocks.push({ type: 'disambiguation', data: response.disambiguation });
  }

  if (response.didYouMean?.personNames?.length) {
    blocks.push({ type: 'did_you_mean', personNames: response.didYouMean.personNames });
  }

  if (response.pendingAction) {
    blocks.push({ type: 'pending_action', action: response.pendingAction });
  }

  if (response.pendingGeneration) {
    blocks.push({
      type: 'pending_generation',
      jobId: response.pendingGeneration.jobId,
      kind: response.pendingGeneration.kind,
      prompt: response.pendingGeneration.prompt,
      subjectPersonName: response.pendingGeneration.subjectPersonName,
      referencePhotoIds: response.pendingGeneration.referencePhotoIds,
      referencePersonAvatar: response.pendingGeneration.referencePersonAvatar,
    });
  }

  if (response.generatedMedia) {
    const refPersonId = response.generatedMedia.referencePersonId;
    const refPersonName = response.generatedMedia.referencePersonName;
    blocks.push({
      type: 'generated_media',
      media: response.generatedMedia,
      referencePerson:
        refPersonId && refPersonName
          ? { id: refPersonId, name: refPersonName }
          : undefined,
    });
  }

  return blocks;
}

export function mergeResponseBlocks(
  accumulated: AssistantMessageBlock[],
  response: AssistantChatResponse,
  toolId: AgentToolId | string | undefined,
  ctx: PresentationContext,
): AssistantMessageBlock[] {
  const stepBlocks = buildBlocksFromResponse(response, toolId, ctx);
  const merged = [...accumulated];
  for (const block of stepBlocks) {
    if (block.type === 'text' && merged.some((b) => b.type === 'text')) {
      const idx = merged.findIndex((b) => b.type === 'text');
      if (idx >= 0) merged[idx] = block;
      continue;
    }
    merged.push(block);
  }
  return merged;
}

export function finalizeTurnBlocks(
  blocks: AssistantMessageBlock[],
  finalReply: string,
): AssistantMessageBlock[] {
  if (!finalReply.trim()) return blocks;
  const withoutTrailingText = blocks.filter(
    (b, i) => !(b.type === 'text' && i === blocks.length - 1),
  );
  const lastText = blocks.filter((b) => b.type === 'text').pop();
  if (lastText?.type === 'text' && lastText.content === finalReply) {
    return blocks;
  }
  return [...withoutTrailingText.filter((b) => b.type !== 'text'), { type: 'text', content: finalReply }];
}
