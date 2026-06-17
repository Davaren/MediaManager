import type { AiSettings } from './types';

export type AgentToolId =
  | 'searchPhotos'
  | 'searchPhotosByDate'
  | 'listPeople'
  | 'listLocations'
  | 'findSimilar'
  | 'describePhoto'
  | 'planOrganize'
  | 'startDuplicateScan'
  | 'startAnalysis'
  | 'applyOrganize'
  | 'reply';

export type AgentToolCategory = 'search' | 'library' | 'organize' | 'duplicates' | 'analysis' | 'meta';

export type AgentToolRisk = 'read' | 'plan' | 'action';

export interface AgentToolDefinition {
  id: AgentToolId;
  label: string;
  description: string;
  category: AgentToolCategory;
  risk: AgentToolRisk;
  defaultEnabled: boolean;
  /** Always available when assistant is on; hidden from settings toggles. */
  required?: boolean;
}

export const AGENT_TOOL_CATALOG: AgentToolDefinition[] = [
  {
    id: 'searchPhotos',
    label: 'Search photos',
    description: 'Find photos by keywords, people, tags, kind, or faces.',
    category: 'search',
    risk: 'read',
    defaultEnabled: true,
  },
  {
    id: 'searchPhotosByDate',
    label: 'Search by date',
    description: 'Find photos taken on a specific day, month, year, or date range.',
    category: 'search',
    risk: 'read',
    defaultEnabled: true,
  },
  {
    id: 'findSimilar',
    label: 'Find similar photos',
    description: 'Find visually similar photos to a given photo.',
    category: 'search',
    risk: 'read',
    defaultEnabled: true,
  },
  {
    id: 'listPeople',
    label: 'List people',
    description: 'List named people and photo counts.',
    category: 'library',
    risk: 'read',
    defaultEnabled: true,
  },
  {
    id: 'listLocations',
    label: 'List locations',
    description: 'List mounted folders and backups.',
    category: 'library',
    risk: 'read',
    defaultEnabled: true,
  },
  {
    id: 'describePhoto',
    label: 'Describe photo',
    description: 'Read AI caption, tags, faces, and scene info for one photo.',
    category: 'library',
    risk: 'read',
    defaultEnabled: true,
  },
  {
    id: 'planOrganize',
    label: 'Preview organize plan',
    description: 'Preview how photos would be sorted into dated folders (no file moves).',
    category: 'organize',
    risk: 'plan',
    defaultEnabled: true,
  },
  {
    id: 'applyOrganize',
    label: 'Apply organize plan',
    description: 'Move or copy files according to a confirmed organize plan.',
    category: 'organize',
    risk: 'action',
    defaultEnabled: false,
  },
  {
    id: 'startDuplicateScan',
    label: 'Scan for duplicates',
    description: 'Start a background duplicate scan for selected locations.',
    category: 'duplicates',
    risk: 'action',
    defaultEnabled: false,
  },
  {
    id: 'startAnalysis',
    label: 'Start AI analysis',
    description: 'Start background face/scene/caption analysis for selected photos.',
    category: 'analysis',
    risk: 'action',
    defaultEnabled: false,
  },
  {
    id: 'reply',
    label: 'Reply',
    description: 'Plain-language reply when no tool is needed.',
    category: 'meta',
    risk: 'read',
    defaultEnabled: true,
    required: true,
  },
];

export const AGENT_TOOL_CATEGORY_LABELS: Record<AgentToolCategory, string> = {
  search: 'Search',
  library: 'Library info',
  organize: 'Organize',
  duplicates: 'Duplicates',
  analysis: 'Analysis',
  meta: 'Meta',
};

export function defaultAgentEnabledTools(): Record<AgentToolId, boolean> {
  const map = {} as Record<AgentToolId, boolean>;
  for (const tool of AGENT_TOOL_CATALOG) {
    map[tool.id] = tool.defaultEnabled;
  }
  return map;
}

export function mergeAgentEnabledTools(
  raw: Partial<Record<AgentToolId, boolean>> | undefined,
): Record<AgentToolId, boolean> {
  const defaults = defaultAgentEnabledTools();
  if (!raw) return defaults;
  return { ...defaults, ...raw };
}

export function isAgentToolEnabled(settings: AiSettings, toolId: AgentToolId): boolean {
  const def = agentToolDefinition(toolId);
  if (def?.required) return true;
  const merged = mergeAgentEnabledTools(settings.agentEnabledTools);
  return merged[toolId] ?? false;
}

export function enabledAgentTools(settings: AiSettings): AgentToolDefinition[] {
  return AGENT_TOOL_CATALOG.filter(
    (tool) => tool.required || isAgentToolEnabled(settings, tool.id),
  );
}

export function toggleableAgentTools(): AgentToolDefinition[] {
  return AGENT_TOOL_CATALOG.filter((tool) => !tool.required && tool.id !== 'reply');
}

export function agentToolDefinition(id: AgentToolId): AgentToolDefinition | undefined {
  return AGENT_TOOL_CATALOG.find((t) => t.id === id);
}

export function agentRiskLabel(risk: AgentToolRisk): string {
  switch (risk) {
    case 'read':
      return 'Read';
    case 'plan':
      return 'Preview';
    case 'action':
      return 'Action';
  }
}
