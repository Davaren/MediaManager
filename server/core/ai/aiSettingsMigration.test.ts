import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeAiSettings, looksLikeVisionModel } from './aiSettingsMigration';

describe('normalizeAiSettings', () => {
  it('migrates remoteLlmModel to remoteLlmCaptionModel', () => {
    const ai = normalizeAiSettings({
      remoteLlmModel: 'llama3.2',
      remoteLlmPreset: 'ollama',
    });
    assert.equal(ai.remoteLlmCaptionModel, 'llama3.2');
    assert.equal(ai.remoteLlmModel, 'llama3.2');
  });

  it('prefers remoteLlmCaptionModel when both are set', () => {
    const ai = normalizeAiSettings({
      remoteLlmModel: 'old',
      remoteLlmCaptionModel: 'llama3.2',
    });
    assert.equal(ai.remoteLlmCaptionModel, 'llama3.2');
  });

  it('resets caption model when it looks like a vision model on Ollama', () => {
    const ai = normalizeAiSettings({
      remoteLlmCaptionModel: 'llava',
      remoteLlmVisionModel: 'llava',
      remoteLlmPreset: 'ollama',
    });
    assert.equal(ai.remoteLlmCaptionModel, 'llama3.2');
    assert.equal(ai.remoteLlmVisionModel, 'llava');
  });

  it('defaults agentProvider to embedded when library assistant is enabled', () => {
    const ai = normalizeAiSettings({});
    assert.equal(ai.agentProvider, 'embedded');
  });

  it('infers agentProvider remote when remoteLlmAgentModel is set', () => {
    const ai = normalizeAiSettings({ remoteLlmAgentModel: 'gpt-4o-mini' });
    assert.equal(ai.agentProvider, 'remote');
  });

  it('merges agentEnabledTools defaults', () => {
    const ai = normalizeAiSettings({});
    assert.equal(ai.agentEnabledTools?.queryLibrary, true);
    assert.equal(ai.agentEnabledTools?.libraryAction, true);
  });

  it('moves vision-named legacy model to vision field', () => {
    const ai = normalizeAiSettings({
      remoteLlmModel: 'llama3.2-vision',
      remoteLlmPreset: 'ollama',
    });
    assert.equal(ai.remoteLlmVisionModel, 'llama3.2-vision');
    assert.equal(ai.remoteLlmCaptionModel, 'llama3.2');
  });
});

describe('looksLikeVisionModel', () => {
  it('matches qwen vl models', () => {
    assert.equal(looksLikeVisionModel('qwen2.5vl:7b'), true);
    assert.equal(looksLikeVisionModel('qwen3-vl:8b'), true);
  });

  it('does not match text-only chat models', () => {
    assert.equal(looksLikeVisionModel('llama3.2'), false);
    assert.equal(looksLikeVisionModel('qwen3.6'), false);
    assert.equal(looksLikeVisionModel('qwen3.6:27b'), false);
  });
});
