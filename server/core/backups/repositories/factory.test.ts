import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ManagedLocation } from '../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import {
  createPhoneBackupRepository,
  getPhoneBackupRepository,
  clearPhoneBackupRepository,
  resetPhoneBackupRepositoriesForTests,
} from './factory';
import { createRepositoryForHandler } from './registry';
import { setBackupSession, clearBackupSession } from '../session';
import type { TakeoutSession } from '../handlers/takeout/googleTakeoutHandler';

function mockLocation(overrides: Partial<ManagedLocation> = {}): ManagedLocation {
  return {
    id: 'loc-test',
    path: '/tmp/takeout',
    kind: 'takeout-backup',
    label: 'Test Takeout',
    backupMeta: { handlerId: 'google-takeout' },
    ...overrides,
  };
}

const emptyIndex = {
  forEachByLocation: () => {},
} as unknown as PhotoIndex;

describe('phone backup repository factory', () => {
  it('creates repository by handlerId from session', () => {
    resetPhoneBackupRepositoriesForTests();
    const location = mockLocation();
    const session: TakeoutSession = {
      type: 'takeout',
      handlerId: 'google-takeout',
      takeoutRoot: '/tmp/takeout',
    };
    setBackupSession(location.id, session);

    const repo = createPhoneBackupRepository(location, emptyIndex);
    assert.equal(repo.handlerId, 'google-takeout');
    assert.equal(getPhoneBackupRepository(location.id), repo);

    clearBackupSession(location.id);
    assert.equal(getPhoneBackupRepository(location.id), undefined);
  });

  it('registry maps all handler ids to repositories', () => {
    const location = mockLocation({ id: 'loc-ios', kind: 'ios-backup', backupMeta: { handlerId: 'ios-manifest-db' } });
    const repo = createRepositoryForHandler('ios-manifest-db', location, emptyIndex);
    assert.equal(repo.handlerId, 'ios-manifest-db');
    assert.equal(repo.platform, 'ios');

    const androidLoc = mockLocation({
      id: 'loc-android',
      kind: 'android-backup',
      backupMeta: { handlerId: 'android-ab' },
    });
    const androidRepo = createRepositoryForHandler('android-ab', androidLoc, emptyIndex);
    assert.equal(androidRepo.handlerId, 'android-ab');
    assert.equal(androidRepo.platform, 'android');
  });

  it('clearPhoneBackupRepository removes cached instance', () => {
    resetPhoneBackupRepositoriesForTests();
    const location = mockLocation();
    setBackupSession(location.id, {
      type: 'takeout',
      handlerId: 'google-takeout',
      takeoutRoot: '/tmp/takeout',
    });
    createPhoneBackupRepository(location, emptyIndex);
    clearPhoneBackupRepository(location.id);
    assert.equal(getPhoneBackupRepository(location.id), undefined);
  });
});
