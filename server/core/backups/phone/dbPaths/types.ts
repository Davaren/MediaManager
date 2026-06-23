import type { PhoneDbKey } from '../../../../../src/shared/types';

export interface DbPathCandidate {
  relativePath: string;
  /** When true, use LIKE/wildcard manifest lookup (db format only for some handlers). */
  wildcard?: boolean;
  /** Prefer when backup productVersion matches (major.minor prefix). */
  minProductVersion?: string;
  /** Skip when backup productVersion exceeds this (major.minor prefix). */
  maxProductVersion?: string;
}

export interface DbPathPattern {
  regex: RegExp;
  category: PhoneDbKey;
  /** Prefer when Android .ab version >= this value. */
  minAbVersion?: number;
}
