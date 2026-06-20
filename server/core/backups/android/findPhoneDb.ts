import * as fs from 'fs';
import * as path from 'path';
import { openReadonlyDatabase } from '../../sqlite/readonlyDb';
import { detectAndroidSmsSchema } from '../handlers/phone/android/index';
import {
  ANDROID_PHONE_DB_PATTERNS,
  androidPhoneDbCategoryFromPath,
} from '../phone/dbPaths/android';
import { sortAndroidDbPatterns } from '../phone/dbPaths/sortCandidates';

export function androidPhoneDbDir(extractDir: string): string {
  return path.join(extractDir, 'phone-db');
}

const SMS_SCHEMA_RANK: Record<string, number> = {
  bugle: 3,
  mms: 2,
  telephony: 1,
};

function detectSmsSchemaRank(dbPath: string): number {
  const schema = detectAndroidSmsSchema(dbPath);
  if (!schema) return 0;
  return SMS_SCHEMA_RANK[schema] ?? 0;
}

function isTelephonySmsDb(dbPath: string): boolean {
  let db;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return false;
  }
  try {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as { name: string }[];
    const names = new Set(tables.map((t) => t.name));
    return names.has('sms') || (names.has('threads') && names.has('pdu'));
  } finally {
    db.close();
  }
}

function rankSmsCandidate(dbPath: string): number {
  const schemaRank = detectSmsSchemaRank(dbPath);
  if (schemaRank > 0) return schemaRank;
  if (/bugle_db/i.test(dbPath)) return SMS_SCHEMA_RANK.bugle;
  if (/mmssms\.db/i.test(dbPath)) return SMS_SCHEMA_RANK.mms;
  if (/telephony\.db/i.test(dbPath) && isTelephonySmsDb(dbPath)) return SMS_SCHEMA_RANK.telephony;
  if (/messages\.db/i.test(dbPath) && detectSmsSchemaRank(dbPath) > 0) return 1;
  return 0;
}

function collectPhoneDbCandidates(extractDir: string, category: string): string[] {
  const fromPhoneDb = collectFromDir(androidPhoneDbDir(extractDir), category);
  if (fromPhoneDb.length > 0) return fromPhoneDb;
  return collectFromDir(extractDir, category);
}

function collectFromDir(rootDir: string, category: string): string[] {
  if (!fs.existsSync(rootDir)) return [];
  const found: string[] = [];
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const rel = path.relative(rootDir, full).replace(/\\/g, '/');
        if (androidPhoneDbCategoryFromPath(rel) === category) found.push(full);
      }
    }
  };
  walk(rootDir);
  return found;
}

export function findAndroidPhoneDb(
  extractDir: string,
  category: string,
  abVersion?: number,
): string | null {
  if (category === 'voicemail') {
    return findAndroidPhoneDb(extractDir, 'call-history', abVersion);
  }
  const candidates = collectPhoneDbCandidates(extractDir, category);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  if (category === 'sms') {
    const ranked = candidates
      .map((p) => ({ path: p, rank: rankSmsCandidate(p) }))
      .sort((a, b) => b.rank - a.rank);
    if (ranked[0].rank > 0) return ranked[0].path;
  }

  const patterns = sortAndroidDbPatterns(
    ANDROID_PHONE_DB_PATTERNS.filter((p) => p.category === category),
    abVersion,
  );
  for (const pattern of patterns) {
    const hit = candidates.find((p) => pattern.regex.test(p.replace(/\\/g, '/')));
    if (hit) return hit;
  }

  return candidates[0];
}
