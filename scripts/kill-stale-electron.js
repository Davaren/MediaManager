/**
 * Stop leftover Electron processes from prior dev sessions (avoids SQLite WAL locks).
 */
const { execSync } = require('node:child_process');

function run(command) {
  try {
    execSync(command, { stdio: 'ignore', windowsHide: true });
  } catch {
    /* no matching process — fine */
  }
}

if (process.platform === 'win32') {
  run('taskkill /F /IM electron.exe /T');
} else if (process.platform === 'darwin') {
  run('pkill -f "[E]lectron.*media-manager"');
  run('pkill -f "[e]lectron \\."');
} else {
  run('pkill -f "[e]lectron \\."');
}
