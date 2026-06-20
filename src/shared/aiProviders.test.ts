import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sanitizeRemoteChatModel } from './aiProviders';

describe('sanitizeRemoteChatModel', () => {
  it('maps auto to xAI default chat model', () => {
    assert.equal(sanitizeRemoteChatModel('xai', 'auto'), 'grok-4.3');
  });

  it('maps auto to Ollama default chat model', () => {
    assert.equal(sanitizeRemoteChatModel('ollama', 'auto'), 'qwen3.6');
  });

  it('keeps auto for embedded', () => {
    assert.equal(sanitizeRemoteChatModel('embedded', 'auto'), 'auto');
  });

  it('preserves explicit model slugs', () => {
    assert.equal(sanitizeRemoteChatModel('xai', 'grok-4.1-fast'), 'grok-4.1-fast');
  });
});
