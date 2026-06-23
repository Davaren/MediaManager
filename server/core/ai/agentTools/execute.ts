import type { AgentToolId } from '../../../../src/shared/agentTools';
import type { AssistantTurnContext } from '../../../../src/shared/assistantRunner';
import { agentToolDefinition, isAgentToolEnabled } from '../../../../src/shared/agentTools';
import { toolIdFromName } from '../../../../src/shared/agentToolsRegistry';
import type {
  AiSettings,
  AnalyzeOptions,
  AssistantChatResponse,
  AssistantScreenContext,
  AssistantSessionState,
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
  PhotosQueryResult,
} from '../../../../src/shared/types';
import { DEFAULT_SIMILAR_THRESHOLD } from '../../../../src/shared/types';
import type { AnalysisSteps } from '../../../../src/shared/types';
import { analysisStepsSummary, resolveAnalysisSteps } from '../../../../src/shared/analysisSteps';
import {
  buildActiveFiltersSummary,
  computeSuggestedFollowUps,
  formatSearchReply,
  formatRequestPhotosReply,
  formatPersonFilteredZeroReply,
  fuzzySuggestPersonNames,
  pushSearchHistory,
  resolvePersonNames,
  unresolvedPersonReply,
  buildPersonDisambiguationResponse,
} from '../../../../src/shared/assistantSearch';
import { createPendingAction, consumePendingAction } from './pendingActions';
import { buildSearchOptionsFromToolArgs } from '../../../../src/shared/buildSearchOptions';
import { isAiCapabilityEnabled } from '../../../../src/shared/aiCapabilities';
import { imagePathToBase64Jpeg } from '../imageDecode';
import { startGenerationJob, getGenerationJobPreview } from '../generationJobs';
import {
  type AgentSamplePhoto,
  resolveReferencePhotoId,
} from './agentLoop';
import { buildBlocksFromResponse, type PresentationContext } from './presentation';
import {
  enrichGenerationPrompt,
  resolvePersonReference,
  type PersonReferenceArgs,
} from './personReference';
import {
  countDefinedSlots,
  type GenerationReferenceLayout,
} from '../generationReferenceLayout';
import {
  pickRemoteProviderReferenceBase64,
  resolveGenerationReferenceLayout,
} from '../generationReferenceResolve';
import { personAvatarPath } from '../personAvatar';
import * as fs from 'fs';

