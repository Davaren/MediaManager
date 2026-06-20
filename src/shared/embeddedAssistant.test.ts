import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildOpenAiTools, buildEmbeddedOpenAiTools } from './agentToolsRegistry';
import { buildAssistantLlmPrompt } from './agentPrompt';
import { enrichFastPathSearchArgs, hasActionableSearchArgs, inferMediaKindFromMessage } from './assistantSearch';
import { DEFAULT_AI_SETTINGS } from './types';

describe('hasActionableSearchArgs', () => {
  it('detects person ids', () => {
    assert.equal(hasActionableSearchArgs({ personIds: ['p1'] }), true);
    assert.equal(hasActionableSearchArgs({}), false);
  });
});

describe('inferMediaKindFromMessage', () => {
  it('detects video kind', () => {
    assert.equal(inferMediaKindFromMessage('videos of Darren'), 'video');
  });
});

describe('enrichFastPathSearchArgs', () => {
  it('extracts year from message', () => {
    const args = enrichFastPathSearchArgs('photos of Darren from 2002', {});
    assert.equal(args.year, 2002);
  });
});

describe('buildAssistantLlmPrompt', () => {
  it('is compact', () => {
    const ai = DEFAULT_AI_SETTINGS;
    const prompt = buildAssistantLlmPrompt(ai, [], []);
    assert.match(prompt, /library assistant/i);
    assert.ok(prompt.length < 4000);
  });
});

describe('buildEmbeddedOpenAiTools', () => {
  it('omits generation tools when capabilities are off', () => {
    const ai = {
      ...DEFAULT_AI_SETTINGS,
      aiCapabilities: {
        ...DEFAULT_AI_SETTINGS.aiCapabilities,
        imageGeneration: false,
        videoGeneration: false,
      },
    };
    const tools = buildEmbeddedOpenAiTools(ai);
    const names = tools.map((t) => t.function.name);
    assert.ok(names.includes('queryLibrary'));
    assert.ok(!names.includes('generateMedia'));
  });

  it('includes generation tools when capabilities are on', () => {
    const ai = {
      ...DEFAULT_AI_SETTINGS,
      aiCapabilities: {
        ...DEFAULT_AI_SETTINGS.aiCapabilities,
        imageGeneration: true,
        videoGeneration: true,
      },
    };
    const tools = buildEmbeddedOpenAiTools(ai);
    const names = tools.map((t) => t.function.name);
    assert.ok(names.includes('generateMedia'));
  });
});

describe('buildOpenAiTools', () => {
  it('exposes consolidated tool ids only', () => {
    const tools = buildOpenAiTools(DEFAULT_AI_SETTINGS);
    const names = new Set(tools.map((t) => t.function.name));
    for (const name of names) {
      assert.ok(
        ['queryLibrary', 'describeMedia', 'generateMedia', 'libraryAction', 'listLibrary'].includes(
          name,
        ),
      );
    }
  });
});
