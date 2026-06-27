import * as fs from 'fs';
import { runFfmpeg } from './ffmpeg';
import {
  listVideoCacheFiles,
  unlinkIfExists,
  videoCachePath as artifactVideoCachePath,
} from './artifacts/paths';
import { decodeSemaphore } from './semaphore';

const MAX_CACHE_BYTES = 4 * 1024 * 1024 * 1024;

export function videoCachePath(id: string, locationId?: string): string {
  return artifactVideoCachePath(id, locationId);
}

interface CacheMeta {
  sourcePath: string;
  sourceMtimeMs: number;
  sourceSize: number;
}

function readCacheMeta(outPath: string): CacheMeta | undefined {
  try {
    return JSON.parse(fs.readFileSync(`${outPath}.meta.json`, 'utf8')) as CacheMeta;
  } catch {
    return undefined;
  }
}

function writeCacheMeta(outPath: string, meta: CacheMeta): void {
  fs.writeFileSync(`${outPath}.meta.json`, JSON.stringify(meta));
}

function cacheValid(outPath: string, sourcePath: string): boolean {
  if (!fs.existsSync(outPath)) return false;
  const meta = readCacheMeta(outPath);
  if (!meta || meta.sourcePath !== sourcePath) return false;
  try {
    const stat = fs.statSync(sourcePath);
    return meta.sourceMtimeMs === stat.mtimeMs && meta.sourceSize === stat.size;
  } catch {
    return false;
  }
}

function parseStreamCodecs(stderr: string): { videoCodec: string | null; audioCodec: string | null } {
  const videoMatch = stderr.match(/Video:\s*(\w+)/);
  const audioMatch = stderr.match(/Audio:\s*(\w+)/);
  return {
    videoCodec: videoMatch?.[1]?.toLowerCase() ?? null,
    audioCodec: audioMatch?.[1]?.toLowerCase() ?? null,
  };
}

function isH264Codec(codec: string | null): boolean {
  return codec === 'h264' || codec === 'avc1' || codec === 'avc3';
}

function isCopyFriendlyAudio(codec: string | null): boolean {
  return !codec || codec === 'aac' || codec === 'mp3' || codec === 'mp4a';
}

async function probeVideo(sourcePath: string): Promise<{ videoCodec: string | null; audioCodec: string | null }> {
  const stderr = await runFfmpeg(['-hide_banner', '-i', sourcePath]);
  return parseStreamCodecs(stderr);
}

async function remuxToMp4(sourcePath: string, outPath: string): Promise<boolean> {
  const tmp = `${outPath}.tmp-${process.pid}`;
  try {
    await runFfmpeg(['-y', '-i', sourcePath, '-c', 'copy', '-movflags', '+faststart', tmp]);
    if (!fs.existsSync(tmp) || fs.statSync(tmp).size === 0) return false;
    fs.renameSync(tmp, outPath);
    return true;
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    return false;
  }
}

async function transcodeToMp4(sourcePath: string, outPath: string): Promise<void> {
  const tmp = `${outPath}.tmp-${process.pid}`;
  await runFfmpeg([
    '-y',
    '-i',
    sourcePath,
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '23',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    tmp,
  ]);
  if (!fs.existsSync(tmp) || fs.statSync(tmp).size === 0) {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    throw new Error(`ffmpeg could not transcode ${sourcePath}`);
  }
  fs.renameSync(tmp, outPath);
}

export async function convertVideoForPlayback(sourcePath: string, outPath: string): Promise<void> {
  return decodeSemaphore.acquire(async () => {
    const { videoCodec, audioCodec } = await probeVideo(sourcePath);
    const canRemux = isH264Codec(videoCodec) && isCopyFriendlyAudio(audioCodec);
    if (canRemux && (await remuxToMp4(sourcePath, outPath))) return;
    await transcodeToMp4(sourcePath, outPath);
  });
}

export function evictVideoCacheIfNeeded(): void {
  let entries: { path: string; size: number; mtimeMs: number }[];
  try {
    entries = listVideoCacheFiles().map((full) => {
      const stat = fs.statSync(full);
      return { path: full, size: stat.size, mtimeMs: stat.mtimeMs };
    });
  } catch {
    return;
  }
  let total = entries.reduce((n, e) => n + e.size, 0);
  if (total <= MAX_CACHE_BYTES) return;
  entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
  for (const entry of entries) {
    if (total <= MAX_CACHE_BYTES * 0.8) break;
    try {
      fs.unlinkSync(entry.path);
      try {
        fs.unlinkSync(`${entry.path}.meta.json`);
      } catch {}
      total -= entry.size;
    } catch {}
  }
}

const displayInFlight = new Map<string, Promise<string>>();

export async function getVideoDisplayPath(
  id: string,
  sourcePath: string,
  overrideSource?: string,
  locationId?: string,
): Promise<string> {
  const effective = overrideSource ?? sourcePath;
  const out = videoCachePath(id, locationId);
  const cacheKey = overrideSource ? `${id}:override` : id;

  if (cacheValid(out, effective)) return out;

  if (fs.existsSync(out)) {
    try {
      fs.unlinkSync(out);
    } catch {}
    try {
      fs.unlinkSync(`${out}.meta.json`);
    } catch {}
  }

  const existing = displayInFlight.get(cacheKey);
  if (existing) return existing;

  const job = (async () => {
    try {
      await convertVideoForPlayback(effective, out);
      const stat = fs.statSync(effective);
      writeCacheMeta(out, {
        sourcePath: effective,
        sourceMtimeMs: stat.mtimeMs,
        sourceSize: stat.size,
      });
      evictVideoCacheIfNeeded();
      return out;
    } finally {
      displayInFlight.delete(cacheKey);
    }
  })();

  displayInFlight.set(cacheKey, job);
  return job;
}

export function deleteVideoCache(id: string, locationId?: string): void {
  const out = videoCachePath(id, locationId);
  unlinkIfExists(out);
  unlinkIfExists(`${out}.meta.json`);
}

export function rekeyVideoCache(oldId: string, newId: string, locationId?: string): void {
  const from = videoCachePath(oldId, locationId);
  const to = videoCachePath(newId, locationId);
  try {
    if (fs.existsSync(from)) fs.renameSync(from, to);
  } catch {}
  try {
    const fromMeta = `${from}.meta.json`;
    const toMeta = `${to}.meta.json`;
    if (fs.existsSync(fromMeta)) fs.renameSync(fromMeta, toMeta);
  } catch {}
}
