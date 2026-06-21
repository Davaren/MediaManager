import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ManagedLocation } from '../../../src/shared/types';
import {
  computeBackupLocationLabels,
  fallbackBackupLocationLabel,
  formatBackupDateLabel,
  formatBackupLocationLabel,
  shouldUpdateBackupLabel,
} from './backupLocationLabel';

describe('backupLocationLabel', () => {
  it('formatBackupLocationLabel builds owner-date label without phone type', () => {
    const label = formatBackupLocationLabel({
      ownerName: 'Sarah Chen',
      lastBackupDate: '2024-06-15T12:00:00.000Z',
      productVersion: '17.5.1',
      kind: 'ios-backup',
    });
    assert.equal(label, 'Sarah Chen - Jun 15, 2024');
  });

  it('formatBackupLocationLabel uses owner name only when backup date is missing', () => {
    assert.equal(
      formatBackupLocationLabel({
        ownerName: 'Sarah Chen',
        kind: 'ios-backup',
      }),
      'Sarah Chen',
    );
  });

  it('formatBackupLocationLabel returns undefined without ownerName', () => {
    assert.equal(
      formatBackupLocationLabel({
        lastBackupDate: '2024-06-15T12:00:00.000Z',
        productVersion: '17.5.1',
        kind: 'ios-backup',
      }),
      undefined,
    );
  });

  it('fallbackBackupLocationLabel keeps iOS device name format', () => {
    assert.equal(
      fallbackBackupLocationLabel({
        kind: 'ios-backup',
        deviceName: "Jane's iPhone",
        path: '/backups/uuid',
      }),
      "iPhone — Jane's iPhone",
    );
  });

  it('fallbackBackupLocationLabel keeps Android filename format', () => {
    assert.equal(
      fallbackBackupLocationLabel({
        kind: 'android-backup',
        path: '/exports/phone.ab',
      }),
      'Android backup (phone.ab)',
    );
  });

  it('formatBackupDateLabel rejects invalid ISO', () => {
    assert.equal(formatBackupDateLabel('not-a-date'), undefined);
  });

  it('computeBackupLocationLabels prefers owner label over fallback', () => {
    const result = computeBackupLocationLabels({
      ownerName: 'Mike Johnson',
      lastBackupDate: '2023-12-03T12:00:00.000Z',
      kind: 'android-backup',
      path: '/backups/phone.ab',
    });
    assert.equal(result.label, 'Mike Johnson - Dec 3, 2023');
    assert.equal(result.autoLabel, result.label);
  });

  it('shouldUpdateBackupLabel respects labelCustomized', () => {
    const loc: ManagedLocation = {
      id: '1',
      path: '/b',
      addedAt: 0,
      kind: 'ios-backup',
      label: 'Custom name',
      backupMeta: { labelCustomized: true, autoLabel: 'Old auto' },
    };
    assert.equal(shouldUpdateBackupLabel(loc), false);
  });

  it('shouldUpdateBackupLabel updates when label matches autoLabel', () => {
    const loc: ManagedLocation = {
      id: '1',
      path: '/b',
      addedAt: 0,
      kind: 'ios-backup',
      label: 'Auto label',
      backupMeta: { autoLabel: 'Auto label' },
    };
    assert.equal(shouldUpdateBackupLabel(loc), true);
  });
});
