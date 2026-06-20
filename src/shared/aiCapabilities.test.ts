import { describe, expect, it } from 'vitest';
import {
  deriveCapabilitiesFromLegacy,
  isAiCapabilityEnabled,
  isLibraryAssistantChatEnabled,
  isLibraryAssistantSearchEnabled,
  mergeAiCapabilities,
  syncLegacyFromCapabilities,
} from './aiCapabilities';
import { DEFAULT_AI_SETTINGS } from './types';

describe('aiCapabilities', () => {
  it('merges defaults with overrides', () => {
    const caps = mergeAiCapabilities({ visionCaptions: true });
    expect(caps.visionCaptions).toBe(true);
    expect(caps.faceDetection).toBe(true);
    expect(caps.libraryAssistantChat).toBe(false);
  });

  it('derives from legacy caption and agent providers', () => {
    const derived = deriveCapabilitiesFromLegacy({
      captionProvider: 'remote',
      agentProvider: 'remote',
      nsfwCheckEnabled: false,
    });
    expect(derived.visionCaptions).toBe(true);
    expect(derived.libraryAssistantChat).toBe(true);
    expect(derived.nsfwClassification).toBe(false);
  });

  it('syncs legacy fields from capabilities', () => {
    const ai = {
      ...DEFAULT_AI_SETTINGS,
      aiCapabilities: mergeAiCapabilities({
        visionCaptions: true,
        libraryAssistantChat: true,
        sceneClassification: false,
      }),
    };
    const legacy = syncLegacyFromCapabilities(ai);
    expect(legacy.captionProvider).toBe('remote');
    expect(legacy.agentProvider).toBe('embedded');
    expect(legacy.analysisSteps?.sceneTags).toBe(false);
  });

  it('prefers explicit capability map over legacy', () => {
    const settings = {
      ...DEFAULT_AI_SETTINGS,
      captionProvider: 'none' as const,
      aiCapabilities: { visionCaptions: true },
    };
    expect(isAiCapabilityEnabled(settings, 'visionCaptions')).toBe(true);
  });

  it('isLibraryAssistantChatEnabled respects capability flag', () => {
    expect(isLibraryAssistantChatEnabled(undefined)).toBe(false);
    expect(
      isLibraryAssistantChatEnabled({
        ...DEFAULT_AI_SETTINGS,
        aiCapabilities: { libraryAssistantChat: false },
      }),
    ).toBe(false);
    expect(
      isLibraryAssistantChatEnabled({
        ...DEFAULT_AI_SETTINGS,
        aiCapabilities: { libraryAssistantChat: true },
      }),
    ).toBe(true);
  });

  it('isLibraryAssistantSearchEnabled respects capability flag', () => {
    expect(
      isLibraryAssistantSearchEnabled({
        ...DEFAULT_AI_SETTINGS,
        aiCapabilities: { libraryAssistantSearch: false },
      }),
    ).toBe(false);
  });
});
