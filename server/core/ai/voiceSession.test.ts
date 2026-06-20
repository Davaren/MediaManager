import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildVoiceSessionConfig } from './voiceSession.js';
import { DEFAULT_AI_SETTINGS } from '../../../src/shared/types.js';
import type { LibraryAssistantDeps } from './agentTools/execute.js';
import type { AiSettings, ManagedLocation, PersonWithStats } from '../../../src/shared/types.js';

const PEOPLE: PersonWithStats[] = [
  { id: 'p1', name: 'Sarah', photoCount: 10, faceCount: 8, createdAt: 0 },
];

const LOCATIONS: ManagedLocation[] = [
  {
    id: 'loc1',
    path: '/photos',
    label: 'Photos',
    addedAt: 0,
  },
];

const deps: LibraryAssistantDeps = {
  queryPhotosCount: () => 0,
  queryPhotos: () => ({ sections: [], total: 0, hasMore: false, offset: 0, sectionBoundaries: [] }),
  listPeople: () => PEOPLE,
  getLocations: () => LOCATIONS,
  findSimilar: async () => ({ anchorId: 'p1', matches: [] }),
  getPhotoAnalysis: () => null,
  getPhotoMetadata: () => null,
  planOrganize: () => ({
    pattern: 'year-month',
    moves: [],
    alreadyOrganized: 0,
    cleanupEmptyDirs: false,
  }),
  applyOrganize: async () => ({}),
  scanDupes: async () => ({}),
  startAnalysis: async () => ({}),
};

describe('buildVoiceSessionConfig', () => {
  it('includes system prompt, tools, and voice defaults', () => {
    const ai: AiSettings = {
      ...DEFAULT_AI_SETTINGS,
      aiCapabilities: {
        ...DEFAULT_AI_SETTINGS.aiCapabilities,
        libraryAssistantChat: true,
        voiceRealtime: true,
      },
      agentProvider: 'remote',
      remoteLlmPreset: 'grok',
    };
    const config = buildVoiceSessionConfig(ai, deps, {});
    assert.ok(config.instructions.includes('Sarah'));
    assert.ok(config.instructions.length > 50);
    assert.equal(config.voice, 'eve');
    assert.equal(config.turn_detection.type, 'server_vad');
    assert.equal(config.audio.input.format.rate, 24000);
    assert.equal(config.audio.input.transcription?.model, 'grok-transcribe');
    assert.ok(config.tools.length > 0);
    assert.equal(config.tools[0]?.type, 'function');
  });

  it('uses custom TTS voice id for realtime voice', () => {
    const ai = {
      ...DEFAULT_AI_SETTINGS,
      xaiTtsVoiceId: 'ara',
      aiCapabilities: {
        ...DEFAULT_AI_SETTINGS.aiCapabilities,
        libraryAssistantChat: true,
        voiceRealtime: true,
      },
    };
    const config = buildVoiceSessionConfig(ai, deps, {});
    assert.equal(config.voice, 'ara');
  });
});
