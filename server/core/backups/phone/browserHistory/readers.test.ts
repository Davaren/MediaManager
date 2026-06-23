import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import plist from 'plist';
import { readBrowserHistoryFromDb } from './readers';

function writeXmlPlist(filePath: string, data: Record<string, unknown>): void {
  fs.writeFileSync(filePath, plist.build(data), 'utf8');
}

describe('legacy Safari History.plist reader', () => {
  it('reads WebHistoryDates entries with empty-string URL keys', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-safari-hist-'));
    const plistPath = path.join(dir, 'History.plist');
    const lastVisitedDate = new Date('2006-12-03T20:23:08Z');

    try {
      writeXmlPlist(plistPath, {
        WebHistoryFileVersion: 1,
        WebHistoryDates: [
          {
            '': 'http://www.google.com/',
            title: 'Google',
            lastVisitedDate,
            visitCount: 10,
          },
          {
            '': 'http://livepage.apple.com/',
            title: 'Apple - Start',
            lastVisitedDate: new Date('2006-12-03T20:23:03Z'),
            visitCount: 7,
          },
        ],
      });

      const entries = readBrowserHistoryFromDb(
        plistPath,
        'Library/Safari/History.plist',
      );

      assert.equal(entries.length, 2);
      assert.equal(entries[0].url, 'http://www.google.com/');
      assert.equal(entries[0].title, 'Google');
      assert.equal(entries[0].visitCount, 10);
      assert.equal(entries[1].url, 'http://livepage.apple.com/');
      assert.equal(entries[1].title, 'Apple - Start');
      assert.equal(entries[1].visitCount, 7);
      assert.ok(entries[0].visitedMs > 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('filters legacy Safari history by search term', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-safari-hist-'));
    const plistPath = path.join(dir, 'History.plist');

    try {
      writeXmlPlist(plistPath, {
        WebHistoryDates: [
          { '': 'http://www.google.com/', title: 'Google', lastVisitedDate: new Date() },
          { '': 'http://example.com/', title: 'Example', lastVisitedDate: new Date() },
        ],
      });

      const entries = readBrowserHistoryFromDb(
        plistPath,
        'Library/Safari/History.plist',
        'google',
      );

      assert.equal(entries.length, 1);
      assert.match(entries[0].url, /google/i);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
