import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeXaiAgentModel } from './aiSettingsMigration';
import {
  buildXaiTextResponsesBody,
  modelMatchesCatalogEntry,
  parseXaiResponsesText,
  resolveModelNameFromCatalog,
  resolveXaiResponsesUrl,
} from './remoteLlmClient';

describe('Ollama model catalog matching', () => {
  const catalog = ['qwen3.6:27b', 'llama3.2:latest', 'qwen3-vl:8b'];

  it('matches configured base name to tagged Ollama model', () => {
    assert.equal(modelMatchesCatalogEntry('qwen3.6:27b', 'qwen3.6'), true);
    assert.equal(modelMatchesCatalogEntry('llama3.2:latest', 'llama3.2'), true);
  });

  it('resolves configured slug to installed tag for API calls', () => {
    assert.equal(resolveModelNameFromCatalog(catalog, 'qwen3.6'), 'qwen3.6:27b');
    assert.equal(resolveModelNameFromCatalog(catalog, 'qwen3.6:27b'), 'qwen3.6:27b');
    assert.equal(resolveModelNameFromCatalog(catalog, 'llama3.2'), 'llama3.2:latest');
  });
});

describe('normalizeXaiAgentModel', () => {
  it('maps dot-notation grok 4.1 slugs to xAI API ids without upgrading to 4.3', () => {
    assert.equal(normalizeXaiAgentModel('grok-4.1'), 'grok-4-1-fast-non-reasoning');
    assert.equal(normalizeXaiAgentModel('grok-4.1-fast'), 'grok-4-1-fast-non-reasoning');
    assert.equal(normalizeXaiAgentModel('grok-4.1-fast-reasoning'), 'grok-4-1-fast-reasoning');
    assert.equal(normalizeXaiAgentModel('grok-4-1-fast-non-reasoning'), 'grok-4-1-fast-non-reasoning');
    assert.equal(normalizeXaiAgentModel('grok-3-mini-fast'), 'grok-4.3');
  });

  it('strips Ollama tags before mapping', () => {
    assert.equal(normalizeXaiAgentModel('grok-4.1-fast:latest'), 'grok-4-1-fast-non-reasoning');
  });
});

describe('resolveXaiResponsesUrl', () => {
  it('keeps the /v1 prefix for xAI responses', () => {
    assert.equal(
      resolveXaiResponsesUrl('https://api.x.ai/v1'),
      'https://api.x.ai/v1/responses',
    );
  });

  it('trims trailing slashes before appending /responses', () => {
    assert.equal(
      resolveXaiResponsesUrl('https://api.x.ai/v1/'),
      'https://api.x.ai/v1/responses',
    );
  });

  it('adds /v1 when the base URL omits it', () => {
    assert.equal(
      resolveXaiResponsesUrl('https://api.x.ai'),
      'https://api.x.ai/v1/responses',
    );
  });
});

describe('xAI responses payload', () => {
  it('maps system and user messages into input', () => {
    const body = buildXaiTextResponsesBody('grok-4.3', [
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'Hello' },
    ]);
    assert.equal(body.model, 'grok-4.3');
    assert.deepEqual(body.input, [
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'Hello' },
    ]);
    assert.deepEqual(body.reasoning, { effort: 'none' });
  });

  it('normalizes dot-notation grok 4.1 slugs in the request body', () => {
    const body = buildXaiTextResponsesBody('grok-4.1-fast', [
      { role: 'user', content: 'Hello' },
    ]);
    assert.equal(body.model, 'grok-4-1-fast-non-reasoning');
  });

  it('parses assistant output text', () => {
    const text = parseXaiResponsesText({
      output: [
        {
          type: 'message',
          content: [{ type: 'output_text', text: '{"tool":"reply","args":{"message":"Hi"}}' }],
        },
      ],
    });
    assert.equal(text, '{"tool":"reply","args":{"message":"Hi"}}');
  });

  it('uses the last assistant message when reasoning blocks precede it', () => {
    const text = parseXaiResponsesText({
      output: [
        { type: 'reasoning', content: [{ type: 'reasoning_text', text: 'thinking...' }] },
        {
          type: 'message',
          content: [{ type: 'output_text', text: 'final answer' }],
        },
      ],
    });
    assert.equal(text, 'final answer');
  });
});
