import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import {
  isAppLoadInteractive,
  resetAppLoadInteractiveForTests,
  setStartupJobsHeadlessMode,
  signalAppLoadInteractive,
  waitForAppLoadInteractiveOrTimeout,
} from './appLoadInteractive';

describe('appLoadInteractive', () => {
  beforeEach(() => {
    resetAppLoadInteractiveForTests();
  });

  it('resolves wait immediately in headless mode', async () => {
    setStartupJobsHeadlessMode(true);
    const started = Date.now();
    await waitForAppLoadInteractiveOrTimeout();
    assert.ok(Date.now() - started < 50);
    assert.equal(isAppLoadInteractive(), true);
  });

  it('waits until renderer signals interactive', async () => {
    let done = false;
    void waitForAppLoadInteractiveOrTimeout().then(() => {
      done = true;
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(done, false);
    signalAppLoadInteractive('renderer');
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(done, true);
  });
});
