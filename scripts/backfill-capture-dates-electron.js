/**
 * Capture date backfill under Electron so better-sqlite3 matches the desktop app ABI.
 * Usage: npm run backfill:capture-dates -- [--force]
 */
const { app } = require('electron');
const { spawnSync } = require('child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function resolveUserDataDir() {
  const env = process.env.MEDIA_MANAGER_DATA_DIR;
  if (env) return path.resolve(env);
  switch (process.platform) {
    case 'win32':
      return path.join(
        process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'),
        'media-manager',
      );
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Application Support', 'media-manager');
    default:
      return path.join(os.homedir(), '.media-manager');
  }
}

app.whenReady().then(() => {
  const userDataDir = resolveUserDataDir();
  const repoRoot = path.join(__dirname, '..');
  const tsxCli = path.join(repoRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const script = path.join(__dirname, 'backfill-capture-dates.ts');
  const args = process.argv.slice(2);
  const libraryDb = path.join(userDataDir, 'library.db');

  if (!fs.existsSync(libraryDb)) {
    console.error(`No library.db found at ${libraryDb}`);
    app.exit(1);
    return;
  }

  console.log(`[backfill-capture-dates] userData: ${userDataDir}`);

  const result = spawnSync(process.execPath, [tsxCli, script, ...args], {
    cwd: repoRoot,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      MEDIA_MANAGER_DATA_DIR: userDataDir,
    },
    stdio: 'inherit',
  });

  app.exit(result.status === null ? 1 : result.status);
});
