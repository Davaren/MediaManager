import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import {
  enqueueStartupJob,
  enqueueDeferredStartupJob,
  flushStartupJobsForTests,
  resetStartupJobQueueForTests,
} from './startupJobQueue';
import {
  resetAppLoadInteractiveForTests,
  signalAppLoadInteractive,
} from './appLoadInteractive';

describe('startupJobQueue', () => {
  beforeEach(() => {
    resetStartupJobQueueForTests();
    resetAppLoadInteractiveForTests();
  });

  it('runs jobs sequentially in enqueue order', async () => {
    const order: string[] = [];

    enqueueStartupJob('job-a', async () => {
      order.push('a-start');
      await new Promise((r) => setTimeout(r, 5));
      order.push('a-end');
    });
    enqueueStartupJob('job-b', async () => {
      order.push('b');
    });

    await flushStartupJobsForTests();
    assert.deepEqual(order, ['a-start', 'a-end', 'b']);
  });

  it('continues the chain when a job fails', async () => {
    const order: string[] = [];

    enqueueStartupJob('job-fail', async () => {
      order.push('fail');
      throw new Error('boom');
    });
    enqueueStartupJob('job-after', async () => {
      order.push('after');
    });

    await flushStartupJobsForTests();
    assert.deepEqual(order, ['fail', 'after']);
  });

  it('runs deferred jobs after app-load interactive signal', async () => {
    const order: string[] = [];

    enqueueStartupJob('job-first', async () => {
      order.push('first');
    });
    enqueueDeferredStartupJob('job-deferred', async () => {
      order.push('deferred');
    });

    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(order, ['first']);

    signalAppLoadInteractive('renderer');
    await flushStartupJobsForTests();
    assert.deepEqual(order, ['first', 'deferred']);
  });
});
