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

/** Electron `app.getPath('userData')` for the desktop app (package name: media-manager). */
export function desktopAppUserDataDir(): string {
  switch (process.platform) {
    case 'win32':
      return path.join(
        process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'),
        'media-manager',
      );
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Application Support', 'media-manager');
    default:
      return path.join(os.homedir(), '.config', 'media-manager');
  }
}

function legacyCliUserDataDir(): string {
  return path.join(os.homedir(), '.media-manager');
}

export function getDefaultUserDataDir(): string {
  const env = process.env.MEDIA_MANAGER_DATA_DIR;
  if (env) return path.resolve(env);

  const desktop = desktopAppUserDataDir();
  const legacy = legacyCliUserDataDir();
  const desktopDb = path.join(desktop, 'library.db');
  const legacyDb = path.join(legacy, 'library.db');
  const desktopHas = fs.existsSync(desktopDb);
  const legacyHas = fs.existsSync(legacyDb);

  if (desktopHas && legacyHas) {
    try {
      const desktopStat = fs.statSync(desktopDb);
      const legacyStat = fs.statSync(legacyDb);
      return desktopStat.size >= legacyStat.size ? desktop : legacy;
    } catch {
      return desktop;
    }
  }
  if (desktopHas) return desktop;
  if (legacyHas) return legacy;
  return desktop;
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
