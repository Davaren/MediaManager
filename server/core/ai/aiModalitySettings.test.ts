import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeAiSettings, resolveAgentModel } from './aiSettingsMigration';
import {
  aiSettingsForProviderCall,
  migrateCaptioningSettings,
  migrateModalityProviders,
  resolveProviderBaseUrl,
} from './aiModalitySettings';
import { DEFAULT_AI_SETTINGS } from '../../../src/shared/types';

describe('aiModalitySettings migration', () => {
  it('seeds captioning from legacy remote LLM fields', () => {
    const merged = normalizeAiSettings({
      captionProvider: 'remote',
      agentProvider: 'remote',
      remoteLlmPreset: 'grok',
      remoteLlmCaptionModel: 'grok-2-vision-1212',
      remoteLlmAgentModel: 'grok-4.3',
      remoteLlmBaseUrl: 'https://api.x.ai/v1',
    });
    assert.equal(merged.captioning?.provider.kind, 'xai');
    assert.equal(merged.captioning?.provider.model, 'grok-2-vision-1212');
    assert.equal(merged.aiModalityProviders?.chat?.provider.model, 'grok-4.3');
  });

  it('keeps captioning separate from chat provider', () => {
    const raw = {
      ...DEFAULT_AI_SETTINGS,
      captionProvider: 'remote' as const,
      agentProvider: 'remote' as const,
      remoteLlmPreset: 'ollama' as const,
      remoteLlmCaptionModel: 'llama3.2',
      remoteLlmVisionModel: 'llama3.2-vision',
      remoteLlmAgentModel: 'qwen3.6',
      remoteLlmBaseUrl: 'http://127.0.0.1:11434/v1',
    };
    const captioning = migrateCaptioningSettings(undefined, raw);
    const modalities = migrateModalityProviders(undefined, raw);
    assert.equal(captioning.provider.model, 'llama3.2');
    assert.equal(captioning.provider.visionModel, 'llama3.2-vision');
    assert.equal(modalities.chat?.provider.model, 'qwen3.6');
  });

  it('uses preset default base URL when modality omits baseUrl', () => {
    const patched = {
      ...DEFAULT_AI_SETTINGS,
      remoteLlmBaseUrl: 'http://127.0.0.1:11434/v1',
      captioning: {
        provider: { kind: 'xai' as const, model: 'grok-2-vision-1212', useSharedApiKey: true },
        useForNsfwVisionFallback: true,
      },
    };
    assert.equal(
      resolveProviderBaseUrl(patched.captioning.provider, patched.remoteLlmBaseUrl),
      'https://api.x.ai/v1',
    );
  });

  it('keeps xAI chat settings when captions use Ollama', () => {
    const merged = normalizeAiSettings({
      captionProvider: 'remote',
      agentProvider: 'remote',
      remoteLlmPreset: 'grok',
      remoteLlmBaseUrl: 'http://127.0.0.1:11434/v1',
      remoteLlmCaptionModel: 'llama3.2',
      remoteLlmVisionModel: 'llama3.2-vision',
      remoteLlmAgentModel: 'grok-3-mini-fast',
      remoteLlmApiKey: 'test-key',
      aiCapabilities: { libraryAssistantChat: true, visionCaptions: true },
      captioning: {
        provider: {
          kind: 'ollama',
          baseUrl: 'http://127.0.0.1:11434/v1',
          model: 'llama3.2',
          visionModel: 'llama3.2-vision',
        },
        useForNsfwVisionFallback: true,
      },
      aiModalityProviders: {
        chat: {
          provider: {
            kind: 'xai',
            baseUrl: 'https://api.x.ai/v1',
            model: 'grok-3-mini-fast',
            apiKey: 'test-key',
            useSharedApiKey: false,
          },
        },
      },
    });

    assert.equal(merged.captioning?.provider.kind, 'ollama');
    assert.equal(merged.aiModalityProviders?.chat?.provider.kind, 'xai');
    assert.equal(merged.aiModalityProviders?.chat?.provider.model, 'grok-3-mini-fast');
    assert.equal(merged.remoteLlmAgentModel, 'grok-3-mini-fast');
    assert.equal(merged.remoteLlmBaseUrl, 'https://api.x.ai/v1');

    const chatAi = aiSettingsForProviderCall(merged, 'chat');
    assert.equal(chatAi.remoteLlmPreset, 'grok');
    assert.equal(chatAi.remoteLlmBaseUrl, 'https://api.x.ai/v1');
    assert.equal(chatAi.remoteLlmAgentModel, 'grok-3-mini-fast');
  });

  it('preserves image generation capability after normalize', () => {
    const merged = normalizeAiSettings({
      ...DEFAULT_AI_SETTINGS,
      agentProvider: 'remote',
      remoteLlmPreset: 'grok',
      remoteLlmApiKey: 'test-key',
      aiCapabilities: { libraryAssistantChat: true, imageGeneration: true },
      aiModalityProviders: {
        chat: {
          provider: {
            kind: 'xai',
            baseUrl: 'https://api.x.ai/v1',
            model: 'grok-3-mini-fast',
            useSharedApiKey: true,
          },
        },
        imageGeneration: {
          provider: {
            kind: 'xai',
            baseUrl: 'https://api.x.ai/v1',
            model: 'grok-imagine-image-quality',
            useSharedApiKey: true,
          },
        },
      },
    });

    assert.equal(merged.aiCapabilities?.imageGeneration, true);
    assert.equal(merged.aiModalityProviders?.imageGeneration?.provider.kind, 'xai');
  });

  it('moves grok chat models off Ollama to xAI', () => {
    const merged = normalizeAiSettings({
      captionProvider: 'remote',
      agentProvider: 'remote',
      remoteLlmPreset: 'ollama',
      remoteLlmBaseUrl: 'http://127.0.0.1:11434/v1',
      remoteLlmCaptionModel: 'llama3.2',
      remoteLlmAgentModel: 'grok-3-mini-fast',
      aiCapabilities: { libraryAssistantChat: true, visionCaptions: true },
      captioning: {
        provider: {
          kind: 'ollama',
          baseUrl: 'http://127.0.0.1:11434/v1',
          model: 'llama3.2',
          visionModel: 'llama3.2-vision',
        },
        useForNsfwVisionFallback: true,
      },
      aiModalityProviders: {
        chat: {
          provider: {
            kind: 'ollama',
            baseUrl: 'http://127.0.0.1:11434/v1',
            model: 'grok-3-mini-fast',
          },
        },
      },
    });

    assert.equal(merged.aiModalityProviders?.chat?.provider.kind, 'xai');
    assert.equal(merged.aiModalityProviders?.chat?.provider.model, 'grok-4.3');
  });

  it('keeps grok-4.1-fast in settings while resolving API slug at call time', () => {
    const merged = normalizeAiSettings({
      agentProvider: 'remote',
      remoteLlmPreset: 'grok',
      remoteLlmApiKey: 'test-key',
      remoteLlmAgentModel: 'grok-4.1-fast',
      aiCapabilities: { libraryAssistantChat: true },
      aiModalityProviders: {
        chat: {
          provider: {
            kind: 'xai',
            baseUrl: 'https://api.x.ai/v1',
            model: 'grok-4.1-fast',
            useSharedApiKey: true,
          },
        },
      },
    });

    assert.equal(merged.remoteLlmAgentModel, 'grok-4.1-fast');
    assert.equal(merged.aiModalityProviders?.chat?.provider.model, 'grok-4.1-fast');

    const chatAi = aiSettingsForProviderCall(merged, 'chat');
    assert.equal(chatAi.remoteLlmAgentModel, 'grok-4.1-fast');
    assert.equal(resolveAgentModel(chatAi), 'grok-4-1-fast-non-reasoning');
  });

  it('restores legacy chat provider from remoteLlmAgentModel when aiModalityProviders is absent', () => {
    const merged = normalizeAiSettings({
      captionProvider: 'remote',
      remoteLlmPreset: 'grok',
      remoteLlmBaseUrl: 'https://api.x.ai/v1',
      remoteLlmCaptionModel: 'grok-2-vision-1212',
      remoteLlmAgentModel: 'grok-2-vision-1212',
      remoteLlmApiKey: 'test-key',
    });

    assert.equal(merged.agentProvider, 'remote');
    assert.equal(merged.aiCapabilities?.libraryAssistantChat, true);
    assert.equal(merged.aiModalityProviders?.chat?.provider.kind, 'xai');
    assert.equal(merged.aiModalityProviders?.chat?.provider.model, 'grok-4.3');
    assert.equal(merged.remoteLlmAgentModel, 'grok-4.3');
  });

  it('fills missing chat model when provider entry exists without model', () => {
    const merged = normalizeAiSettings({
      agentProvider: 'remote',
      remoteLlmPreset: 'ollama',
      remoteLlmBaseUrl: 'http://127.0.0.1:11434/v1',
      remoteLlmAgentModel: 'qwen3.6',
      aiCapabilities: { libraryAssistantChat: true },
      aiModalityProviders: {
        chat: {
          provider: {
            kind: 'ollama',
            baseUrl: 'http://127.0.0.1:11434/v1',
            useSharedApiKey: true,
          },
        },
      },
    });

    assert.equal(merged.aiModalityProviders?.chat?.provider.model, 'qwen3.6');
  });
});