export interface LibraryAssistantDeps {
  queryPhotosCount(options: PhotosQueryOptions): number;
  queryPhotos(options: PhotosQueryOptions): PhotosQueryResult;
  listPeople(): PersonWithStats[];
  getLocations(): ManagedLocation[];
  findSimilar(
    photoId: string,
    options?: FindSimilarOptions,
  ): Promise<{ anchorId: string; matches: { id: string; distance: number }[] }>;
  getPhotoAnalysis(photoId: string): PhotoAnalysisDetail | null;
  getPhotoMetadata(photoId: string): PhotoMetadata | null;
  getPhotoFilePath?(photoId: string): string | null;
  planOrganize(options: OrganizeOptions): OrganizePlan;
  applyOrganize(plan: OrganizePlan): Promise<unknown>;
  scanDupes(options: DupeScanOptions): Promise<unknown>;
  startAnalysis(options: AnalyzeOptions): Promise<unknown>;
  getPersonAvatarPath?(personId: string): string | null;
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

function locationLabels(ids: string[], locations: ManagedLocation[]): string {
  return ids
    .map((id) => locations.find((l) => l.id === id)?.label || id)
    .join(', ');
}

interface GenerationReference {
  photoId?: string;
  referenceImageBase64?: string;
  editReferenceImagesBase64?: (string | undefined)[];
  ipAdapterReferenceImagesBase64?: (string | undefined)[];
  personReference?: boolean;
  subject?: string;
  subjectPersonName?: string;
  personId?: string;
}

async function runAssistantGeneration(
  kind: 'image' | 'video',
  prompt: string,
  ai: AiSettings,
  deps: LibraryAssistantDeps,
  ref?: GenerationReference,
): Promise<{ jobId: string } | { error: string }> {
  const { jobId } = startGenerationJob(
    {
      kind,
      prompt,
      subject: ref?.subject,
      subjectPersonName: ref?.subjectPersonName,
      personId: ref?.personId,
      referencePhotoId: ref?.photoId,
      referenceImageBase64: ref?.referenceImageBase64,
      editReferenceImagesBase64: ref?.editReferenceImagesBase64,
      ipAdapterReferenceImagesBase64: ref?.ipAdapterReferenceImagesBase64,
      personReference: ref?.personReference,
    },
    ai,
    deps.getPhotoFilePath,
  );
  return { jobId };
}

function defaultGetPersonAvatarPath(personId: string): string | null {
  const path = personAvatarPath(personId);
  try {
    return fs.existsSync(path) ? path : null;
  } catch {
    return null;
  }
}

async function resolveGenerationReference(
  args: Record<string, unknown>,
  people: PersonWithStats[],
  deps: LibraryAssistantDeps,
  session?: AssistantSessionState,
  context?: AssistantScreenContext,
  kind: 'image' | 'video' = 'image',
): Promise<
  | {
      refId?: string;
      referenceImageBase64?: string;
      layout?: GenerationReferenceLayout;
      personId?: string;
      personName?: string;
      fromGeneratedImage?: boolean;
      ipPortraitCount?: number;
      personReference?: boolean;
      autoPicked?: boolean;
      droppedPhotoIds?: string[];
      error?: string;
    }
> {
  if (args.referenceGeneratedImage === true && session?.lastGeneratedImage?.jobId) {
    const preview = await getGenerationJobPreview(session.lastGeneratedImage.jobId);
    if (!preview) {
      return {
        error:
          'Could not load the generated image from the previous step. Try generating the image again.',
      };
    }
    return { referenceImageBase64: preview.buffer.toString('base64'), fromGeneratedImage: true };
  }

  const getAvatar = deps.getPersonAvatarPath ?? defaultGetPersonAvatarPath;

  const hasPerson =
    typeof args.personId === 'string' ||
    (Array.isArray(args.personNames) && args.personNames.length > 0) ||
    Boolean(context?.personId);

  const hasPhotoSelection =
    (Array.isArray(args.referencePhotoIds) && args.referencePhotoIds.length > 0) ||
    typeof args.referencePhotoId === 'string' ||
    (context?.selectedPhotoIds?.length ?? 0) > 0 ||
    Boolean(context?.focusPhotoId);

  if (kind === 'image' && deps.getPhotoFilePath && (hasPerson || hasPhotoSelection)) {
    const resolved = await resolveGenerationReferenceLayout(args, people, deps, getAvatar, context);
    if ('error' in resolved) return { error: resolved.error };
    const { layout, autoPicked, droppedPhotoIds } = resolved;
    const ipPortraitCount = countDefinedSlots(layout.ipAdapterImages);
    return {
      layout,
      refId: layout.referencePhotoIds?.[0],
      referenceImageBase64: pickRemoteProviderReferenceBase64(layout),
      personId: layout.personId,
      personName: layout.personName,
      ipPortraitCount,
      personReference: ipPortraitCount > 0 && Boolean(layout.personId),
      autoPicked,
      droppedPhotoIds,
    };
  }

  if (hasPerson) {
    const personArgs: PersonReferenceArgs = {
      personId: typeof args.personId === 'string' ? args.personId : context?.personId,
      personNames: Array.isArray(args.personNames)
        ? args.personNames.filter((n): n is string => typeof n === 'string')
        : undefined,
      referenceSource:
        args.referenceSource === 'avatar' ||
        args.referenceSource === 'photo' ||
        args.referenceSource === 'auto'
          ? args.referenceSource
          : 'photo',
      referencePhotoId:
        typeof args.referencePhotoId === 'string' ? args.referencePhotoId : undefined,
      year: typeof args.year === 'number' ? args.year : undefined,
      dateFrom: typeof args.dateFrom === 'string' ? args.dateFrom : undefined,
      dateTo: typeof args.dateTo === 'string' ? args.dateTo : undefined,
      relativeDate: typeof args.relativeDate === 'string' ? args.relativeDate : undefined,
      search: typeof args.search === 'string' ? args.search : undefined,
    };
    const resolved = await resolvePersonReference(personArgs, people, deps, getAvatar);
    if ('error' in resolved) return { error: resolved.error };
    return {
      refId: resolved.photoId,
      referenceImageBase64: resolved.referenceImageBase64,
      personId: resolved.personId,
      personName: resolved.personName,
    };
  }

  const refId = resolveReferencePhotoId(args, session, context);
  return { refId: refId || undefined };
}

function collectGenerationReferencePresentation(ref: {
  refId?: string;
  layout?: {
    referencePhotoIds?: string[];
    usesPersonAvatar?: boolean;
    personId?: string;
    personName?: string;
  };
  personId?: string;
  personName?: string;
  fromGeneratedImage?: boolean;
}): {
  referencePhotoIds?: string[];
  referencePersonAvatar?: { id: string; name?: string };
} {
  if (ref.fromGeneratedImage) return {};
  const fromLayout = ref.layout?.referencePhotoIds?.filter((id) => id.trim().length > 0);
  const referencePhotoIds = fromLayout?.length
    ? fromLayout
    : ref.refId?.trim()
      ? [ref.refId.trim()]
      : undefined;
  const avatarPersonId = ref.layout?.usesPersonAvatar
    ? ref.layout.personId ?? ref.personId
    : undefined;
  const referencePersonAvatar = avatarPersonId
    ? {
        id: avatarPersonId,
        name: ref.layout?.personName ?? ref.personName,
      }
    : undefined;
  if (!referencePhotoIds?.length && !referencePersonAvatar) return {};
  return { referencePhotoIds, referencePersonAvatar };
}

function withPresentationBlocks(
  response: AssistantChatResponse,
  toolId: AgentToolId,
  ctx: PresentationContext,
  extra?: { people?: PersonWithStats[] },
): AssistantChatResponse {
  const blocks = buildBlocksFromResponse(response, toolId, ctx);
  if (toolId === 'listLibrary' && extra?.people) {
    blocks.push({
      type: 'person_list',
      people: extra.people.slice(0, 50).map((p) => ({
        id: p.id,
        name: p.name,
        photoCount: p.photoCount,
      })),
    });
  }
  return { ...response, blocks };
}

function parseAnalysisSteps(raw: unknown): Partial<AnalysisSteps> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const source = raw as Record<string, unknown>;
  const steps: Partial<AnalysisSteps> = {};
  for (const key of ['faceDetection', 'faceEmbeddings', 'sceneTags', 'captions'] as const) {
    if (typeof source[key] === 'boolean') steps[key] = source[key];
  }
  return Object.keys(steps).length > 0 ? steps : undefined;
}

