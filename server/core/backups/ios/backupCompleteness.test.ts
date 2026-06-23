import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatIosBackupIncompleteHint } from './backupCompleteness';

describe('formatIosBackupIncompleteHint', () => {
  it('returns empty when backup is nearly complete', () => {
    assert.equal(
      formatIosBackupIncompleteHint({
        manifestFileCount: 1000,
        onDiskBlobCount: 980,
        completenessRatio: 0.98,
      }),
      '',
    );
  });

  it('describes partial sync with counts', () => {
    const hint = formatIosBackupIncompleteHint({
      manifestFileCount: 165_032,
      onDiskBlobCount: 1_103,
      completenessRatio: 1103 / 165032,
    });
    assert.match(hint, /partially synced/i);
    assert.match(hint, /1,103/);
    assert.match(hint, /165,032/);
  });
});
