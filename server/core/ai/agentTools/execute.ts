import type { AgentToolId } from '../../../../src/shared/agentTools';
import {
  agentToolDefinition,
  isAgentToolEnabled,
} from '../../../../src/shared/agentTools';
import type {
  AiSettings,
  AnalyzeOptions,
  AssistantChatResponse,
  DupeScanOptions,
  FindSimilarOptions,
  ManagedLocation,
  OrganizeOptions,
  OrganizePattern,
  OrganizePlan,
  PersonWithStats,
  PhotoAnalysisDetail,
  PhotoMetadata,
  PhotosQueryOptions,
} from '../../../../src/shared/types';
import { DEFAULT_SIMILAR_THRESHOLD } from '../../../../src/shared/types';
import { completeAgentText, type AgentTextMessage } from '../remoteLlmClient';
import { createPendingAction, consumePendingAction } from './pendingActions';
import { buildSearchOptionsFromToolArgs } from '../libraryAssistant';
import { describeDateRange } from '../../../../src/shared/dateRangeQuery';

export interface LibraryAssistantDeps {
  queryPhotosCount(options: PhotosQueryOptions): number;
  queryPhotos(options: PhotosQueryOptions): { total: number };
  listPeople(): PersonWithStats[];
  getLocations(): ManagedLocation[];
  findSimilar(
    photoId: string,
    options?: FindSimilarOptions,
  ): Promise<{ anchorId: string; matches: { id: string; distance: number }[] }>;
  getPhotoAnalysis(photoId: string): PhotoAnalysisDetail | null;
  getPhotoMetadata(photoId: string): PhotoMetadata | null;
  planOrganize(options: OrganizeOptions): OrganizePlan;
  applyOrganize(plan: OrganizePlan): Promise<unknown>;
  scanDupes(options: DupeScanOptions): Promise<unknown>;
  startAnalysis(options: AnalyzeOptions): Promise<unknown>;
}

interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
}

