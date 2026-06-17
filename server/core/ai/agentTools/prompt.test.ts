import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  defaultAgentEnabledTools,
  isAgentToolEnabled,
  mergeAgentEnabledTools,
} from '../../../../src/shared/agentTools';
import { buildSystemPrompt, resolveAgentPrompt, buildContextSection } from '../../../../src/shared/agentPrompt';
import { DEFAULT_AGENT_PROMPT, DEFAULT_AI_SETTINGS } from '../../../../src/shared/types';
import type { AssistantScreenContext } from '../../../../src/shared/types';

describe('mergeAgentEnabledTools', () => {
  it('defaults action tools to off', () => {
    const merged = mergeAgentEnabledTools(undefined);
    assert.equal(merged.startAnalysis, false);
    assert.equal(merged.startDuplicateScan, false);
    assert.equal(merged.applyOrganize, false);
    assert.equal(merged.searchPhotos, true);
    assert.equal(merged.searchPhotosByDate, true);
  });

  it('respects user overrides', () => {
    const merged = mergeAgentEnabledTools({ startAnalysis: true });
    assert.equal(merged.startAnalysis, true);
  });
});

describe('resolveAgentPrompt', () => {
  it('falls back to default when empty', () => {
    assert.equal(resolveAgentPrompt(''), DEFAULT_AGENT_PROMPT);
    assert.equal(resolveAgentPrompt('  '), DEFAULT_AGENT_PROMPT);
  });

  it('uses custom prompt when provided', () => {
    assert.equal(resolveAgentPrompt('Custom assistant rules.'), 'Custom assistant rules.');
  });
});

describe('buildSystemPrompt', () => {
  it('includes behavioral instructions and tool routing', () => {
    const ai = { ...DEFAULT_AI_SETTINGS, agentProvider: 'remote' as const };
    const prompt = buildSystemPrompt(ai, [], []);
    assert.match(prompt, /Library Assistant/);
    assert.match(prompt, /Hallucinating photo content/);
    assert.match(prompt, /searchPhotos/);
    assert.match(prompt, /Tool routing:/);
    assert.match(prompt, /Known people:/);
  });

  it('excludes disabled tools from prompt', () => {
    const ai = {
      ...DEFAULT_AI_SETTINGS,
      agentEnabledTools: { findSimilar: false, listPeople: false },
    };
    const prompt = buildSystemPrompt(ai, [], []);
    assert.match(prompt, /searchPhotos/);
    assert.doesNotMatch(prompt, /findSimilar/);
    assert.doesNotMatch(prompt, /listPeople/);
  });

  it('uses custom agentPrompt when set', () => {
    const ai = {
      ...DEFAULT_AI_SETTINGS,
      agentPrompt: 'Always be extra brief.',
    };
    const prompt = buildSystemPrompt(ai, [], []);
    assert.match(prompt, /^Always be extra brief\./);
  });

  it('includes UI context and pronoun rules when context is provided', () => {
    const ai = { ...DEFAULT_AI_SETTINGS };
    const context: AssistantScreenContext = {
      screen: 'library',
      screenLabel: 'Browse · Mom backup',
      locationId: 'loc1',
      locationLabel: 'Mom backup',
      focusPhotoId: 'photo-1',
      focusPhotoName: 'beach.jpg',
      selectedPhotoIds: ['photo-1', 'photo-2'],
      filters: { search: 'sunset' },
    };
    const prompt = buildSystemPrompt(ai, [], [], context);
    assert.match(prompt, /Current UI context:/);
    assert.match(prompt, /Focus photo: "beach\.jpg"/);
    assert.match(prompt, /Selected photos \(2\)/);
    assert.match(prompt, /this photo/);
    assert.match(prompt, /selectedPhotoIds/);
    assert.equal(buildContextSection(context).includes('Active filters'), true);
  });
});

describe('isAgentToolEnabled', () => {
  it('required reply stays enabled even when toggled off in settings', () => {
    const ai = { ...DEFAULT_AI_SETTINGS, agentEnabledTools: { reply: false } };
    assert.equal(isAgentToolEnabled(ai, 'reply'), true);
  });
});

describe('defaultAgentEnabledTools', () => {
  it('includes every catalog tool', () => {
    const defaults = defaultAgentEnabledTools();
    assert.ok('planOrganize' in defaults);
    assert.ok('describePhoto' in defaults);
  });
});
