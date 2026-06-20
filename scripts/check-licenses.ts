/**
 * Fail if backup-stack production dependencies use non-permissive licenses.
 * Allowlist matches .cursor/rules/commercial-licensing.mdc
 */
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

/** Packages used by server/core/backups/** — see THIRD_PARTY_NOTICES.md */
const BACKUP_STACK_PACKAGES = [
  'better-sqlite3',
  'bplist-parser',
  'plist',
  'sql.js',
  'tar',
];

const ALLOWED = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  'BlueOak-1.0.0',
  '0BSD',
  'Unlicense',
  'CC0-1.0',
  'CC-BY-3.0',
  'CC-BY-4.0',
  'Python-2.0',
  'Zlib',
  'MIT-0',
]);

const BLOCKED = [/GPL/i, /AGPL/i, /SSPL/i, /Commons Clause/i];

function normalizeLicense(license: unknown): string[] {
  if (typeof license === 'string') return [license];
  if (license && typeof license === 'object' && 'type' in license) {
    return [String((license as { type: string }).type)];
  }
  return ['UNKNOWN'];
}

function main(): void {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(scriptDir, '..');
  const nodeModules = path.join(root, 'node_modules');
  const violations: string[] = [];

  for (const name of BACKUP_STACK_PACKAGES) {
    const pkgPath = path.join(nodeModules, name, 'package.json');
    if (!fs.existsSync(pkgPath)) continue;
    const depPkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { license?: unknown };
    const licenses = normalizeLicense(depPkg.license);
    for (const lic of licenses) {
      if (BLOCKED.some((re) => re.test(lic))) {
        violations.push(`${name}: ${lic} (blocked copyleft)`);
        continue;
      }
      if (!ALLOWED.has(lic) && lic !== 'UNKNOWN') {
        violations.push(`${name}: ${lic} (not on allowlist)`);
      }
    }
  }

  if (violations.length > 0) {
    console.error('Backup stack license check failed:\n' + violations.map((v) => `  - ${v}`).join('\n'));
    process.exit(1);
  }
  console.log(`Backup stack license check passed (${BACKUP_STACK_PACKAGES.length} packages).`);
}

main();
