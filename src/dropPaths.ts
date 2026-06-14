import { isElectron } from './platform';

export function hasFileDrop(dataTransfer: DataTransfer): boolean {
  const types = Array.from(dataTransfer.types).map((t) => t.toLowerCase());
  if (types.includes('files')) return true;
  if (dataTransfer.files.length > 0) return true;
  return Array.from(dataTransfer.items).some((item) => item.kind === 'file');
}

function pathSep(p: string): string {
  return p.includes('\\') ? '\\' : '/';
}

function parentDir(p: string): string {
  const sep = pathSep(p);
  const trimmed = p.replace(/[/\\]+$/, '');
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (idx <= 0) return trimmed;
  return trimmed.slice(0, idx);
}

function looksLikeFile(p: string): boolean {
  const base = p.split(/[/\\]/).pop() ?? '';
  return base.includes('.') && !base.startsWith('.');
}

type DroppedPath = { path: string; isDirectory?: boolean };

function longestCommonDir(paths: DroppedPath[]): string {
  if (paths.length === 0) return '';
  if (paths.length === 1) {
    const { path: p, isDirectory } = paths[0];
    if (p.toLowerCase().endsWith('.ab')) return p;
    if (isDirectory) return p;
    if (!looksLikeFile(p)) return p;
    return parentDir(p);
  }

  const pathStrings = paths.map((entry) => entry.path);
  let prefix = pathStrings[0];
  for (let i = 1; i < pathStrings.length; i++) {
    while (prefix && !pathStrings[i].toLowerCase().startsWith(prefix.toLowerCase())) {
      prefix = prefix.slice(0, -1);
    }
  }

  const lastSep = Math.max(prefix.lastIndexOf('/'), prefix.lastIndexOf('\\'));
  if (lastSep > 0) prefix = prefix.slice(0, lastSep);
  return prefix;
}

function getFilePath(file: File): string {
  if (typeof window !== 'undefined' && window.electronFs) {
    return window.electronFs.getPathForFile(file);
  }
  return (file as File & { path?: string }).path ?? '';
}

function readElectronPaths(dataTransfer: DataTransfer): DroppedPath[] {
  const results: DroppedPath[] = [];

  for (const item of Array.from(dataTransfer.items)) {
    if (item.kind !== 'file') continue;
    const file = item.getAsFile();
    if (!file) continue;
    const p = getFilePath(file).trim();
    if (!p) continue;
    const entry = item.webkitGetAsEntry?.();
    results.push({ path: p, isDirectory: entry?.isDirectory });
  }

  if (results.length === 0) {
    for (const file of Array.from(dataTransfer.files)) {
      const p = getFilePath(file).trim();
      if (p) results.push({ path: p });
    }
  }

  return results;
}

export function extractDroppedPaths(dataTransfer: DataTransfer): string[] {
  if (!isElectron()) return [];

  const raw = readElectronPaths(dataTransfer);
  if (raw.length === 0) return [];

  const root = longestCommonDir(raw);
  if (!root) return [];

  const rootSegments = root.split(/[/\\]/).filter(Boolean).length;
  if (raw.length > 1 && rootSegments < 2) {
    return [];
  }

  return [root];
}
