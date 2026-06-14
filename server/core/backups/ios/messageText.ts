const SKIP_SEGMENTS = new Set([
  'NSString',
  'NSDictionary',
  'NSNumber',
  'NSValue',
  'NSAttributedString',
  'NSMutableString',
  'NSObject',
  'NSRange',
  'streamtyped',
  'NSMutableDictionary',
  'NSKeyedArchiver',
]);

function toBuffer(raw: unknown): Buffer | null {
  if (raw == null) return null;
  if (Buffer.isBuffer(raw)) return raw;
  if (raw instanceof Uint8Array) return Buffer.from(raw);
  if (typeof raw === 'string') return Buffer.from(raw, 'binary');
  return null;
}

/** Extract plain text from iOS sms.db message.attributedBody blobs. */
export function decodeIosAttributedBody(raw: unknown): string | undefined {
  const buf = toBuffer(raw);
  if (!buf || buf.length === 0) return undefined;

  const asUtf8 = buf.toString('utf8');
  if (!asUtf8.includes('\x00') && asUtf8.trim().length > 0 && !asUtf8.includes('streamtyped')) {
    return asUtf8.trim();
  }

  const segments: string[] = [];
  let current = '';
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if ((c >= 0x20 && c <= 0x7e) || c === 0x0a || c === 0x0d || c === 0x09) {
      current += String.fromCharCode(c);
    } else {
      if (current.length >= 2) segments.push(current);
      current = '';
    }
  }
  if (current.length >= 2) segments.push(current);

  const candidates = segments
    .map((s) => s.trim())
    .filter((s) => s.length >= 1 && !SKIP_SEGMENTS.has(s) && !/^NS[A-Z][A-Za-z]+$/.test(s));

  if (candidates.length === 0) return undefined;
  return candidates.sort((a, b) => b.length - a.length)[0];
}

export function resolveIosMessageText(row: {
  text?: string | null;
  attributedBody?: unknown;
}): string | undefined {
  const plain = row.text?.trim();
  if (plain) return plain;
  return decodeIosAttributedBody(row.attributedBody);
}

export function likePattern(search: string): string {
  return `%${search.replace(/[%_]/g, (c) => `\\${c}`)}%`;
}