const MAX_REQUEST_PHOTOS = 50;

function resolveSearchPersonGate(
  toolCall: ToolCall,
  people: PersonWithStats[],
  session: AssistantSessionState | undefined,
  toolUsed: AgentToolId,
): { ok: true; personNames: string[] } | { ok: false; response: AssistantChatResponse } {
  const personNames = Array.isArray(toolCall.args.personNames)
    ? toolCall.args.personNames.filter((n): n is string => typeof n === 'string')
    : [];

  if (personNames.length === 0) {
    return { ok: true, personNames };
  }

  const resolution = resolvePersonNames(personNames, people);
  if (resolution.ambiguous.length > 0) {
    const first = resolution.ambiguous[0]!;
    return {
      ok: false,
      response: buildPersonDisambiguationResponse(
        first.name,
        first.matches.map((p) => p.id),
        people,
        session,
        toolUsed,
      ),
    };
  }
  if (resolution.unresolved.length > 0 && resolution.ids.length === 0 && !toolCall.args.personIds) {
    const suggestions = resolution.unresolved.flatMap((n) =>
      fuzzySuggestPersonNames(n, people),
    );
    return {
      ok: false,
      response: {
        reply: unresolvedPersonReply(resolution.unresolved, people),
        toolUsed,
        didYouMean: suggestions.length > 0 ? { personNames: [...new Set(suggestions)] } : undefined,
        sessionState: session,
      },
    };
  }

  return { ok: true, personNames };
}

