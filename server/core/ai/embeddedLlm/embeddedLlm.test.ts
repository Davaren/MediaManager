import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toPipelineChatMessages } from '../../../../src/shared/embeddedLlm/messages';
import { parsePipelineGenerationOutput } from '../../../../src/shared/embeddedLlm/parseTemplateToolCalls';

describe('toPipelineChatMessages', () => {
  it('maps system, user, assistant tool_calls, and tool results', () => {
    const messages = toPipelineChatMessages([
      { role: 'system', content: 'You are helpful.' },
      { role: 'user', content: 'find beach photos' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'searchPhotos', arguments: '{"search":"beach"}' },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'call_1', content: '{"count":3}' },
    ]);
    assert.equal(messages.length, 4);
    assert.equal(messages[2]?.tool_calls?.[0]?.function.name, 'searchPhotos');
    assert.equal(messages[3]?.role, 'tool');
  });
});

describe('parsePipelineGenerationOutput', () => {
  it('parses tool_calls from generated assistant message', () => {
    const parsed = parsePipelineGenerationOutput([
      {
        generated_text: [
          { role: 'user', content: 'hi' },
          {
            role: 'assistant',
            content: '',
            tool_calls: [
              {
                id: 'call_0',
                type: 'function',
                function: { name: 'searchPhotos', arguments: '{"search":"dog"}' },
              },
            ],
          },
        ],
      },
    ]);
    assert.equal(parsed.toolCalls.length, 1);
    assert.equal(parsed.toolCalls[0]?.function.name, 'searchPhotos');
  });

  it('falls back to legacy JSON tool envelope in text', () => {
    const parsed = parsePipelineGenerationOutput('{"tool":"searchPhotos","args":{"search":"cat"}}');
    assert.equal(parsed.toolCalls.length, 1);
    assert.equal(parsed.toolCalls[0]?.function.name, 'searchPhotos');
    assert.equal(parsed.content, null);
  });
});
