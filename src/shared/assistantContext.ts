import { toolTitle, type ToolId } from '@shell/nav/descriptions';
import type {
  AssistantScreenContext,
  KindFilter,
  ManagedLocation,
  PersonWithStats,
  PhoneCategory,
} from './types';
import {
  hasActiveLibraryFilters,
  type LibrarySearchState,
} from './librarySearch';
import { personNamesFromIds } from './librarySearch/personResolve';

const MAX_SELECTED_IDS = 20;
const EMPTY_SELECTED_PHOTO_IDS: string[] = [];

export interface AssistantContextInput {
  contentNavLeafId: string | null;
  locationFilter: string;
  locations: ManagedLocation[];
  librarySearchState: LibrarySearchState;
  /** @deprecated use librarySearchState */
  searchQuery?: string;
  personFilters: string[];
  personMatch: 'any' | 'all';
  tagFilters: string[];
  hasFacesFilter: boolean;
  nsfwOnlyFilter?: boolean;
  kindFilter: KindFilter;
  dateFromMs?: number;
  dateToMs?: number;
  selectedIds: Iterable<string>;
  /** Selection from People → person detail photo grid (orchestration sync). */
  personDetailSelectedIds?: string[];
  previewPhotoId: string | null;
  lightboxPhotoId: string | null;
  editorPhotoId: string | null;
  similarFilter: { anchorId: string } | null;
  aiHubTab: 'people' | 'analyze' | 'review';
  selectedPersonId?: string;
  people: PersonWithStats[];
  phoneBrowser: {
    location: ManagedLocation;
    category?: PhoneCategory;
    chatId?: number;
    itemId?: string;
  } | null;
  getPhotoName: (id: string) => string | undefined;
}

function locationLabelForId(
  locations: ManagedLocation[],
  locationId: string,
): string | undefined {
  if (locationId === 'all') return 'All photos';
  const loc = locations.find((l) => l.id === locationId);
  if (!loc) return undefined;
  return loc.label || loc.path;
}

function personNameForId(people: PersonWithStats[], personId: string | null | undefined): string | undefined {
  if (!personId) return undefined;
  return people.find((p) => p.id === personId)?.name;
}

function detectScreen(input: AssistantContextInput): AssistantScreenContext['screen'] {
  if (input.editorPhotoId) return 'editor';
  if (input.lightboxPhotoId) return 'lightbox';
  if (input.phoneBrowser) return 'phone';
  const leaf = input.contentNavLeafId;
  if (leaf === 'people') return 'people';
  if (leaf === 'tasks') return 'tasks';
  if (leaf?.startsWith('tool:')) return 'tool';
  if (leaf?.startsWith('settings:')) return 'settings';
  return 'library';
}

function resolveFocusPhotoId(
  input: AssistantContextInput,
  effectiveSelectedIds: string[],
): string | undefined {
  if (input.lightboxPhotoId) return input.lightboxPhotoId;
  if (input.editorPhotoId) return input.editorPhotoId;
  if (input.previewPhotoId) return input.previewPhotoId;
  if (effectiveSelectedIds.length === 1) return effectiveSelectedIds[0];
  return undefined;
}

/** Merge library grid selection with person-detail grid selection for assistant / generation. */
export function resolveEffectiveSelectedPhotoIds(input: AssistantContextInput): string[] {
  const screen = detectScreen(input);
  const libraryIds = [...input.selectedIds];
  const personDetailIds = input.personDetailSelectedIds ?? [];

  if (screen === 'people' && input.selectedPersonId && personDetailIds.length > 0) {
    return personDetailIds.slice(0, MAX_SELECTED_IDS);
  }
  if (libraryIds.length > 0) {
    return libraryIds.slice(0, MAX_SELECTED_IDS);
  }
  if (personDetailIds.length > 0) {
    return personDetailIds.slice(0, MAX_SELECTED_IDS);
  }
  return EMPTY_SELECTED_PHOTO_IDS;
}

function toolFromLeaf(leaf: string | null): ToolId | undefined {
  if (!leaf?.startsWith('tool:')) return undefined;
  return leaf.slice(5) as ToolId;
}

function settingsSectionFromLeaf(leaf: string | null): 'general' | 'ai' | 'debug' | undefined {
  if (!leaf?.startsWith('settings:')) return undefined;
  const section = leaf.slice(9);
  if (section === 'ai') return 'ai';
  if (section === 'debug') return 'debug';
  if (section === 'general') return 'general';
  return undefined;
}

function buildScreenLabel(
  screen: AssistantScreenContext['screen'],
  input: AssistantContextInput,
  focusPhotoName?: string,
): string {
  switch (screen) {
    case 'editor':
      return focusPhotoName ? `Editor · ${focusPhotoName}` : 'Editor';
    case 'lightbox':
      return focusPhotoName ? `Lightbox · ${focusPhotoName}` : 'Lightbox';
    case 'phone': {
      const loc = input.phoneBrowser?.location;
      const locName = loc ? loc.label || loc.path : 'Phone';
      const category = input.phoneBrowser?.category;
      return category ? `Phone · ${locName} · ${category}` : `Phone · ${locName}`;
    }
    case 'people': {
      const tab = input.aiHubTab;
      const personName = personNameForId(input.people, input.selectedPersonId);
      if (personName) return `People · ${personName}`;
      if (tab !== 'people') return `People · ${tab}`;
      return 'People';
    }
    case 'tool': {
      const tool = toolFromLeaf(input.contentNavLeafId);
      return tool ? `Tools · ${toolTitle(tool)}` : 'Tools';
    }
    case 'settings': {
      const section = settingsSectionFromLeaf(input.contentNavLeafId) ?? 'general';
      if (section === 'ai') return 'Settings · AI';
      if (section === 'debug') return 'Settings · Debug';
      return 'Settings · General';
    }
    case 'tasks':
      return 'Tasks';
    case 'library':
    default: {
      const label = locationLabelForId(input.locations, input.locationFilter) ?? 'All photos';
      return `Browse · ${label}`;
    }
  }
}