async function handleSearchPhotos(
  toolCall: ToolCall,
  deps: LibraryAssistantDeps,
  people: PersonWithStats[],
  locations: ManagedLocation[],
  userQuery: string,
  scopeLocationIds: string[] | undefined,
  session: AssistantSessionState | undefined,
  context: AssistantScreenContext | undefined,
  toolUsed: AgentToolId = 'queryLibrary',
): Promise<AssistantChatResponse> {
  const personGate = resolveSearchPersonGate(toolCall, people, session, toolUsed);
  if (!personGate.ok) return personGate.response;
  const personNames = personGate.personNames;

  const built = buildSearchOptionsFromToolArgs(
    toolCall.args,
    people,
    scopeLocationIds,
    locations,
  );
  if ('error' in built) {
    return { reply: built.error, toolUsed, sessionState: session };
  }

  const options = built;
  const countOnly = toolCall.args.countOnly === true;
  const total = deps.queryPhotosCount(options);
  let reply =
    total === 0
      ? formatPersonFilteredZeroReply(options, people, locations) ??
        formatSearchReply(options, total, people, countOnly)
      : formatSearchReply(options, total, people, countOnly);
  const activeFiltersSummary = buildActiveFiltersSummary(options, people, locations);
  const suggestedFollowUps = computeSuggestedFollowUps(options, total, context);

  let samplePhotos: AgentSamplePhoto[] | undefined;
  if (!countOnly && total > 0) {
    const sampleLimit = Math.min(10, options.limit ?? 50);
    const sampleResult = deps.queryPhotos({ ...options, limit: sampleLimit, offset: options.offset ?? 0 });
    samplePhotos = sampleResult.sections
      .flatMap((section) => section.photos)
      .slice(0, 10)
      .map((photo) => ({ id: photo.id, name: photo.name }));
  }

  let didYouMean: AssistantChatResponse['didYouMean'];
  if (total === 0 && personNames.length > 0) {
    const suggestions = personNames.flatMap((n) => fuzzySuggestPersonNames(n, people));
    if (suggestions.length > 0) {
      didYouMean = { personNames: [...new Set(suggestions)] };
    }
  }

  const sessionState = pushSearchHistory(session, {
    filters: options,
    intent: userQuery,
    resultCount: total,
  }, samplePhotos);

  return {
    reply,
    suggestedFilters: countOnly ? undefined : options,
    resultCount: total,
    toolUsed,
    sessionState,
    activeFiltersSummary,
    suggestedFollowUps,
    didYouMean,
    countOnly,
  };
}

