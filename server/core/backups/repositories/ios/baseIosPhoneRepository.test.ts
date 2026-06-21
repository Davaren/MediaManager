import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { ManagedLocation } from '../../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import { IosManifestMbdbRepository } from './iosManifestMbdbRepository';
import { setBackupSession, clearBackupSession } from '../../session';
import type { IosKeybagSession } from '../../types';

function mockLocation(backupRoot: string): ManagedLocation {
  return {
    id: 'loc-mbdb-notes',
    path: backupRoot,
    kind: 'ios-backup',
    label: 'Legacy iPhone',
    backupMeta: { handlerId: 'ios-manifest-mbdb', productVersion: '9.3.5' },
  };
}

const emptyIndex = {
  forEachByLocation: () => {},
  get: () => undefined,
} as unknown as PhotoIndex;

describe('IosManifestMbdbRepository notes capabilities', () => {
  it('does not pre-flag notes unavailable for MBDB backups', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbdb-notes-test-'));
    const mbdbPath = path.join(tmpDir, 'Manifest.mbdb');
    fs.writeFileSync(mbdbPath, Buffer.from('mbdb\x00\x00'));

    const location = mockLocation(tmpDir);
    const session: IosKeybagSession = {
      type: 'ios',
      handlerId: 'ios-manifest-mbdb',
      backupRoot: tmpDir,
      manifestFormat: 'mbdb',
      manifestMbdbPath: mbdbPath,
      encrypted: false,
    };
    setBackupSession(location.id, session);

    const repo = new IosManifestMbdbRepository(location, emptyIndex);
    const originalResolve = repo.resolveDbPath.bind(repo);
    repo.resolveDbPath = async (key) => {
      if (key === 'notes') return path.join(tmpDir, 'notestore.sqlite');
      if (key === 'sms') return path.join(tmpDir, 'sms.db');
      return originalResolve(key);
    };

    try {
      const caps = await repo.getCapabilities({ location, index: emptyIndex });
      const notesUnavailable = caps.unavailable?.find((u) => u.category === 'notes');
      assert.equal(notesUnavailable, undefined);
      assert.ok(caps.categories.includes('notes'));
    } finally {
      clearBackupSession(location.id);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
