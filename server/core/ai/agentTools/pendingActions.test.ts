import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  clearPendingActionsForTests,
  createPendingAction,
  consumePendingAction,
  getPendingAction,
} from './pendingActions';

describe('pendingActions', () => {
  it('creates and consumes an action', () => {
    clearPendingActionsForTests();
    const entry = createPendingAction('startAnalysis', 'Title', 'Summary', { options: {} });
    assert.ok(getPendingAction(entry.id));
    const consumed = consumePendingAction(entry.id);
    assert.equal(consumed?.tool, 'startAnalysis');
    assert.equal(getPendingAction(entry.id), null);
  });
});
