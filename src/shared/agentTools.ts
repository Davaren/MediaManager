import type { AiSettings } from './types';

export type AgentToolId =
  | 'queryLibrary'
  | 'describeMedia'
  | 'generateMedia'
  | 'libraryAction'
  | 'listLibrary';

export type AgentToolCategory = 'search' | 'library' | 'organize' | 'duplicates' | 'analysis';

export type AgentToolRisk = 'read' | 'plan' | 'action';

export interface AgentToolDefinition {
  id: AgentToolId;
  label: string;
  description: string;
  category: AgentToolCategory;
  risk: AgentToolRisk;
  defaultEnabled: boolean;
}

export const AGENT_TOOL_CATALOG: AgentToolDefinition[] = [
  {
    id: 'queryLibrary',
    label: 'Query library',
    description: 'Search, count, or sample photos, videos, and audio by filters.',
    category: 'search',
    risk: 'read',
    defaultEnabled: true,
  },
  {
    id: 'describeMedia',
    label: 'Describe media',
    description: 'Describe a photo or find visually similar images.',
    category: 'search',
    risk: 'read',
    defaultEnabled: true,
  },
  {
    id: 'listLibrary',
    label: 'List library',
    description: 'List named people or mounted locations.',
    category: 'library',
    risk: 'read',
    defaultEnabled: true,
  },
  {
    id: 'generateMedia',
    label: 'Generate media',
    description: 'Create an image or short video from a prompt. Image generation supports up to 6 library photos plus a person avatar (or 7 photos without avatar) for multi-reference likeness.',
    category: 'library',
    risk: 'read',
    defaultEnabled: true,
  },
  {
    id: 'libraryAction',
    label: 'Library actions',
    description: 'Organize, scan duplicates, or run AI analysis (may require confirmation).',
    category: 'organize',
    risk: 'action',
    defaultEnabled: true,
  },
];

export const AGENT_TOOL_CATEGORY_LABELS: Record<AgentToolCategory, string> = {
  search: 'Search',
  library: 'Library info',
  organize: 'Organize',
  duplicates: 'Duplicates',
  analysis: 'Analysis',
};

/** Maps legacy settings keys to consolidated tool groups. */
const LEGACY_TOOL_ALIASES: Record<string, AgentToolId> = {
  searchPhotos: 'queryLibrary',
  requestPhotos: 'queryLibrary',
  findSimilar: 'describeMedia',
  describePhoto: 'describeMedia',
  listPeople: 'listLibrary',
  listLocations: 'listLibrary',
  generateImage: 'generateMedia',
  generateVideo: 'generateMedia',
  planOrganize: 'libraryAction',
  startDuplicateScan: 'libraryAction',
  startAnalysis: 'libraryAction',
  applyOrganize: 'libraryAction',
};

export function defaultAgentEnabledTools(): Record<AgentToolId, boolean> {
  const map = {} as Record<AgentToolId, boolean>;
  for (const tool of AGENT_TOOL_CATALOG) {
    map[tool.id] = tool.defaultEnabled;
  }
  return map;
}

export function mergeAgentEnabledTools(
  raw: Partial<Record<string, boolean>> | undefined,
): Record<AgentToolId, boolean> {
  const defaults = defaultAgentEnabledTools();
  if (!raw) return defaults;
  const merged = { ...defaults };
  for (const [key, value] of Object.entries(raw)) {
    const target = LEGACY_TOOL_ALIASES[key] ?? (key as AgentToolId);
    if (target in merged && typeof value === 'boolean') {
      merged[target] = merged[target] && value;
    }
  }
  return merged;
}

export function isAgentToolEnabled(settings: AiSettings, toolId: AgentToolId): boolean {
  const merged = mergeAgentEnabledTools(settings.agentEnabledTools);
  return merged[toolId] ?? false;
}

export function enabledAgentTools(settings: AiSettings): AgentToolDefinition[] {
  return AGENT_TOOL_CATALOG.filter((tool) => isAgentToolEnabled(settings, tool.id));
}

export function toggleableAgentTools(): AgentToolDefinition[] {
  return AGENT_TOOL_CATALOG.filter((tool) => tool.id !== 'queryLibrary');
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
