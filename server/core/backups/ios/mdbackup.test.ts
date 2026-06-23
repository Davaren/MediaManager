import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import plist from 'plist';
import type { PhotoRecord } from '@shared/types';
import { backupCacheDir } from '../session';
import { decryptIosFileToCache } from './decrypt';
import type { IosKeybagSession } from '../types';
import { findManifestInDir } from './resolveRoot';
import {
  findMdbackupFile,
  getMdbackupRecords,
  matchMdbackupAttachmentRecord,
  queryMdbackupMedia,
  readMdbackupData,
} from './mdbackup';

function writeXmlPlist(filePath: string, data: Record<string, unknown>): void {
  fs.writeFileSync(filePath, plist.build(data), 'utf8');
}

function withTempBackup(
  setup: (root: string) => void,
  fn: (root: string) => void,
): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-mdbackup-'));
  try {
    setup(root);
    fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

describe('legacy mdbackup backups', () => {
  it('findManifestInDir detects mdbackup format', () => {
    withTempBackup(
      (root) => {
        writeXmlPlist(path.join(root, 'Info.plist'), { 'Device Name': 'iPhone' });
        writeXmlPlist(path.join(root, 'Manifest.plist'), { Version: 1 });
        writeXmlPlist(path.join(root, 'abc123.mdbackup'), {
          Path: 'Media/DCIM/100APPLE/IMG_0001.JPG',
          Data: Buffer.from([0xff, 0xd8]),
        });
      },
      (root) => {
        const hit = findManifestInDir(root);
        assert.ok(hit);
        assert.equal(hit!.manifestFormat, 'mdbackup');
      },
    );
  });

  it('parses mdbackup records and media entries', () => {
    const fileID = 'aabbccddeeff00112233445566778899aabbccdd';
    withTempBackup(
      (root) => {
        writeXmlPlist(path.join(root, 'Info.plist'), { 'Device Name': 'iPhone' });
        writeXmlPlist(path.join(root, 'Manifest.plist'), {
          Data: Buffer.from(
            plist.build({
              Files: {
                [fileID]: {
                  Domain: 'CameraRollDomain',
                  FileLength: 6,
                },
              },
            }),
          ),
        });
        writeXmlPlist(path.join(root, `${fileID}.mdbackup`), {
          Path: 'Media/DCIM/100APPLE/IMG_0001.JPG',
          Data: Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x10]),
        });
      },
      (root) => {
        const records = getMdbackupRecords(root);
        assert.equal(records.length, 1);
        assert.equal(records[0].domain, 'CameraRollDomain');
        assert.equal(records[0].relativePath, 'Media/DCIM/100APPLE/IMG_0001.JPG');
        assert.equal(records[0].size, 6);

        const hit = findMdbackupFile(root, 'Media/DCIM/100APPLE/IMG_0001.JPG', 'CameraRollDomain');
        assert.ok(hit);
        assert.equal(hit!.fileID, fileID);

        const media = queryMdbackupMedia(root);
        assert.equal(media.length, 1);
        assert.equal(media[0].relativePath, 'Media/DCIM/100APPLE/IMG_0001.JPG');

        const data = readMdbackupData(root, fileID);
        assert.ok(data);
        assert.equal(data![0], 0xff);
      },
    );
  });

  it('decryptIosFileToCache extracts mdbackup Data to a file with the correct extension', async () => {
    const backupRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-mdbackup-cache-'));
    const locationId = `test-mdbackup-${Date.now()}`;
    const fileID = 'aabbccddeeff00112233445566778899aabbccdd';
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x10]);

    try {
      writeXmlPlist(path.join(backupRoot, 'Info.plist'), { 'Device Name': 'iPhone' });
      writeXmlPlist(path.join(backupRoot, 'Manifest.plist'), { Version: 1 });
      writeXmlPlist(path.join(backupRoot, `${fileID}.mdbackup`), {
        Path: 'Media/DCIM/100APPLE/IMG_0001.JPG',
        Data: jpg,
      });

      const session: IosKeybagSession = {
        type: 'ios',
        handlerId: 'ios-manifest-mdbackup',
        backupRoot,
        encrypted: false,
        keybag: null,
        manifestFormat: 'mdbackup',
        manifestDbPath: null,
        manifestMbdbPath: null,
        manifestMdinfoRoot: null,
        manifestMdbackupRoot: backupRoot,
      };

      const photo: PhotoRecord = {
        id: 'photo-1',
        path: path.join(backupRoot, `${fileID}.mdbackup`),
        locationId,
        name: 'IMG_0001.JPG',
        ext: '.jpg',
        kind: 'photo',
        size: jpg.length,
        mtimeMs: Date.now(),
        backupRef: {
          fileID,
          relativePath: 'Media/DCIM/100APPLE/IMG_0001.JPG',
          domain: 'HomeDomain',
          source: 'camera',
        },
      };

      const resolved = await decryptIosFileToCache(session, locationId, photo);

      assert.match(resolved.toLowerCase(), /\.jpg$/);
      assert.ok(fs.existsSync(resolved));
      const bytes = fs.readFileSync(resolved);
      assert.equal(bytes[0], 0xff);
      assert.equal(bytes[1], 0xd8);
    } finally {
      fs.rmSync(backupRoot, { recursive: true, force: true });
      fs.rmSync(backupCacheDir(locationId), { recursive: true, force: true });
    }
  });

  it('extracts mdbackup Data even when session is marked encrypted', async () => {
    const backupRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-mdbackup-enc-'));
    const locationId = `test-mdbackup-enc-${Date.now()}`;
    const fileID = 'sms00112233445566778899aabbccddeeff001122';
    const dbMagic = Buffer.from('SQLite format 3\0');

    try {
      writeXmlPlist(path.join(backupRoot, 'Info.plist'), { 'Device Name': 'iPhone' });
      writeXmlPlist(path.join(backupRoot, 'Manifest.plist'), { IsEncrypted: true, Version: 1 });
      writeXmlPlist(path.join(backupRoot, `${fileID}.mdbackup`), {
        Path: '~/Library/SMS/sms.db',
        Data: dbMagic,
      });

      const session: IosKeybagSession = {
        type: 'ios',
        handlerId: 'ios-manifest-mdbackup',
        backupRoot,
        encrypted: true,
        keybag: null,
        manifestFormat: 'mdbackup',
        manifestDbPath: null,
        manifestMbdbPath: null,
        manifestMdinfoRoot: null,
        manifestMdbackupRoot: backupRoot,
      };

      const resolved = await decryptIosFileToCache(session, locationId, {
        id: 'sms-db',
        path: path.join(backupRoot, `${fileID}.mdbackup`),
        locationId,
        name: 'sms.db',
        ext: '.db',
        kind: 'photo',
        size: dbMagic.length,
        mtimeMs: Date.now(),
        backupRef: {
          fileID,
          relativePath: 'Library/SMS/sms.db',
          domain: 'HomeDomain',
        },
      });

      assert.ok(fs.existsSync(resolved));
      assert.equal(fs.readFileSync(resolved).subarray(0, 15).toString(), 'SQLite format 3');
    } finally {
      fs.rmSync(backupRoot, { recursive: true, force: true });
      fs.rmSync(backupCacheDir(locationId), { recursive: true, force: true });
    }
  });

  it('finds sms.db via tilde-prefixed mdbackup paths', () => {
    const fileID = 'sms00112233445566778899aabbccddeeff001122';
    withTempBackup(
      (root) => {
        writeXmlPlist(path.join(root, 'Info.plist'), { 'Device Name': 'iPhone' });
        writeXmlPlist(path.join(root, 'Manifest.plist'), { Version: 1 });
        writeXmlPlist(path.join(root, `${fileID}.mdbackup`), {
          Path: '~/Library/SMS/sms.db',
          Data: Buffer.from('SQLite format 3\0'),
        });
      },
      (root) => {
        const hit = findMdbackupFile(root, 'Library/SMS/sms.db', 'HomeDomain');
        assert.ok(hit);
        assert.equal(hit!.fileID, fileID);
        assert.equal(hit!.relativePath, 'Library/SMS/sms.db');
      },
    );
  });

  it('matches SMS attachments by guid when sms.db path differs', () => {
    const guid = 'A1B2C3D4-E5F6-7890-ABCD-EF1234567890';
    withTempBackup(
      (root) => {
        writeXmlPlist(path.join(root, 'Info.plist'), { 'Device Name': 'iPhone' });
        writeXmlPlist(path.join(root, 'Manifest.plist'), { Version: 1 });
        writeXmlPlist(path.join(root, 'abc123.mdbackup'), {
          Path: `Library/SMS/Attachments/3c/06/${guid}/IMG_0001.jpeg`,
          Data: Buffer.from([0xff, 0xd8]),
        });
      },
      (root) => {
        const records = getMdbackupRecords(root);
        const hit = matchMdbackupAttachmentRecord(
          records,
          `~/Library/SMS/Attachments/wrong/${guid}/other.jpeg`,
        );
        assert.ok(hit);
        assert.match(hit!.relativePath, new RegExp(guid, 'i'));
      },
    );
  });
});
