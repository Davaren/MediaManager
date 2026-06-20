import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { matchMbdbPathLike } from './mbdb';

describe('matchMbdbPathLike', () => {
  it('finds NoteStore by wildcard pattern', () => {
    const hit = matchMbdbPathLike(
      [
        {
          domain: 'HomeDomain',
          relativePath: 'Library/Notes/notes/NoteStore.sqlite',
          fileID: 'a',
          size: 1,
          mtimeMs: 1,
        },
        {
          domain: 'HomeDomain',
          relativePath: 'Library/Notes/notes/other.db',
          fileID: 'b',
          size: 1,
          mtimeMs: 1,
        },
      ],
      '%NoteStore.sqlite',
      'HomeDomain',
    );
    assert.ok(hit);
    assert.equal(hit?.relativePath, 'Library/Notes/notes/NoteStore.sqlite');
  });

  it('finds Envelope Index mail db', () => {
    const hit = matchMbdbPathLike(
      [
        {
          domain: 'HomeDomain',
          relativePath: 'Library/Mail/V7/MailData/Envelope Index',
          fileID: 'm',
          size: 1,
          mtimeMs: 1,
        },
      ],
      '%Envelope Index',
      'HomeDomain',
    );
    assert.ok(hit);
    assert.match(hit!.relativePath, /Envelope Index/);
  });
});
