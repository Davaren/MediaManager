import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { readIosBackupMeta } from '../server/core/backups/detect';
import {
  findIosBackupCandidates,
  type IosBackupRoot,
} from '../server/core/backups/ios/resolveRoot';

const DEFAULT_ROOT = 'D:\\Documents\\iTunes Historical Backups';
const DUPLICATE_DIR = 'duplicate';

interface BackupEntry {
  path: string;
  relPath: string;
  format: IosBackupRoot['manifestFormat'];
  manifestPath: string;
  manifestHash: string;
  manifestBytes: number;
  deviceName?: string;
  ownerName?: string;
  lastBackupDate?: string;
  encrypted?: boolean;
}

interface DuplicateGroup {
  manifestHash: string;
  copies: BackupEntry[];
  suggestedKeep: BackupEntry;
  toMove: BackupEntry[];
}

interface MoveResult {
  moved: number;
  skipped: number;
  errors: string[];
}

function parseArgs(argv: string[]): { root: string; json: boolean; move: boolean } {
  const positional: string[] = [];
  let json = false;
  let move = false;
  for (const arg of argv) {
    if (arg === '--json') json = true;
    else if (arg === '--move') move = true;
    else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: npx tsx scripts/find-duplicate-backups.ts [rootPath] [--move] [--json]

Recursively find exact duplicate iPhone/iTunes backups (identical manifest hash).
Redundant copies can be moved into a duplicate/ subfolder (never deleted).

Options:
  --move    Move redundant copies into duplicate/ (default is dry-run)
  --json    Output JSON instead of a human-readable report
  --help    Show this help

Default root: ${DEFAULT_ROOT}`);
      process.exit(0);
    } else {
      positional.push(arg);
    }
  }
  return { root: path.resolve(positional[0] ?? DEFAULT_ROOT), json, move };
}

function duplicateRoot(scanRoot: string): string {
  return path.join(scanRoot, DUPLICATE_DIR);
}

function isUnderDuplicateFolder(scanRoot: string, backupPath: string): boolean {
  const rel = path.relative(duplicateRoot(scanRoot), backupPath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function manifestPathFor(root: IosBackupRoot): string {
  const fileName =
    root.manifestFormat === 'db'
      ? 'Manifest.db'
      : root.manifestFormat === 'mbdb'
        ? 'Manifest.mbdb'
        : 'Manifest.plist';
  return path.join(root.path, fileName);
}

function hashFile(filePath: string): string {
  const data = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(data).digest('hex');
}

function toEntry(root: IosBackupRoot, scanRoot: string): BackupEntry {
  const manifestPath = manifestPathFor(root);
  const meta = readIosBackupMeta(root.path);
  const stat = fs.statSync(manifestPath);
  return {
    path: root.path,
    relPath: path.relative(scanRoot, root.path),
    format: root.manifestFormat,
    manifestPath,
    manifestHash: hashFile(manifestPath),
    manifestBytes: stat.size,
    deviceName: meta.deviceName,
    ownerName: meta.ownerName,
    lastBackupDate: meta.lastBackupDate,
    encrypted: meta.encrypted,
  };
}

function pickSuggestedKeep(copies: BackupEntry[]): BackupEntry {
  return [...copies].sort((a, b) => {
    const dateA = a.lastBackupDate ? Date.parse(a.lastBackupDate) : 0;
    const dateB = b.lastBackupDate ? Date.parse(b.lastBackupDate) : 0;
    if (dateB !== dateA) return dateB - dateA;
    return a.relPath.localeCompare(b.relPath);
  })[0]!;
}

function findDuplicateGroups(entries: BackupEntry[]): DuplicateGroup[] {
  const byHash = new Map<string, BackupEntry[]>();
  for (const entry of entries) {
    const group = byHash.get(entry.manifestHash);
    if (group) group.push(entry);
    else byHash.set(entry.manifestHash, [entry]);
  }

  return [...byHash.entries()]
    .filter(([, copies]) => copies.length >= 2)
    .map(([manifestHash, copies]) => {
      const sorted = copies.sort((a, b) => a.relPath.localeCompare(b.relPath));
      const suggestedKeep = pickSuggestedKeep(sorted);
      return {
        manifestHash,
        copies: sorted,
        suggestedKeep,
        toMove: sorted.filter((c) => c.path !== suggestedKeep.path),
      };
    })
    .sort((a, b) => b.copies.length - a.copies.length);
}

function resolveMoveDestination(scanRoot: string, entry: BackupEntry): string {
  const baseDest = path.join(duplicateRoot(scanRoot), entry.relPath);
  if (!fs.existsSync(baseDest)) return baseDest;

  const parent = path.dirname(baseDest);
  const baseName = path.basename(baseDest);
  for (let n = 1; n < 1000; n++) {
    const candidate = path.join(parent, `${baseName}-dup-${n}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Could not resolve unique destination for ${entry.relPath}`);
}

async function moveDirectory(from: string, to: string): Promise<void> {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    await fs.promises.rename(from, to);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'EXDEV') throw err;
    fs.cpSync(from, to, { recursive: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
}

async function moveDuplicates(
  scanRoot: string,
  groups: DuplicateGroup[],
): Promise<MoveResult> {
  const result: MoveResult = { moved: 0, skipped: 0, errors: [] };
  fs.mkdirSync(duplicateRoot(scanRoot), { recursive: true });

  for (const group of groups) {
    for (const entry of group.toMove) {
      if (isUnderDuplicateFolder(scanRoot, entry.path)) {
        result.skipped++;
        continue;
      }
      if (!fs.existsSync(entry.path)) {
        result.errors.push(`Source missing: ${entry.relPath}`);
        continue;
      }

      try {
        const dest = resolveMoveDestination(scanRoot, entry);
        await moveDirectory(entry.path, dest);
        result.moved++;
        process.stderr.write(`Moved ${entry.relPath} -> ${path.relative(scanRoot, dest)}\n`);
      } catch (err) {
        result.errors.push(`${entry.relPath}: ${(err as Error).message}`);
      }
    }
  }

  return result;
}

function formatDate(iso: string | undefined): string {
  if (!iso) return '(unknown date)';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function printHumanReport(
  root: string,
  entries: BackupEntry[],
  groups: DuplicateGroup[],
  move: boolean,
  moveResult?: MoveResult,
): void {
  const formatCounts = entries.reduce(
    (acc, e) => {
      acc[e.format] = (acc[e.format] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );
  const formatSummary = Object.entries(formatCounts)
    .map(([fmt, count]) => `${count} ${fmt}`)
    .join(', ');

  console.log(`Scanning ${root} ...`);
  console.log(`Found ${entries.length} iOS backups${formatSummary ? ` (${formatSummary})` : ''}\n`);

  if (groups.length === 0) {
    console.log('No exact duplicate backups found.');
    return;
  }

  let redundantCopies = 0;
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i]!;
    redundantCopies += group.toMove.length;
    console.log(
      `DUPLICATE GROUP ${i + 1} — ${group.copies.length} exact copies (hash ${group.manifestHash.slice(0, 16)}...)`,
    );
    for (const copy of group.copies) {
      const keep = copy.path === group.suggestedKeep.path;
      const label = copy.ownerName || copy.deviceName || '(unknown device)';
      const tag = keep ? '[keep] ' : '[move] ';
      console.log(`  ${tag}${copy.relPath}`);
      console.log(
        `    ${label} | ${formatDate(copy.lastBackupDate)} | ${copy.format} | manifest ${Math.round(copy.manifestBytes / 1024)} KB`,
      );
    }
    console.log('');
  }

  if (move && moveResult) {
    console.log(
      `Move summary: ${moveResult.moved} moved, ${moveResult.skipped} skipped, ${moveResult.errors.length} error(s).`,
    );
    for (const err of moveResult.errors) console.log(`  ERROR: ${err}`);
  } else {
    console.log(
      `Summary: ${groups.length} duplicate group(s), ${redundantCopies} cop${redundantCopies === 1 ? 'y' : 'ies'} to move to ${DUPLICATE_DIR}/  (dry-run — pass --move to relocate)`,
    );
  }
}

function discoverEntries(scanRoot: string): BackupEntry[] {
  return findIosBackupCandidates(scanRoot)
    .filter((c) => !isUnderDuplicateFolder(scanRoot, c.path))
    .map((c) => toEntry(c, scanRoot));
}

async function main(): Promise<void> {
  const { root, json, move } = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(root)) {
    console.error(`Path not found: ${root}`);
    process.exit(2);
  }

  process.stderr.write(`Discovering backups under ${root} ...\n`);
  let entries = discoverEntries(root);
  let groups = findDuplicateGroups(entries);
  const redundantCopies = groups.reduce((sum, g) => sum + g.toMove.length, 0);

  let moveResult: MoveResult | undefined;
  if (move && groups.length > 0) {
    moveResult = await moveDuplicates(root, groups);
    entries = discoverEntries(root);
    groups = findDuplicateGroups(entries);
  }

  if (json) {
    console.log(
      JSON.stringify(
        {
          root,
          dryRun: !move,
          totalBackups: entries.length,
          duplicateGroups: groups.length,
          redundantCopies,
          moveResult,
          groups: groups.map((g) => ({
            manifestHash: g.manifestHash,
            copyCount: g.copies.length,
            suggestedKeep: g.suggestedKeep.relPath,
            toMove: g.toMove.map((c) => c.relPath),
            copies: g.copies.map((c) => ({
              relPath: c.relPath,
              format: c.format,
              deviceName: c.deviceName,
              ownerName: c.ownerName,
              lastBackupDate: c.lastBackupDate,
              encrypted: c.encrypted,
              manifestBytes: c.manifestBytes,
              keep: c.path === g.suggestedKeep.path,
            })),
          })),
        },
        null,
        2,
      ),
    );
  } else {
    printHumanReport(root, entries, groups, move, moveResult);
  }

  process.exit(groups.length > 0 ? 1 : 0);
}

void main();
