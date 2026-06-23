import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  discoverAaeSidecars,
  expandPhotoIdsForBundle,
  planSidecarMoves,
  resolveBundleMembers,
} from './appleMediaBundle';
import type { PhotoRecord } from '../../src/shared/types';
import type { PhotoIndex } from './store';

function makeRecord(partial: Partial<PhotoRecord> & Pick<PhotoRecord, 'id' | 'path'>): PhotoRecord {
  return {
    locationId: 'loc',
    name: path.basename(partial.path),
    ext: path.extname(partial.path).toLowerCase(),
    kind: partial.kind ?? 'photo',
    size: 100,
    mtimeMs: 1,
    ...partial,
  };
}

function mockIndex(records: PhotoRecord[]): PhotoIndex {
  const map = new Map(records.map((r) => [r.id, r]));
  return {
    get: (id) => map.get(id),
  } as PhotoIndex;
}

function pathBasenames(paths: string[]): string[] {
  return paths.map((p) => path.basename(p).toLowerCase());
}

describe('discoverAaeSidecars', () => {
  let tmpDir: string;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-aae-'));
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('finds matching basename .AAE', () => {
    const media = path.join(tmpDir, 'IMG_0001.HEIC');
    const aae = path.join(tmpDir, 'IMG_0001.AAE');
    fs.writeFileSync(media, 'x');
    fs.writeFileSync(aae, '<xml/>');
    assert.deepEqual(pathBasenames(discoverAaeSidecars(media)), pathBasenames([aae]));
  });

  it('finds original-name AAE for IMG_E edited still', () => {
    const sub = path.join(tmpDir, 'edited');
    fs.mkdirSync(sub, { recursive: true });
    const media = path.join(sub, 'IMG_E0001.heic');
    const aae = path.join(sub, 'IMG_0001.AAE');
    fs.writeFileSync(media, 'x');
    fs.writeFileSync(aae, '<xml/>');
    assert.deepEqual(pathBasenames(discoverAaeSidecars(media)), pathBasenames([aae]));
  });
});

describe('planSidecarMoves', () => {
  let tmpDir: string;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-aae-move-'));
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('renames sidecar when media is renamed', () => {
    const from = path.join(tmpDir, 'IMG_0001.HEIC');
    const to = path.join(tmpDir, 'nested', 'IMG_0001 (2).HEIC');
    const aaeFrom = path.join(tmpDir, 'IMG_0001.AAE');
    fs.writeFileSync(from, 'x');
    fs.writeFileSync(aaeFrom, '<xml/>');
    const moves = planSidecarMoves(from, to);
    assert.equal(moves.length, 1);
    assert.equal(path.basename(moves[0]!.from).toLowerCase(), path.basename(aaeFrom).toLowerCase());
    assert.equal(path.basename(moves[0]!.to).toLowerCase(), 'img_0001 (2).aae');
  });
});

describe('expandPhotoIdsForBundle', () => {
  it('includes companion when primary is selected', () => {
    const still = makeRecord({
      id: 'still',
      path: 'D:/a.heic',
      isLivePhoto: true,
      livePhotoCompanionId: 'mov',
    });
    const mov = makeRecord({
      id: 'mov',
      path: 'D:/a.mov',
      kind: 'video',
      livePhotoRole: 'companion',
      livePhotoCompanionId: 'still',
    });
    const index = mockIndex([still, mov]);
    const expanded = expandPhotoIdsForBundle(['still'], index);
    assert.deepEqual(new Set(expanded), new Set(['still', 'mov']));
  });

  it('resolves companion selection to primary + companion', () => {
    const still = makeRecord({
      id: 'still',
      path: 'D:/a.heic',
      isLivePhoto: true,
      livePhotoCompanionId: 'mov',
    });
    const mov = makeRecord({
      id: 'mov',
      path: 'D:/a.mov',
      kind: 'video',
      livePhotoRole: 'companion',
      livePhotoCompanionId: 'still',
    });
    const index = mockIndex([still, mov]);
    const members = resolveBundleMembers(mov, index);
    assert.equal(members.primary.id, 'still');
    assert.equal(members.companion?.id, 'mov');
  });
});
