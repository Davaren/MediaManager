import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

let userDataDir: string | null = null;
let tempDir: string | null = null;

export function configurePaths(options: { userDataDir: string; tempDir?: string }): void {
  userDataDir = options.userDataDir;
  tempDir = options.tempDir ?? os.tmpdir();
  fs.mkdirSync(userDataDir, { recursive: true });
}

export function getDefaultUserDataDir(): string {
  const env = process.env.MEDIA_MANAGER_DATA_DIR;
  if (env) return path.resolve(env);
  return path.join(os.homedir(), '.media-manager');
}

export function getUserDataDir(): string {
  if (!userDataDir) {
    configurePaths({ userDataDir: getDefaultUserDataDir() });
  }
  return userDataDir!;
}

export function getTempDir(): string {
  if (!tempDir) {
    tempDir = os.tmpdir();
  }
  return tempDir;
}

export function userDataFile(name: string): string {
  return path.join(getUserDataDir(), name);
}

export function modelsDir(): string {
  const dir = path.join(getUserDataDir(), 'models');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
