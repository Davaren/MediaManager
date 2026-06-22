import type { AiSettings, AnalysisSteps } from './types';
import { DEFAULT_ANALYSIS_STEPS, resolveAnalysisSteps } from './analysisSteps';
import type { AiModality } from './aiProviders';

export type AiCapabilityId =
  | 'faceDetection'
  | 'faceEmbeddings'
  | 'sceneClassification'
  | 'visionCaptions'
  | 'nsfwClassification'
  | 'libraryAssistantSearch'
  | 'libraryAssistantChat'
  | 'imageGeneration'
  | 'videoGeneration'
  | 'tts'
  | 'voiceRealtime'
  | 'faceAutoAssign'
  | 'facePlaceholderCreate';

export type AiCapabilityCategory = 'analysis' | 'faces' | 'assistant' | 'captioning';

export interface AiCapabilityDefinition {
  id: AiCapabilityId;
  label: string;
  description: string;
  category: AiCapabilityCategory;
  defaultEnabled: boolean;
  modality?: AiModality;
}

export const AI_CAPABILITY_CATALOG: AiCapabilityDefinition[] = [
  {
    id: 'faceDetection',
    label: 'Face detection',
    description: 'Find face regions in photos during analyze.',
    category: 'analysis',
    defaultEnabled: true,
  },
  {
    id: 'faceEmbeddings',
    label: 'Face embeddings',
    description: 'Compute likeness vectors for people matching.',
    category: 'analysis',
    defaultEnabled: true,
  },
  {
    id: 'sceneClassification',
    label: 'Scene tags',
    description: 'CLIP-based scene classification during analyze.',
    category: 'analysis',
    defaultEnabled: true,
  },
  {
    id: 'visionCaptions',
    label: 'AI captions',
    description: 'Generate photo captions and tags during analyze.',
    category: 'captioning',
    defaultEnabled: false,
    modality: 'captioning',
  },
  {
    id: 'nsfwClassification',
    label: 'NSFW detection',
    description: 'Flag adult content during analysis.',
    category: 'analysis',
    defaultEnabled: true,
  },
  {
    id: 'libraryAssistantSearch',
    label: 'Library search',
    description: 'Natural-language library search without a chat model.',
    category: 'assistant',
    defaultEnabled: true,
  },
  {
    id: 'libraryAssistantChat',
    label: 'Assistant chat',
    description: 'Open-ended assistant chat, actions, and generation (requires a chat model).',
    category: 'assistant',
    defaultEnabled: false,
    modality: 'chat',
  },
  {
    id: 'imageGeneration',
    label: 'Image generation',
    description: 'Generate images from the Library Assistant.',
    category: 'assistant',
    defaultEnabled: false,
    modality: 'imageGeneration',
  },
  {
    id: 'videoGeneration',
    label: 'Video generation',
    description: 'Generate short videos from the Library Assistant or AI Hub Generate tab.',
    category: 'assistant',
    defaultEnabled: false,
    modality: 'videoGeneration',
  },
  {
    id: 'tts',
    label: 'Text-to-speech',
    description: 'Speak assistant replies aloud.',
    category: 'assistant',
    defaultEnabled: false,
    modality: 'tts',
  },
  {
    id: 'voiceRealtime',
    label: 'Voice mode',
    description: 'Realtime speech-to-speech assistant conversations.',
    category: 'assistant',
    defaultEnabled: false,
    modality: 'voiceRealtime',
  },
  {
    id: 'faceAutoAssign',
    label: 'Auto-assign people',
    description: 'Auto-assign known people during analysis.',
    category: 'faces',
    defaultEnabled: false,
  },
  {
    id: 'facePlaceholderCreate',
    label: 'Placeholder people',
    description: 'Auto-create placeholder people for face clusters.',
    category: 'faces',
    defaultEnabled: false,
  },
];

export function defaultAiCapabilities(): Record<AiCapabilityId, boolean> {
  const map = {} as Record<AiCapabilityId, boolean>;
  for (const cap of AI_CAPABILITY_CATALOG) {
    map[cap.id] = cap.defaultEnabled;
  }
  return map;
}

