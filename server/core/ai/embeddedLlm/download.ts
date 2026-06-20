import * as fs from 'fs';
import * as path from 'path';
import { modelsDir } from '../../paths';
import { createThrottledDownloadProgress } from '../../progressReporting';
import {
  EMBEDDED_GEMMA_PROFILES,
  resolveEmbeddedGemmaProfile,
  resolveEmbeddedGemmaProfileByRef,
  DESKTOP_QUALITY_PROFILE,
  type EmbeddedGemmaProfile,
} from '../../../../src/shared/embeddedLlm/profiles';

export type DownloadProgressCallback = (label: string, done: number, total: number) => void;

let downloadProgress: { label: string; done: number; total: number } | undefined;

export function getEmbeddedChatDownloadProgress():
  | { label: string; done: number; total: number }
  | undefined {
  return downloadProgress;
}

/** Dedicated cache root for embedded Gemma (must match env.cacheDir in gemma.ts). */
export function embeddedGemmaCacheRoot(): string {
  return path.join(modelsDir(), 'embedded-gemma');
}

function modelCacheCandidates(modelId: string): string[] {
  const [org, name] = modelId.split('/');
  const root = embeddedGemmaCacheRoot();
  return [
    path.join(root, org, name),
    // Earlier builds used modelsDir() directly as cacheDir.
    path.join(modelsDir(), org, name),
  ];
}

function dirHasEmbeddedModelArtifacts(dir: string): boolean {
  if (!fs.existsSync(dir)) return false;
  try {
    const entries = fs.readdirSync(dir, { recursive: true }) as string[];
    const hasOnnx = entries.some((e) => String(e).endsWith('.onnx'));
    const hasTokenizer = entries.some(
      (e) => String(e) === 'tokenizer.json' || String(e).endsWith('tokenizer.json'),
    );
    return hasOnnx && hasTokenizer;
  } catch {
    return false;
  }
}

function resolveEmbeddedModelCacheDir(modelId: string): string | null {
  for (const dir of modelCacheCandidates(modelId)) {
    if (dirHasEmbeddedModelArtifacts(dir)) return dir;
  }
  return null;
}

export function embeddedModelCachePath(modelId: string): string {
  const [org, name] = modelId.split('/');
  return path.join(embeddedGemmaCacheRoot(), org, name);
}

/** transformers.js caches tokenizer + ONNX weights under embeddedGemmaCacheRoot when pipeline loads. */
export function isEmbeddedModelCached(modelId: string): boolean {
  return resolveEmbeddedModelCacheDir(modelId) !== null;
}

export function embeddedModelBytes(modelId: string): number {
  const dir = resolveEmbeddedModelCacheDir(modelId);
  if (!dir) return 0;
  let total = 0;
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) total += fs.statSync(full).size;
    }
  };
  try {
    walk(dir);
  } catch {
    return 0;
  }
  return total;
}

export function isEmbeddedChatReady(isMobile = false, modelRef?: string): boolean {
  const primary = resolveEmbeddedGemmaProfileByRef(modelRef, isMobile);
  if (isEmbeddedModelCached(primary.modelId)) return true;
  const fallbackIds = [
    EMBEDDED_GEMMA_PROFILES.desktop.modelId,
    EMBEDDED_GEMMA_PROFILES.mobile.modelId,
    DESKTOP_QUALITY_PROFILE.modelId,
  ];
  return fallbackIds.some((id) => isEmbeddedModelCached(id));
}

export async function downloadEmbeddedChatModel(
  isMobile = false,
  onProgress?: DownloadProgressCallback,
): Promise<void> {
  const profile = resolveEmbeddedGemmaProfile(isMobile);
  if (isEmbeddedModelCached(profile.modelId)) {
    onProgress?.('Gemma model ready', profile.estimatedBytes, profile.estimatedBytes);
    return;
  }

  downloadProgress = { label: 'Loading Gemma model…', done: 0, total: profile.estimatedBytes };
  const report = onProgress ? createThrottledDownloadProgress(onProgress) : undefined;
  report?.(downloadProgress.label, 0, profile.estimatedBytes);

  try {
    const { isEmbeddedLlmWorkerAvailable, loadEmbeddedGemmaInWorker } = await import(
      './embeddedLlmWorkerRunner'
    );
    if (isEmbeddedLlmWorkerAvailable()) {
      await loadEmbeddedGemmaInWorker(profile, (label, done, total) => {
        downloadProgress = { label, done, total };
        report?.(label, done, total);
      });
    } else {
      const { ensureEmbeddedGenerator } = await import('./gemma');
      await ensureEmbeddedGenerator(profile, {
        onProgress: (label, done, total) => {
          downloadProgress = { label, done, total };
          report?.(label, done, total);
        },
      });
    }
    const bytes = embeddedModelBytes(profile.modelId) || profile.estimatedBytes;
    downloadProgress = { label: 'Gemma model ready', done: bytes, total: bytes };
    report?.(downloadProgress.label, bytes, bytes);
  } finally {
    setTimeout(() => {
      downloadProgress = undefined;
    }, 5000);
  }
}

export function resolveDesktopEmbeddedProfile(modelRef?: string): EmbeddedGemmaProfile {
  return resolveEmbeddedGemmaProfileByRef(modelRef, false);
}

export { resolveEmbeddedGemmaProfile };