function buildLibraryFilters(input: AssistantContextInput): AssistantScreenContext['filters'] | undefined {
  const state = input.librarySearchState;
  if (!hasActiveLibraryFilters(state)) return undefined;

  const personIds = state.personIds ?? input.personFilters;
  const personNames = personNamesFromIds(personIds, input.people);

  return {
    search: state.search?.trim() || undefined,
    personIds: personIds.length > 0 ? personIds : undefined,
    personNames: personNames.length > 0 ? personNames : undefined,
    personMatch: personIds.length > 1 ? (state.personMatch ?? input.personMatch) : undefined,
    personId: personIds[0],
    personName: personNames[0],
    tags: state.tags?.length ? state.tags : input.tagFilters.length > 0 ? input.tagFilters : undefined,
    tag: state.tags?.[0] ?? input.tagFilters[0],
    hasFaces: state.hasFaces || input.hasFacesFilter || undefined,
    nsfwOnly: state.nsfwOnly || input.nsfwOnlyFilter || undefined,
    kind: state.kind && state.kind !== 'all' ? state.kind : input.kindFilter !== 'all' ? input.kindFilter : undefined,
    dateFromMs: state.dateFromMs ?? input.dateFromMs,
    dateToMs: state.dateToMs ?? input.dateToMs,
    limit: state.resultLimit,
  };
}

export function buildAssistantScreenContext(input: AssistantContextInput): AssistantScreenContext {
  const screen = detectScreen(input);
  const selectedPhotoIds = resolveEffectiveSelectedPhotoIds(input);
  const focusPhotoId = resolveFocusPhotoId(input, selectedPhotoIds);
  const focusPhotoName = focusPhotoId ? input.getPhotoName(focusPhotoId) : undefined;

  let locationId: string | undefined;
  let locationLabel: string | undefined;

  if (input.phoneBrowser) {
    locationId = input.phoneBrowser.location.id;
    locationLabel = input.phoneBrowser.location.label || input.phoneBrowser.location.path;
  } else if (input.locationFilter !== 'all') {
    locationId = input.locationFilter;
    locationLabel = locationLabelForId(input.locations, input.locationFilter);
  }

  const ctx: AssistantScreenContext = {
    screen,
    screenLabel: buildScreenLabel(screen, input, focusPhotoName),
    locationId,
    locationLabel,
    focusPhotoId,
    focusPhotoName,
    selectedPhotoIds: selectedPhotoIds.length > 0 ? selectedPhotoIds : undefined,
    similarToPhotoId: input.similarFilter?.anchorId,
  };

  if (screen === 'library' || screen === 'lightbox') {
    const filters = buildLibraryFilters(input);
    if (filters) ctx.filters = filters;
  }

  if (screen === 'people') {
    ctx.peopleTab = input.aiHubTab;
    if (input.selectedPersonId) {
      ctx.personId = input.selectedPersonId;
      ctx.personName = personNameForId(input.people, input.selectedPersonId);
    }
  }

  if (screen === 'tool') {
    ctx.tool = toolFromLeaf(input.contentNavLeafId);
  }

  if (screen === 'settings') {
    ctx.settingsSection = settingsSectionFromLeaf(input.contentNavLeafId);
  }

  if (screen === 'phone' && input.phoneBrowser) {
    ctx.phoneCategory = input.phoneBrowser.category;
    ctx.phoneChatId = input.phoneBrowser.chatId;
    ctx.phoneItemId = input.phoneBrowser.itemId;
  }

  return ctx;
}

export function formatAssistantContextLabel(ctx: AssistantScreenContext): string {
  const parts: string[] = [ctx.screenLabel];

  if (ctx.selectedPhotoIds && ctx.selectedPhotoIds.length > 1) {
    parts.push(`${ctx.selectedPhotoIds.length} selected`);
  }

  if (ctx.filters?.search) {
    parts.push(`"${ctx.filters.search}"`);
  } else if (ctx.filters?.personName) {
    parts.push(ctx.filters.personName);
  } else if (ctx.filters?.tag) {
    parts.push(`#${ctx.filters.tag}`);
  }

  if (ctx.focusPhotoId && ctx.selectedPhotoIds && ctx.selectedPhotoIds.length <= 1) {
    if (ctx.focusPhotoName && !parts.some((p) => p.includes(ctx.focusPhotoName!))) {
      // screenLabel may already include photo name for lightbox/editor
      if (ctx.screen !== 'lightbox' && ctx.screen !== 'editor') {
        parts.push(ctx.focusPhotoName);
      }
    }
  }

  return parts.join(' · ');
}

export function scopeLocationIdsFromContext(ctx: AssistantScreenContext): string[] | undefined {
  if (ctx.locationId) return [ctx.locationId];
  return undefined;
}