async function handleRequestPhotos(
  toolCall: ToolCall,
  deps: LibraryAssistantDeps,
  people: PersonWithStats[],
  locations: ManagedLocation[],
  userQuery: string,
  scopeLocationIds: string[] | undefined,
  session: AssistantSessionState | undefined,
  context: AssistantScreenContext | undefined,
  toolUsed: AgentToolId = 'queryLibrary',
): Promise<AssistantChatResponse> {
  const countRaw = toolCall.args.count;
  if (typeof countRaw !== 'number' || !Number.isFinite(countRaw) || countRaw < 1) {
    return {
      reply: `Please specify count (1–${MAX_REQUEST_PHOTOS}) for how many photos to return.`,
      toolUsed,
      sessionState: session,
    };
  }
  const requested = Math.min(MAX_REQUEST_PHOTOS, Math.floor(countRaw));

  const personGate = resolveSearchPersonGate(toolCall, people, session, toolUsed);
  if (!personGate.ok) return personGate.response;
  const personNames = personGate.personNames;

  const built = buildSearchOptionsFromToolArgs(
    toolCall.args,
    people,
    scopeLocationIds,
    locations,
  );
  if ('error' in built) {
    return { reply: built.error, toolUsed, sessionState: session };
  }

  const options = built;
  const total = deps.queryPhotosCount(options);
  const fetchCount = Math.min(requested, total);
  let reply =
    total === 0
      ? formatPersonFilteredZeroReply(options, people, locations) ??
        formatRequestPhotosReply(options, total, requested, fetchCount, people)
      : formatRequestPhotosReply(options, total, requested, fetchCount, people);
  const activeFiltersSummary = buildActiveFiltersSummary(options, people, locations);
  const suggestedFollowUps = computeSuggestedFollowUps(options, total, context);

  let samplePhotos: AgentSamplePhoto[] | undefined;
  if (fetchCount > 0) {
    const sampleResult = deps.queryPhotos({
      ...options,
      limit: fetchCount,
      offset: options.offset ?? 0,
    });
    samplePhotos = sampleResult.sections
      .flatMap((section) => section.photos)
      .slice(0, fetchCount)
      .map((photo) => ({ id: photo.id, name: photo.name }));
  }

  let didYouMean: AssistantChatResponse['didYouMean'];
  if (total === 0 && personNames.length > 0) {
    const suggestions = personNames.flatMap((n) => fuzzySuggestPersonNames(n, people));
    if (suggestions.length > 0) {
      didYouMean = { personNames: [...new Set(suggestions)] };
    }
  }

  const sessionState = pushSearchHistory(
    session,
    {
      filters: options,
      intent: userQuery,
      resultCount: total,
    },
    samplePhotos,
    toolUsed,
  );

  return {
    reply,
    suggestedFilters: options,
    resultCount: total,
    toolUsed,
    sessionState,
    activeFiltersSummary,
    suggestedFollowUps,
    didYouMean,
  };
}

