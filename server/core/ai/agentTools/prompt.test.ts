import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  defaultAgentEnabledTools,
  isAgentToolEnabled,
  mergeAgentEnabledTools,
} from '../../../../src/shared/agentTools';
import {
  buildAssistantLlmPrompt,
  resolveAgentPrompt,
  buildContextSection,
  buildSessionMemorySection,
} from '../../../../src/shared/agentPrompt';
import { DEFAULT_AGENT_PROMPT, DEFAULT_AI_SETTINGS } from '../../../../src/shared/types';
import type { AssistantScreenContext, PersonWithStats } from '../../../../src/shared/types';

describe('mergeAgentEnabledTools', () => {
  it('defaults libraryAction on', () => {
    const merged = mergeAgentEnabledTools(undefined);
    assert.equal(merged.libraryAction, true);
    assert.equal(merged.queryLibrary, true);
  });

  it('maps legacy tool toggles to consolidated groups', () => {
    const merged = mergeAgentEnabledTools({ startAnalysis: false });
    assert.equal(merged.libraryAction, false);
  });
});

describe('resolveAgentPrompt', () => {
  it('falls back to default when empty', () => {
    assert.equal(resolveAgentPrompt(''), DEFAULT_AGENT_PROMPT);
  });
});

describe('buildAssistantLlmPrompt', () => {
  it('includes behavioral instructions', () => {
    const ai = { ...DEFAULT_AI_SETTINGS, agentProvider: 'remote' as const };
    const prompt = buildAssistantLlmPrompt(ai, [], []);
    assert.match(prompt, /library assistant/i);
    assert.match(prompt, /Known people:/);
  });

  it('includes UI context when provided', () => {
    const ai = { ...DEFAULT_AI_SETTINGS };
    const context: AssistantScreenContext = {
      screen: 'library',
      screenLabel: 'Browse',
      focusPhotoId: 'photo-1',
      focusPhotoName: 'beach.jpg',
    };
    const prompt = buildAssistantLlmPrompt(ai, [], [], context);
    assert.match(prompt, /Focus photo/);
    assert.equal(buildContextSection(context).includes('beach.jpg'), true);
  });

  it('includes session memory when session state is provided', () => {
    const people = [{ id: 'p1', name: 'Darren', photoCount: 10, faceCount: 8, createdAt: 0 }];
    const session = {
      lastUserIntent: 'photos of Darren',
      lastSearchFilters: { personIds: ['p1'] },
      lastResultCount: 10,
    };
    const prompt = buildAssistantLlmPrompt(DEFAULT_AI_SETTINGS, people, [], undefined, session);
    assert.match(prompt, /Assistant session/);
    assert.match(prompt, /Darren/);
    const section = buildSessionMemorySection(session, people);
    assert.match(section, /photos of Darren/);
  });
});

describe('isAgentToolEnabled', () => {
  it('respects consolidated tool toggles', () => {
    const ai = {
      ...DEFAULT_AI_SETTINGS,
      agentEnabledTools: { queryLibrary: false },
    };
    assert.equal(isAgentToolEnabled(ai, 'queryLibrary'), false);
  });
});

describe('defaultAgentEnabledTools', () => {
  it('includes every catalog tool', () => {
    const defaults = defaultAgentEnabledTools();
    assert.ok('queryLibrary' in defaults);
    assert.ok('describeMedia' in defaults);
  });
});
