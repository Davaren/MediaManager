/**
 * CI guard: fail when source files import another feature module's internals
 * (paths under src/modules/<name>/ excluding index.ts).
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const MODULES = [
  'library',
  'people',
  'phone',
  'editor',
  'tools',
  'assistant',
  'settings',
] as const;

const IMPORT_RE = /from\s+['"]([^'"]+)['"]/g;

function listFiles(dir: string, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'node_modules' || ent.name === 'dist') continue;
      listFiles(p, out);
    } else if (/\.(ts|tsx)$/.test(ent.name)) {
      out.push(p);
    }
  }
  return out;
}

function resolveImport(fromFile: string, spec: string): string | null {
  if (spec.startsWith('@modules/')) {
    const rest = spec.slice('@modules/'.length);
    const [mod, ...parts] = rest.split('/');
    if (!MODULES.includes(mod as (typeof MODULES)[number])) return null;
    const base = path.join(ROOT, 'src', 'modules', mod);
    if (parts.length === 0) return path.join(base, 'index.ts');
    return path.join(base, ...parts);
  }
  if (spec.startsWith('.')) {
    const resolved = path.resolve(path.dirname(fromFile), spec);
    for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
      const candidate = resolved + ext;
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function moduleOfFile(file: string): string | null {
  const rel = path.relative(path.join(ROOT, 'src', 'modules'), file).replace(/\\/g, '/');
  if (rel.startsWith('..')) return null;
  const mod = rel.split('/')[0];
  return MODULES.includes(mod as (typeof MODULES)[number]) ? mod : null;
}

function isPublicModuleImport(target: string, mod: string): boolean {
  const normalized = target.replace(/\\/g, '/');
  return (
    normalized === `src/modules/${mod}/index.ts` ||
    normalized === `src/modules/${mod}/index.tsx` ||
    normalized.endsWith(`/modules/${mod}`)
  );
}

const violations: string[] = [];
const srcFiles = listFiles(path.join(ROOT, 'src'));

for (const file of srcFiles) {
  const sourceMod = moduleOfFile(file);
  if (!sourceMod) continue;

  const content = fs.readFileSync(file, 'utf8');
  let m: RegExpExecArray | null;
  IMPORT_RE.lastIndex = 0;
  while ((m = IMPORT_RE.exec(content)) !== null) {
    const spec = m[1];
    if (!spec.includes('modules/') && !spec.startsWith('@modules/')) continue;
    const resolved = resolveImport(file, spec);
    if (!resolved) continue;
    const relTarget = path.relative(ROOT, resolved).replace(/\\/g, '/');
    for (const other of MODULES) {
      if (other === sourceMod) continue;
      if (relTarget.includes(`src/modules/${other}/`) && !isPublicModuleImport(relTarget, other)) {
        violations.push(`${path.relative(ROOT, file)} imports ${spec} (${other} internals)`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error('Module boundary violations:\n' + violations.map((v) => `  - ${v}`).join('\n'));
  process.exit(1);
}

/** Server/electron must not import client module barrels or UI — only explicit safe leaf paths. */
const SERVER_ALLOWED_MODULE_PREFIXES = [
  '@modules/assistant/nl',
  '@modules/phone/contactLinks',
];

function isServerAllowedModuleImport(spec: string): boolean {
  return SERVER_ALLOWED_MODULE_PREFIXES.some(
    (prefix) => spec === prefix || spec.startsWith(`${prefix}/`),
  );
}

const backendDirs = ['server', 'electron']
  .map((d) => path.join(ROOT, d))
  .filter((d) => fs.existsSync(d));

for (const dir of backendDirs) {
  for (const file of listFiles(dir)) {
    const content = fs.readFileSync(file, 'utf8');
    let m: RegExpExecArray | null;
    IMPORT_RE.lastIndex = 0;
    while ((m = IMPORT_RE.exec(content)) !== null) {
      const spec = m[1];
      if (!spec.startsWith('@modules/')) continue;
      if (isServerAllowedModuleImport(spec)) continue;
      violations.push(
        `${path.relative(ROOT, file)} imports ${spec} (server/electron: use @modules/assistant/nl or other allowlisted leaf paths only)`,
      );
    }
  }
}

if (violations.length > 0) {
  console.error('Module boundary violations:\n' + violations.map((v) => `  - ${v}`).join('\n'));
  process.exit(1);
}

console.log('Module boundaries OK');