async function handlePlanOrganize(
  toolCall: ToolCall,
  ai: AiSettings,
  deps: LibraryAssistantDeps,
  locations: ManagedLocation[],
): Promise<AssistantChatResponse> {
  const locationIds = validLocationIds(toolCall.args, locations);
  if (locationIds.length === 0) {
    return {
      reply: 'Specify valid locationIds from the mounted locations list.',
      toolUsed: 'libraryAction',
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
    return { reply, toolUsed: 'libraryAction' };
  }

  if (isAgentToolEnabled(ai, 'libraryAction')) {
    const pending = createPendingAction(
      'libraryAction',
      'Apply organize plan',
      `Move ${moveCount} photo${moveCount === 1 ? '' : 's'} in ${locationLabels(locationIds, locations)} using pattern "${plan.pattern}".`,
      { action: 'applyOrganize', plan },
    );
    return {
      reply: `${reply} You can confirm applying this plan in the assistant.`,
      toolUsed: 'libraryAction',
      pendingAction: {
        id: pending.id,
        tool: pending.tool,
        title: pending.title,
        summary: pending.summary,
        payload: pending.payload,
      },
    };
  }

  return { reply, toolUsed: 'libraryAction' };
}

async function handleDuplicateScan(
  toolCall: ToolCall,
  deps: LibraryAssistantDeps,
  locations: ManagedLocation[],
): Promise<AssistantChatResponse> {
  const locationIds = validLocationIds(toolCall.args, locations);
  if (locationIds.length === 0) {
    return {
      reply: 'Specify valid locationIds for duplicate scan.',
      toolUsed: 'libraryAction',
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
    'libraryAction',
    'Scan for duplicates',
    `Scan ${total} photo${total === 1 ? '' : 's'} in ${locationLabels(locationIds, locations)} for duplicates${includeSimilar ? ' (including similar)' : ''}.`,
    { action: 'scanDuplicates', options, estimatedPhotos: total },
  );
  return {
    reply: `I can start a duplicate scan for ${locationLabels(locationIds, locations)}. Confirm below to begin.`,
    toolUsed: 'libraryAction',
    pendingAction: {
      id: pending.id,
      tool: pending.tool,
      title: pending.title,
      summary: pending.summary,
      payload: pending.payload,
    },
  };
}

async function handleStartAnalysis(
  toolCall: ToolCall,
  ai: AiSettings,
  deps: LibraryAssistantDeps,
  locations: ManagedLocation[],
): Promise<AssistantChatResponse> {
  const locationIds = validLocationIds(toolCall.args, locations);
  const photoIds = stringArray(toolCall.args.photoIds);
  const steps = parseAnalysisSteps(toolCall.args.steps);
  const options: AnalyzeOptions = {
    locationIds: locationIds.length > 0 ? locationIds : undefined,
    photoIds: photoIds.length > 0 ? photoIds : undefined,
    steps: {
      ...steps,
      ...(toolCall.args.facesOnly === true
        ? { sceneTags: false, captions: false }
        : {}),
    },
    force: toolCall.args.force === true,
  };
  const resolvedSteps = resolveAnalysisSteps(ai, options);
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
  const stepLabel = analysisStepsSummary(resolvedSteps);
  const pending = createPendingAction(
    'libraryAction',
    'Start AI analysis',
    `Analyze ${estimated > 0 ? `~${estimated}` : ''} photos in ${scope} (${stepLabel}).`,
    { action: 'analyze', options, estimatedPhotos: estimated },
  );
  return {
    reply: `I can start AI analysis for ${scope}. Confirm below to begin (check Tasks for progress).`,
    toolUsed: 'libraryAction',
    pendingAction: {
      id: pending.id,
      tool: pending.tool,
      title: pending.title,
      summary: pending.summary,
      payload: pending.payload,
    },
  };
}

export async function executeTool(
  toolCall: ToolCall,
  ai: AiSettings,
  deps: LibraryAssistantDeps,
  userQuery: string,
  scopeLocationIds: string[] | undefined,
  session?: AssistantSessionState,
  context?: AssistantScreenContext,
  turn?: AssistantTurnContext,
): Promise<AssistantChatResponse> {
  const people = turn?.people ?? deps.listPeople();
  const locations = turn?.locations ?? deps.getLocations();
  const effectiveScope = scopeLocationIds ?? turn?.scopeLocationIds;
  const screenContext = context ?? turn?.screenContext;

  return executeToolInner(
    toolCall,
    ai,
    deps,
    userQuery,
    effectiveScope,
    session,
    screenContext,
    people,
    locations,
  );
}

async function executeToolInner(
  toolCall: ToolCall,
  ai: AiSettings,
  deps: LibraryAssistantDeps,
  userQuery: string,
  scopeLocationIds: string[] | undefined,
  session: AssistantSessionState | undefined,
  context: AssistantScreenContext | undefined,
  people: PersonWithStats[],
  locations: ManagedLocation[],
): Promise<AssistantChatResponse> {
  if (toolCall.tool === 'searchPhotosByDate') {
    toolCall = { tool: 'queryLibrary', args: { ...toolCall.args, mode: 'browse' } };
  }

  const mappedId = toolIdFromName(toolCall.tool);
  const toolId = (mappedId ?? toolCall.tool) as AgentToolId;
  toolCall = { ...toolCall, tool: toolId };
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

  switch (toolId) {
    case 'queryLibrary': {
      const mode =
        toolCall.args.mode ??
        (toolCall.args.countOnly === true || /\bhow many\b/i.test(userQuery) ? 'count' : 'browse');
      if (mode === 'sample') {
        return handleRequestPhotos(
          { tool: 'requestPhotos', args: { ...toolCall.args, count: toolCall.args.count ?? 6 } },
          deps,
          people,
          locations,
          userQuery,
          scopeLocationIds,
          session,
          context,
          'queryLibrary',
        );
      }
      const searchArgs = {
        ...toolCall.args,
        countOnly: mode === 'count' || toolCall.args.countOnly === true,
      };
      return handleSearchPhotos(
        { tool: 'searchPhotos', args: searchArgs },
        deps,
        people,
        locations,
        userQuery,
        scopeLocationIds,
        session,
        context,
        'queryLibrary',
      );
    }

    case 'listLibrary': {
      const what = toolCall.args.what;
      if (what === 'locations') {
        const labels = locations.map((l) => l.label || l.path);
        const reply =
          labels.length > 0
            ? `Mounted locations: ${labels.join(', ')}.`
            : 'No folders are mounted yet.';
        return { reply, toolUsed: 'listLibrary' };
      }
      const names = people.slice(0, 50).map((p) => `${p.name} (${p.photoCount})`);
      const reply =
        names.length > 0
          ? `Known people: ${names.join(', ')}.`
          : 'No named people in the library yet. Run AI analysis and name faces in the People hub.';
      const ctx: PresentationContext = { deps, people };
      return withPresentationBlocks(
        { reply, toolUsed: 'listLibrary' },
        'listLibrary',
        ctx,
        { people },
      );
    }

    case 'describeMedia': {
      const photoId = typeof toolCall.args.photoId === 'string' ? toolCall.args.photoId.trim() : '';
      const mode = toolCall.args.mode === 'similar' ? 'similar' : 'describe';
      if (!photoId) {
        return { reply: 'Please specify a photoId.', toolUsed: 'describeMedia' };
      }
      if (mode === 'similar') {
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
          toolUsed: 'describeMedia',
        };
      }
      const analysis = deps.getPhotoAnalysis(photoId);
      const metadata = deps.getPhotoMetadata(photoId);
      if (!analysis && !metadata) {
        return { reply: 'Photo not found or has no metadata.', toolUsed: 'describeMedia' };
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
        parts.push(`Scene: ${analysis.analysis.sceneTags.map((t) => t.tag).join(', ')}`);
      }
      if (analysis?.people?.length) {
        parts.push(`People: ${analysis.people.map((p) => p.name).join(', ')}`);
      }
      const reply =
        parts.length > 0 ? parts.join('\n') : 'No AI analysis or metadata for this photo yet.';
      return { reply, toolUsed: 'describeMedia' };
    }

    case 'generateMedia': {
      const kind = toolCall.args.kind === 'video' ? 'video' : 'image';
      const capability = kind === 'video' ? 'videoGeneration' : 'imageGeneration';
      if (!isAiCapabilityEnabled(ai, capability)) {
        return {
          reply: `${kind === 'video' ? 'Video' : 'Image'} generation is disabled in Settings → AI → Library Assistant.`,
          toolUsed: 'generateMedia',
        };
      }
      const prompt = typeof toolCall.args.prompt === 'string' ? toolCall.args.prompt.trim() : '';
      if (!prompt) {
        return { reply: 'Please provide a prompt for generation.', toolUsed: 'generateMedia' };
      }
      const ref = await resolveGenerationReference(
        toolCall.args,
        people,
        deps,
        session,
        context,
        kind,
      );
      if (ref.error) {
        return { reply: ref.error, toolUsed: 'generateMedia' };
      }
      if (ref.layout) {
        const editSlotCount = countDefinedSlots(ref.layout.editImages);
        const ipSlotCount = countDefinedSlots(ref.layout.ipAdapterImages);
        if (editSlotCount > 0 || ipSlotCount > 0) {
          console.log('[generation-reference]', {
            personId: ref.layout.personId,
            editSlotCount,
            ipSlotCount,
            photoIds: ref.layout.referencePhotoIds,
            autoPicked: ref.autoPicked,
            droppedPhotoIds: ref.droppedPhotoIds,
          });
        }
      }
      const refId = ref.refId ?? resolveReferencePhotoId(toolCall.args, session, context);
      let referenceImageBase64 = ref.referenceImageBase64;
      if (!referenceImageBase64 && !ref.layout && refId && deps.getPhotoFilePath) {
        const filePath = deps.getPhotoFilePath(refId);
        if (filePath) {
          const loaded = await imagePathToBase64Jpeg(filePath, refId);
          if (!loaded) {
            return {
              reply: `Could not load reference photo "${refId}". Try a library search first or pick another id.`,
              toolUsed: 'generateMedia',
            };
          }
          referenceImageBase64 = loaded;
        }
      }
      const finalPrompt = ref.personName
        ? enrichGenerationPrompt(ref.personName, prompt, {
            ipPortraitCount: ref.ipPortraitCount,
            preserveStrongIdentity: Boolean(ref.personReference),
          })
        : prompt;
      const result = await runAssistantGeneration(kind, finalPrompt, ai, deps, {
        photoId: refId || undefined,
        referenceImageBase64,
        editReferenceImagesBase64: ref.layout?.editImages,
        ipAdapterReferenceImagesBase64: ref.layout?.ipAdapterImages,
        personReference: Boolean(
          ref.personReference ?? (ref.personId && referenceImageBase64 && kind === 'image'),
        ),
        subject: prompt,
        subjectPersonName: ref.personName,
        personId: ref.personId,
      });
      if ('error' in result) {
        return { reply: result.error, toolUsed: 'generateMedia' };
      }
      const previewUrl = `/api/ai/generate/${result.jobId}/preview`;
      const reply =
        kind === 'video'
          ? `Generating your video (${prompt})…`
          : `Generating your image (${prompt})…`;
      const nextSession =
        kind === 'image'
          ? {
              ...session,
              lastGeneratedImage: {
                jobId: result.jobId,
                url: previewUrl,
                prompt,
              },
            }
          : session;
      const referencePresentation = collectGenerationReferencePresentation(ref);
      return {
        reply,
        toolUsed: 'generateMedia',
        pendingGeneration: {
          jobId: result.jobId,
          kind,
          prompt,
          subjectPersonName: ref.personName,
          ...referencePresentation,
        },
        sessionState: nextSession,
      };
    }

    case 'libraryAction': {
      const action = toolCall.args.action;
      if (action === 'plan') {
        return handlePlanOrganize(toolCall, ai, deps, locations);
      }
      if (action === 'scanDuplicates') {
        return handleDuplicateScan(toolCall, deps, locations);
      }
      if (action === 'analyze') {
        return handleStartAnalysis(toolCall, ai, deps, locations);
      }
      return {
        reply:
          'Use libraryAction plan first, then confirm apply when prompted.',
        toolUsed: 'libraryAction',
      };
    }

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

  const payload = entry.payload as { action?: string; plan?: OrganizePlan; options?: DupeScanOptions | AnalyzeOptions };
  const action = payload?.action ?? entry.tool;

  switch (action) {
    case 'applyOrganize': {
      if (!payload?.plan?.moves) {
        return { reply: 'Invalid organize plan payload.' };
      }
      void deps.applyOrganize(payload.plan);
      return {
        reply: `Organize started — moving ${payload.plan.moves.length} photo${payload.plan.moves.length === 1 ? '' : 's'}. Check Tasks for progress.`,
        toolUsed: 'libraryAction',
      };
    }
    case 'scanDuplicates':
    case 'startDuplicateScan': {
      const scanOptions = payload?.options as DupeScanOptions | undefined;
      if (!scanOptions) {
        return { reply: 'Invalid duplicate scan payload.' };
      }
      void deps.scanDupes(scanOptions);
      return {
        reply: 'Duplicate scan started — see Tasks for progress.',
        toolUsed: 'libraryAction',
      };
    }
    case 'analyze':
    case 'startAnalysis': {
      const analyzeOptions = payload?.options as AnalyzeOptions | undefined;
      if (!analyzeOptions) {
        return { reply: 'Invalid analysis payload.' };
      }
      void deps.startAnalysis(analyzeOptions);
      return {
        reply: 'AI analysis started — see Tasks for progress.',
        toolUsed: 'libraryAction',
      };
    }
    default:
      return { reply: `Cannot confirm action for tool "${entry.tool}".` };
  }
}