export function mergeAiCapabilities(
  raw: Partial<Record<AiCapabilityId, boolean>> | undefined,
): Record<AiCapabilityId, boolean> {
  return { ...defaultAiCapabilities(), ...raw };
}

export function capabilityDefinition(id: AiCapabilityId): AiCapabilityDefinition | undefined {
  return AI_CAPABILITY_CATALOG.find((c) => c.id === id);
}

export function deriveCapabilitiesFromLegacy(ai: Partial<AiSettings>): Partial<Record<AiCapabilityId, boolean>> {
  const steps = resolveAnalysisSteps(ai as AiSettings);
  return {
    faceDetection: steps.faceDetection,
    faceEmbeddings: steps.faceEmbeddings,
    sceneClassification: steps.sceneTags,
    visionCaptions: ai.captionProvider === 'remote',
    nsfwClassification: ai.nsfwCheckEnabled !== false,
    libraryAssistantSearch: true,
    libraryAssistantChat:
      ai.agentProvider === 'remote' ||
      ai.agentProvider === 'embedded' ||
      Boolean(ai.remoteLlmAgentModel?.trim()) ||
      ai.aiModalityProviders?.chat?.provider?.kind === 'embedded',
    imageGeneration: false,
    videoGeneration: false,
    tts: false,
    voiceRealtime: false,
    faceAutoAssign: ai.faceAutoAssignEnabled ?? false,
    facePlaceholderCreate: ai.facePlaceholderAutoCreate ?? false,
  };
}

export function syncLegacyFromCapabilities(ai: AiSettings): Partial<AiSettings> {
  const caps = mergeAiCapabilities(ai.aiCapabilities);
  const steps: AnalysisSteps = {
    faceDetection: caps.faceDetection,
    faceEmbeddings: caps.faceEmbeddings,
    sceneTags: caps.sceneClassification,
    captions: caps.visionCaptions,
  };
  return {
    captionProvider: caps.visionCaptions ? 'remote' : 'none',
    agentProvider: caps.libraryAssistantChat
      ? ai.aiModalityProviders?.chat?.provider?.kind === 'embedded'
        ? 'embedded'
        : 'remote'
      : 'none',
    analysisSteps: steps,
    nsfwCheckEnabled: caps.nsfwClassification,
    faceAutoAssignEnabled: caps.faceAutoAssign,
    facePlaceholderAutoCreate: caps.facePlaceholderCreate,
  };
}

export function isAiCapabilityEnabled(settings: AiSettings, id: AiCapabilityId): boolean {
  const merged = mergeAiCapabilities(settings.aiCapabilities);
  if (settings.aiCapabilities && id in settings.aiCapabilities) {
    return merged[id];
  }
  const derived = deriveCapabilitiesFromLegacy(settings);
  return derived[id] ?? merged[id];
}

/** Whether local library search assistant is enabled (no LLM required). */
export function isLibraryAssistantSearchEnabled(ai: AiSettings | undefined): boolean {
  if (!ai) return false;
  return isAiCapabilityEnabled(ai, 'libraryAssistantSearch');
}

/** Whether Library Assistant chat is enabled in AI settings (independent of platform). */
export function isLibraryAssistantChatEnabled(ai: AiSettings | undefined): boolean {
  if (!ai) return false;
  return isAiCapabilityEnabled(ai, 'libraryAssistantChat');
}

export function resolveAnalysisStepsFromCapabilities(settings: AiSettings): AnalysisSteps {
  if (!settings.aiCapabilities) {
    return resolveAnalysisSteps(settings);
  }
  const caps = mergeAiCapabilities(settings.aiCapabilities);
  return {
    faceDetection: caps.faceDetection,
    faceEmbeddings: caps.faceEmbeddings,
    sceneTags: caps.sceneClassification,
    captions: caps.visionCaptions,
  };
}

export const AI_SETTINGS_SECTIONS = [
  { id: 'overview', label: 'Overview' },
  { id: 'analysis', label: 'Library analysis' },
  { id: 'faces', label: 'Face matching' },
  { id: 'captions', label: 'Captions' },
  { id: 'assistant', label: 'Library Assistant' },
  { id: 'performance', label: 'Performance' },
] as const;

export type AiSettingsSectionId = (typeof AI_SETTINGS_SECTIONS)[number]['id'];
