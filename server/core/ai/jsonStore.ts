import * as fs from 'fs';
import { userDataFile } from '../paths';
import { readJson, writeJsonAtomic } from '../../../src/shared/jsonStore';

export { readJson, writeJsonAtomic };

const DEBOUNCE_MS = 500;

const pending = new Map<
  string,
  {
    data: unknown;
    timer: ReturnType<typeof setTimeout> | null;
    inflight: Promise<void> | null;
  }
>();

async function writeJsonAtomicAsync(file: string, data: unknown): Promise<void> {
  const tmp = `${file}.tmp`;
  await fs.promises.writeFile(tmp, JSON.stringify(data));
  await fs.promises.rename(tmp, file);
}

/** Coalesce writes; flush explicitly or after debounce. */
export function scheduleJsonWrite(file: string, data: unknown): void {
  let entry = pending.get(file);
  if (!entry) {
    entry = { data, timer: null, inflight: null };
    pending.set(file, entry);
  } else {
    entry.data = data;
  }
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    entry!.timer = null;
    void flushJsonWrite(file);
  }, DEBOUNCE_MS);
}

export async function flushJsonWrite(file: string): Promise<void> {
  const entry = pending.get(file);
  if (!entry) return;
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  if (entry.inflight) {
    await entry.inflight;
    return flushJsonWrite(file);
  }
  const data = entry.data;
  entry.inflight = writeJsonAtomicAsync(file, data)
    .catch((err) => {
      writeJsonAtomic(file, data);
      throw err;
    })
    .finally(() => {
      entry.inflight = null;
      if (entry.data !== data) void flushJsonWrite(file);
      else pending.delete(file);
    });
  await entry.inflight;
}

export async function flushAllJsonWrites(): Promise<void> {
  await Promise.all([...pending.keys()].map((file) => flushJsonWrite(file)));
}

export function userDataJsonFile(name: string): string {
  return userDataFile(name);
}
