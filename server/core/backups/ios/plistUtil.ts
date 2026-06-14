import * as fs from 'fs';
import bplist from 'bplist-parser';
import plist from 'plist';

function toBuffer(data: Buffer | Uint8Array): Buffer {
  return Buffer.isBuffer(data) ? data : Buffer.from(data);
}

export function parsePlistBytes(data: Buffer | Uint8Array): Record<string, unknown> {
  const buf = toBuffer(data);
  if (buf.length >= 6 && buf.subarray(0, 6).toString('ascii') === 'bplist') {
    const parsed = bplist.parseBuffer(buf) as Record<string, unknown>[];
    return parsed[0] ?? {};
  }

  const text = buf.toString('utf8').replace(/^\uFEFF/, '').trim();
  if (text.startsWith('<?xml') || text.startsWith('<plist')) {
    const parsed = plist.parse(text) as Record<string, unknown>;
    return parsed ?? {};
  }

  throw new Error("Invalid plist. Expected binary 'bplist' or XML <plist> at offset 0.");
}

export function readPlistFile(filePath: string): Record<string, unknown> {
  return parsePlistBytes(fs.readFileSync(filePath));
}

export function tryParsePlistBytes(data: Buffer | Uint8Array | null | undefined): Record<string, unknown> | null {
  if (!data || data.byteLength === 0) return null;
  try {
    return parsePlistBytes(data);
  } catch {
    return null;
  }
}
