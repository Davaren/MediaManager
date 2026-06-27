import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { configurePaths } from '../paths';
import {
  readManifest,
  upsertManifestEntry,
  writeManifest,
  createEmptySheet,
  deleteEraVariant,
} from './characterSheetStorage';

describe('characterSheetManifest', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-char-sheet-'));
    configurePaths({ userDataDir: tmpDir });
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  it('creates empty manifest', () => {
    const manifest = readManifest('person-1');
    assert.equal(manifest.personId, 'person-1');
    assert.deepEqual(manifest.sheets, []);
  });

  it('upserts sheet entry and set active', () => {
    let manifest = readManifest('person-1');
    const sheet = createEmptySheet('person-1', 'recent', {}, 'library_only');
    manifest = upsertManifestEntry(manifest, sheet, 'Most recent');
    manifest = writeManifest({ ...manifest, activeEraKey: 'recent' });
    assert.equal(manifest.activeEraKey, 'recent');
    assert.equal(manifest.sheets.length, 1);
    assert.equal(manifest.sheets[0]!.label, 'Most recent');
  });

  it('delete last variant clears folder', () => {
    const sheet = createEmptySheet('person-1', 'recent');
    upsertManifestEntry(readManifest('person-1'), sheet);
    deleteEraVariant('person-1', 'recent');
    assert.equal(fs.existsSync(path.join(tmpDir, 'person-character-sheets', 'person-1', 'recent')), false);
  });
});
