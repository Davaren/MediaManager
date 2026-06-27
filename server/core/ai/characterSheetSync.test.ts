import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { configurePaths } from '../paths';
import { initWritableSqliteBackend } from '../sqlite/writableDb';
import { resetLibraryDbForTests } from '../library/libraryDb';
import {
  ensureCharacterSheetManifestsTable,
  pushCharacterSheetManifestToDb,
  pullCharacterSheetManifestFromDb,
} from './characterSheetSync';
import { readManifest, writeManifest } from './characterSheetStorage';

describe('characterSheetSync', () => {
  let tmpDir: string;

  beforeEach(async () => {
    await initWritableSqliteBackend();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-char-sync-'));
    configurePaths({ userDataDir: tmpDir });
    ensureCharacterSheetManifestsTable();
  });

  afterEach(() => {
    resetLibraryDbForTests();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  it('pull applies remote manifest when revision is newer', () => {
    const local = readManifest('person-sync');
    writeManifest({ ...local, revision: 1 });
    pushCharacterSheetManifestToDb({
      personId: 'person-sync',
      revision: 5,
      sheets: [{ eraKey: 'recent', label: 'Remote', buildMode: 'library_only', sampling: {}, updatedAt: 1, slotFillCount: 0 }],
    });
    pullCharacterSheetManifestFromDb('person-sync');
    const after = readManifest('person-sync');
    assert.equal(after.revision, 5);
    assert.equal(after.sheets[0]!.label, 'Remote');
  });
});
