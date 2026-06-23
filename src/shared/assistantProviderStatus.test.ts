import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { agentProviderStatusFromCapabilities } from './assistantProviderStatus';
import type { AiCapabilityStatus } from './types';

describe('agentProviderStatusFromCapabilities', () => {
  it('marks local search ready without chat LLM probe', () => {
    const status: AiCapabilityStatus = {
      libraryAssistantSearch: { enabled: true, provider: 'none', available: true },
      libraryAssistantChat: {
        enabled: true,
        provider: 'remote',
        available: false,
        model: 'qwen3.6:27b',
        error: 'Function calling probe skipped',
      },
    };
    const agent = agentProviderStatusFromCapabilities(status);
    assert.equal(agent.localSearchAvailable, true);
    assert.equal(agent.llmAvailable, false);
    assert.equal(agent.available, true);
  });

  it('reports embedded chat when available', () => {
    const status: AiCapabilityStatus = {
      libraryAssistantSearch: { enabled: true, provider: 'none', available: true },
      libraryAssistantChat: {
        enabled: true,
        provider: 'embedded',
        available: true,
        model: 'gemma',
      },
    };
    const agent = agentProviderStatusFromCapabilities(status);
    assert.equal(agent.provider, 'embedded');
    assert.equal(agent.llmAvailable, true);
  });
});
