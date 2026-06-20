import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runPool } from './workPool';

describe('runPool', () => {
  it('leaves holes when cancelled and does not throw', async () => {
    let started = 0;
    const results = await runPool(
      [1, 2, 3, 4],
      1,
      async (item) => {
        started++;
        if (item === 1) return `done-${item}`;
        await new Promise((resolve) => setTimeout(resolve, 50));
        return `done-${item}`;
      },
      {
        isCancelled: () => started >= 1,
      },
    );

    assert.equal(results[0], 'done-1');
    assert.equal(results[1], undefined);
    assert.equal(results[2], undefined);
    assert.equal(results[3], undefined);
  });

  it('preserves order for completed items', async () => {
    const results = await runPool([10, 20, 30], 2, async (item) => item * 2);
    assert.deepEqual(results, [20, 40, 60]);
  });
});
