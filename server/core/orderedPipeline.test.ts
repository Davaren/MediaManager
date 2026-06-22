import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runOrderedPipeline } from '../../src/shared/orderedPipeline';

describe('runOrderedPipeline', () => {
  it('stores results in index order even when compute finishes out of order', async () => {
    const storeOrder: number[] = [];
    const delays = [30, 10, 20];

    await runOrderedPipeline(
      ['a', 'b', 'c'],
      3,
      async (_item, index) => {
        await new Promise((r) => setTimeout(r, delays[index]!));
        return index;
      },
      async (result, index) => {
        storeOrder.push(result);
        assert.equal(result, index);
      },
    );

    assert.deepEqual(storeOrder, [0, 1, 2]);
  });

  it('stores incrementally as earlier indices complete', async () => {
    const storeOrder: number[] = [];
    let storedBeforeAllCompute = false;

    await runOrderedPipeline(
      [0, 1, 2],
      2,
      async (item, index) => {
        if (index === 0) await new Promise((r) => setTimeout(r, 5));
        else await new Promise((r) => setTimeout(r, 40));
        return item as number;
      },
      async (result) => {
        storeOrder.push(result);
        if (storeOrder.length === 1 && storeOrder[0] === 0) {
          storedBeforeAllCompute = true;
        }
      },
    );

    assert.equal(storedBeforeAllCompute, true);
    assert.deepEqual(storeOrder, [0, 1, 2]);
  });
});
