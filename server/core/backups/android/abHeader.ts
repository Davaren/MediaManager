import * as fs from 'fs';

export interface AbHeader {
  version: number;
  compressed: boolean;
  encryption: 'none' | 'AES-256';
}

export function parseAbHeader(buf: Buffer): AbHeader {
  if (buf.length < 24) throw new Error('Invalid Android backup file (too small)');
  const magic = buf.subarray(0, 14).toString('utf8');
  if (magic !== 'ANDROID BACKUP') throw new Error('Not an Android backup file');
  const version = buf[14];
  const compressed = buf[15] === 1;
  const encLine = buf.subarray(16, 24).toString('utf8').replace(/\0/g, '').trim();
  const encryption = encLine === 'AES-256' ? 'AES-256' : 'none';
  return { version, compressed, encryption };
}

export function readAbHeader(filePath: string): AbHeader {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(24);
  fs.readSync(fd, buf, 0, 24, 0);
  fs.closeSync(fd);
  return parseAbHeader(buf);
}