function disabledToolReply(toolId: string): AssistantChatResponse {
  return {
    reply: `That capability (${toolId}) is turned off in Settings → AI → Assistant tools.`,
    toolUsed: toolId,
  };
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

function validLocationIds(args: Record<string, unknown>, locations: ManagedLocation[]): string[] {
  const ids = stringArray(args.locationIds);
  const known = new Set(locations.map((l) => l.id));
  return ids.filter((id) => known.has(id));
}

function validOrganizePattern(value: unknown): OrganizePattern {
  const patterns: OrganizePattern[] = ['year', 'year-month', 'year-month-day', 'type'];
  if (typeof value === 'string' && patterns.includes(value as OrganizePattern)) {
    return value as OrganizePattern;
  }
  return 'year-month';
}

async function summarizeSearchResult(
  ai: AiSettings,
  userQuery: string,
  options: PhotosQueryOptions,
  total: number,
): Promise<string> {
  const filters: string[] = [];
  if (options.search) filters.push(`search "${options.search}"`);
  if (options.personIds?.length) {
    const match = options.personMatch === 'all' ? 'all' : 'any';
    filters.push(`${options.personIds.length} person(s), match ${match}`);
  }
  if (options.tags?.length) filters.push(`tags: ${options.tags.join(', ')}`);
  if (options.hasFaces) filters.push('has faces');
  if (options.dateFromMs !== undefined || options.dateToMs !== undefined) {
    filters.push(`date ${describeDateRange(options)}`);
  }

  const summaryPrompt: AgentTextMessage[] = [
    {
      role: 'system',
      content:
        'Summarize photo search results in one or two friendly sentences. Be concise. Do not invent photo details.',
    },
    {
      role: 'user',
      content: `User asked: ${userQuery}\nFilters: ${filters.join('; ') || 'none'}\nMatching photos: ${total}`,
    },
  ];

  const text = await completeAgentText(summaryPrompt, ai);
  if (text) return text;
  if (total === 0) return 'No photos matched those criteria.';
  return `Found ${total} photo${total === 1 ? '' : 's'} matching your request.`;
}

function locationLabels(ids: string[], locations: ManagedLocation[]): string {
  return ids
    .map((id) => locations.find((l) => l.id === id)?.label || id)
    .join(', ');
}

export async function executeTool(
  toolCall: ToolCall,
  ai: AiSettings,
  deps: LibraryAssistantDeps,
  userQuery: string,
  scopeLocationIds: string[] | undefined,
): Promise<AssistantChatResponse> {
  const toolId = toolCall.tool as AgentToolId;
  const def = agentToolDefinition(toolId);

  if (!def) {
    return {
      reply: `Unknown tool "${toolCall.tool}". Try asking to find photos by person, tag, or description.`,
      toolUsed: toolCall.tool,
    };
  }

  if (!isAgentToolEnabled(ai, toolId)) {
    return disabledToolReply(toolId);
  }

  const people = deps.listPeople();
  const locations = deps.getLocations();

  switch (toolId) {
    case 'reply': {
      const message = toolCall.args.message;
      if (typeof message === 'string') {
        return { reply: message, toolUsed: 'reply' };
      }
      return { reply: userQuery, toolUsed: 'reply' };
    }

    case 'listPeople': {
      const names = people.slice(0, 50).map((p) => `${p.name} (${p.photoCount})`);
      const reply =
        names.length > 0
          ? `Known people: ${names.join(', ')}.`
          : 'No named people in the library yet. Run AI analysis and name faces in the People hub.';
      return { reply, toolUsed: 'listPeople' };
    }

    case 'listLocations': {
      const labels = locations.map((l) => l.label || l.path);
      const reply =
        labels.length > 0
          ? `Mounted locations: ${labels.join(', ')}.`
          : 'No folders are mounted yet.';
      return { reply, toolUsed: 'listLocations' };
    }

    case 'searchPhotos':
    case 'searchPhotosByDate': {
      const built = buildSearchOptionsFromToolArgs(
        toolCall.args,
        people,
        scopeLocationIds,
        locations,
      );
      if ('error' in built) {
        return { reply: built.error, toolUsed: toolId };
      }
      const options = built;
      const total = deps.queryPhotosCount(options);
      const reply = await summarizeSearchResult(ai, userQuery, options, total);
      return {
        reply,
        suggestedFilters: options,
        resultCount: total,
        toolUsed: 'searchPhotos',
      };
    }

    case 'findSimilar': {
      const photoId = typeof toolCall.args.photoId === 'string' ? toolCall.args.photoId.trim() : '';
      if (!photoId) {
        return { reply: 'Please specify a photoId for findSimilar.', toolUsed: 'findSimilar' };
      }
      const threshold =
        typeof toolCall.args.threshold === 'number'
          ? Math.min(16, Math.max(0, Math.floor(toolCall.args.threshold)))
          : DEFAULT_SIMILAR_THRESHOLD;
      const result = await deps.findSimilar(photoId, {
        threshold,
        excludeExact: true,
        locationIds: scopeLocationIds,
      });
      const count = result.matches.length;
      const anchorName =
        deps.getPhotoMetadata(photoId)?.caption?.trim() ||
        deps.getPhotoAnalysis(photoId)?.analysis?.ollamaCaption?.slice(0, 40) ||
        photoId;
      return {
        reply:
          count === 0
            ? 'No similar photos found for that image.'
            : `Found ${count} similar photo${count === 1 ? '' : 's'} to the selected image.`,
        resultCount: count + 1,
        suggestedSimilar: {
          anchorId: result.anchorId,
          anchorName,
          matchIds: result.matches,
        },
        toolUsed: 'findSimilar',
      };
    }

    case 'describePhoto': {
      const photoId = typeof toolCall.args.photoId === 'string' ? toolCall.args.photoId.trim() : '';
      if (!photoId) {
        return { reply: 'Please specify a photoId to describe.', toolUsed: 'describePhoto' };
      }
      const analysis = deps.getPhotoAnalysis(photoId);
      const metadata = deps.getPhotoMetadata(photoId);
      if (!analysis && !metadata) {
        return { reply: 'Photo not found or has no metadata.', toolUsed: 'describePhoto' };
      }
      const parts: string[] = [];
      if (metadata?.caption) parts.push(`Caption: ${metadata.caption}`);
      if (metadata?.tags?.length) parts.push(`Tags: ${metadata.tags.join(', ')}`);
      if (analysis?.analysis?.ollamaCaption) {
        parts.push(`AI caption: ${analysis.analysis.ollamaCaption}`);
      }
      if (analysis?.analysis?.suggestedTags?.length) {
        parts.push(`Suggested tags: ${analysis.analysis.suggestedTags.join(', ')}`);
      }
      if (analysis?.analysis?.sceneTags?.length) {
        parts.push(
          `Scene: ${analysis.analysis.sceneTags.map((t) => t.tag).join(', ')}`,
        );
      }
      if (analysis?.people?.length) {
        parts.push(`People: ${analysis.people.map((p) => p.name).join(', ')}`);
      }
      const reply =
        parts.length > 0 ? parts.join('\n') : 'No AI analysis or metadata for this photo yet.';
      return { reply, toolUsed: 'describePhoto' };
    }

    case 'planOrganize': {
      const locationIds = validLocationIds(toolCall.args, locations);
      if (locationIds.length === 0) {
        return {
          reply: 'Specify valid locationIds from the mounted locations list.',
          toolUsed: 'planOrganize',
        };
      }
      const plan = deps.planOrganize({
        locationIds,
        pattern: validOrganizePattern(toolCall.args.pattern),
        cleanupEmptyDirs: toolCall.args.cleanupEmptyDirs === true,
      });
      const moveCount = plan.moves.length;
      const reply = `Organize preview (${plan.pattern}): ${moveCount} photo${moveCount === 1 ? '' : 's'} would move, ${plan.alreadyOrganized} already in place.${plan.copyOnly ? ' (Copy-only location.)' : ''}`;

      if (moveCount === 0) {
        return { reply, toolUsed: 'planOrganize' };
      }

      if (isAgentToolEnabled(ai, 'applyOrganize')) {
        const pending = createPendingAction(
          'applyOrganize',
          'Apply organize plan',
          `Move ${moveCount} photo${moveCount === 1 ? '' : 's'} in ${locationLabels(locationIds, locations)} using pattern "${plan.pattern}".`,
          { plan },
        );
        return {
          reply: `${reply} You can confirm applying this plan in the assistant.`,
          toolUsed: 'planOrganize',
          pendingAction: {
            id: pending.id,
            tool: pending.tool,
            title: pending.title,
            summary: pending.summary,
            payload: pending.payload,
          },
        };
      }

      return { reply, toolUsed: 'planOrganize' };
    }

    case 'startDuplicateScan': {
      const locationIds = validLocationIds(toolCall.args, locations);
      if (locationIds.length === 0) {
        return {
          reply: 'Specify valid locationIds for duplicate scan.',
          toolUsed: 'startDuplicateScan',
        };
      }
      const includeSimilar = toolCall.args.includeSimilar !== false;
      const threshold =
        typeof toolCall.args.threshold === 'number'
          ? Math.min(16, Math.max(0, Math.floor(toolCall.args.threshold)))
          : DEFAULT_SIMILAR_THRESHOLD;
      const { total } = deps.queryPhotos({ locationIds, limit: 1 });
      const options: DupeScanOptions = { locationIds, includeSimilar, threshold };
      const pending = createPendingAction(
        'startDuplicateScan',
        'Scan for duplicates',
        `Scan ${total} photo${total === 1 ? '' : 's'} in ${locationLabels(locationIds, locations)} for duplicates${includeSimilar ? ' (including similar)' : ''}.`,
        { options, estimatedPhotos: total },
      );
      return {
        reply: `I can start a duplicate scan for ${locationLabels(locationIds, locations)}. Confirm below to begin.`,
        toolUsed: 'startDuplicateScan',
        pendingAction: {
          id: pending.id,
          tool: pending.tool,
          title: pending.title,
          summary: pending.summary,
          payload: pending.payload,
        },
      };
    }

    case 'startAnalysis': {
      const locationIds = validLocationIds(toolCall.args, locations);
      const photoIds = stringArray(toolCall.args.photoIds);
      const options: AnalyzeOptions = {
        locationIds: locationIds.length > 0 ? locationIds : undefined,
        photoIds: photoIds.length > 0 ? photoIds : undefined,
        facesOnly: toolCall.args.facesOnly === true,
        force: toolCall.args.force === true,
      };
      let estimated = 0;
      if (photoIds.length > 0) {
        estimated = photoIds.length;
      } else if (locationIds.length > 0) {
        estimated = deps.queryPhotos({ locationIds, limit: 1 }).total;
      } else {
        estimated = deps.queryPhotos({ limit: 1 }).total;
      }
      const scope =
        photoIds.length > 0
          ? `${photoIds.length} selected photo(s)`
          : locationIds.length > 0
            ? locationLabels(locationIds, locations)
            : 'the entire library';
      const pending = createPendingAction(
        'startAnalysis',
        'Start AI analysis',
        `Analyze ${estimated > 0 ? `~${estimated}` : ''} photos in ${scope}${options.facesOnly ? ' (faces only)' : ''}.`,
        { options, estimatedPhotos: estimated },
      );
      return {
        reply: `I can start AI analysis for ${scope}. Confirm below to begin (check Tasks for progress).`,
        toolUsed: 'startAnalysis',
        pendingAction: {
          id: pending.id,
          tool: pending.tool,
          title: pending.title,
          summary: pending.summary,
          payload: pending.payload,
        },
      };
    }

    case 'applyOrganize':
      return {
        reply:
          'Use planOrganize first, then confirm the apply action when prompted. Direct applyOrganize is not supported from chat.',
        toolUsed: 'applyOrganize',
      };

    default:
      return {
        reply: `Tool "${toolCall.tool}" is not available.`,
        toolUsed: toolCall.tool,
      };
  }
}

export async function confirmPendingAction(
  actionId: string,
  ai: AiSettings,
  deps: LibraryAssistantDeps,
): Promise<AssistantChatResponse> {
  const entry = consumePendingAction(actionId);
  if (!entry) {
    return { reply: 'This action expired or was already completed. Ask again to create a new one.' };
  }

  if (!isAgentToolEnabled(ai, entry.tool)) {
    return {
      reply: `Tool "${entry.tool}" is disabled in Settings → AI → Assistant tools.`,
    };
  }

  switch (entry.tool) {
    case 'applyOrganize': {
      const payload = entry.payload as { plan?: OrganizePlan };
      if (!payload?.plan?.moves) {
        return { reply: 'Invalid organize plan payload.' };
      }
      void deps.applyOrganize(payload.plan);
      return {
        reply: `Organize started — moving ${payload.plan.moves.length} photo${payload.plan.moves.length === 1 ? '' : 's'}. Check Tasks for progress.`,
        toolUsed: 'applyOrganize',
      };
    }
    case 'startDuplicateScan': {
      const payload = entry.payload as { options?: DupeScanOptions };
      if (!payload?.options) {
        return { reply: 'Invalid duplicate scan payload.' };
      }
      void deps.scanDupes(payload.options);
      return {
        reply: 'Duplicate scan started — see Tasks for progress.',
        toolUsed: 'startDuplicateScan',
      };
    }
    case 'startAnalysis': {
      const payload = entry.payload as { options?: AnalyzeOptions };
      if (!payload?.options) {
        return { reply: 'Invalid analysis payload.' };
      }
      void deps.startAnalysis(payload.options);
      return {
        reply: 'AI analysis started — see Tasks for progress.',
        toolUsed: 'startAnalysis',
      };
    }
    default:
      return { reply: `Cannot confirm action for tool "${entry.tool}".` };
  }
}
