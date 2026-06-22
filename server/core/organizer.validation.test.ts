import assert from 'node:assert/strict';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import type { ManagedLocation } from '../../src/shared/types';
import { isManagedPath, planMoveToFolder } from './organizer';
import type { PhotoIndex } from './store';

const emptyIndex = { get: () => undefined } as unknown as PhotoIndex;

const MANAGED_ROOT = path.resolve('C:/managed/photos');
const NESTED_DIR = path.join(MANAGED_ROOT, 'vacation', '2024');
const OUTSIDE_DIR = path.resolve('C:/unmanaged/other');

const locations: ManagedLocation[] = [
  { id: 'loc-main', path: MANAGED_ROOT, addedAt: 0 },
  { id: 'loc-nested', path: path.join(MANAGED_ROOT, 'archive'), addedAt: 0 },
];

describe('organizer path validation', () => {
  it('accepts paths inside a managed location root', () => {
    assert.equal(isManagedPath(MANAGED_ROOT, locations), true);
    assert.equal(isManagedPath(NESTED_DIR, locations), true);
  });

  it('accepts paths inside the most specific nested managed location', () => {
    const archivePath = path.join(MANAGED_ROOT, 'archive', 'roll-1');
    assert.equal(isManagedPath(archivePath, locations), true);
  });

  it('rejects paths outside all managed locations', () => {
    assert.equal(isManagedPath(OUTSIDE_DIR, locations), false);
    assert.equal(isManagedPath(path.join(MANAGED_ROOT, '..', 'escape'), locations), false);
  });

  it('planMoveToFolder throws when destination is not managed', () => {
    assert.throws(
      () => planMoveToFolder([], OUTSIDE_DIR, locations, emptyIndex),
      /Destination must be inside a managed location/,
    );
  });

  it('planMoveToFolder accepts a managed destination', () => {
    const plan = planMoveToFolder([], NESTED_DIR, locations, emptyIndex);
    assert.equal(plan.pattern, 'type');
    assert.equal(plan.moves.length, 0);
    assert.equal(plan.alreadyOrganized, 0);
  });
});
