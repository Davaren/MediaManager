import { describe, expect, it } from 'vitest';
import { voiceToolOutputFromResponse } from './voiceToolOutput';

describe('voiceToolOutputFromResponse', () => {
  it('maps assistant response to websocket tool output', () => {
    const output = voiceToolOutputFromResponse({
      reply: 'Found 12 photos.',
      toolUsed: 'searchPhotos',
      resultCount: 12,
    });
    expect(output.reply).toBe('Found 12 photos.');
    expect(output.toolUsed).toBe('searchPhotos');
    expect(output.resultCount).toBe(12);
  });

  it('includes pending action when present', () => {
    const output = voiceToolOutputFromResponse({
      reply: 'Confirm duplicate scan?',
      toolUsed: 'startDuplicateScan',
      pendingAction: {
        id: 'act-1',
        tool: 'startDuplicateScan',
        title: 'Scan duplicates',
        summary: 'All locations',
        payload: {},
      },
    });
    expect(output.pendingAction?.id).toBe('act-1');
  });
});
