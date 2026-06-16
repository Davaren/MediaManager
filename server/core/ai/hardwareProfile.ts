import * as os from 'os';
import type {
  AiProfileRecommendation,
  AiSettings,
  CaptionProvider,
  FaceTier,
  HardwareProfile,
  PerformanceLimits,
} from '../../../src/shared/types';
import { REMOTE_LLM_PRESETS } from '../../../src/shared/types';
import { normalizeAiSettings } from './aiSettingsMigration';

export interface ResourceSnapshot {
  totalRamGb: number;
  freeRamGb: number;
  cpuCount: number;
  loadAvg1: number;
  platform: string;
}

export function getResourceSnapshot(): ResourceSnapshot {
  const totalRamGb = os.totalmem() / 1024 ** 3;
  const freeRamGb = os.freemem() / 1024 ** 3;
  return {
    totalRamGb,
    freeRamGb,
    cpuCount: Math.max(1, os.cpus().length),
    loadAvg1: os.loadavg()[0] ?? 0,
    platform: os.platform(),
  };
}

export function getHardwareProfile(): HardwareProfile {
  const snap = getResourceSnapshot();
  return {
    totalRamGb: Math.round(snap.totalRamGb),
    freeRamGb: Math.round(snap.freeRamGb * 10) / 10,
    cpuCount: snap.cpuCount,
    platform: snap.platform,
  };
}

/** Scale factor from available free memory (0.25–1). */
export function memoryPressureScale(freeRamGb: number, totalRamGb: number): number {
  const freeRatio = freeRamGb / Math.max(totalRamGb, 0.5);
  if (freeRamGb >= 8 || freeRatio >= 0.35) return 1;
  if (freeRamGb >= 4 || freeRatio >= 0.2) return 0.75;
  if (freeRamGb >= 2 || freeRatio >= 0.1) return 0.5;
  return 0.25;
}

/** Scale factor from CPU load vs core count (0.25–1). */
export function loadPressureScale(loadAvg1: number, cpuCount: number): number {
  if (loadAvg1 <= cpuCount * 0.5) return 1;
  if (loadAvg1 <= cpuCount * 0.85) return 0.75;
  if (loadAvg1 <= cpuCount * 1.25) return 0.5;
  return 0.25;
}

function applyResourceScale(value: number, memScale: number, loadScale: number, min = 1): number {
  const scale = Math.min(memScale, loadScale);
  return Math.max(min, Math.round(value * scale));
}

async function isLocalLlmDetected(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/models`, {
      signal: AbortSignal.timeout(2000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function recommendFaceTier(profile: HardwareProfile): FaceTier {
  if (profile.totalRamGb >= 16) return 'enhanced';
  return 'essential';
}

export function recommendCaptionProvider(
  profile: HardwareProfile,
  localLlmDetected: boolean,
): CaptionProvider {
  if (profile.totalRamGb >= 16 && localLlmDetected) return 'remote';
  return 'none';
}

export function computePerformanceLimits(
  snap: ResourceSnapshot,
  ai?: Partial<AiSettings>,
): PerformanceLimits {
  const settings = ai ? normalizeAiSettings(ai) : undefined;
  const memScale = memoryPressureScale(snap.freeRamGb, snap.totalRamGb);
  const loadScale = loadPressureScale(snap.loadAvg1, snap.cpuCount);
  const pressure = Math.min(memScale, loadScale);

  const decodeBase = Math.min(
    4,
    Math.floor(snap.totalRamGb / 4),
    Math.max(1, Math.floor(snap.freeRamGb / 1.5)),
  );
  const decodeConcurrency = applyResourceScale(decodeBase, memScale, loadScale, 1);

  const ioConcurrency = applyResourceScale(Math.min(8, snap.cpuCount), memScale, loadScale, 1);
  const repairConcurrency = applyResourceScale(
    Math.min(4, Math.max(2, Math.floor(snap.cpuCount / 2))),
    memScale,
    loadScale,
    1,
  );

  let recommendedMaxAnalyze = Math.min(4, Math.max(1, Math.floor(snap.cpuCount / 2)));
  if (snap.totalRamGb < 12) recommendedMaxAnalyze = 1;
  else if (snap.totalRamGb < 16) recommendedMaxAnalyze = Math.min(recommendedMaxAnalyze, 2);
  if (settings?.faceTier === 'enhanced' && snap.totalRamGb < 16) {
    recommendedMaxAnalyze = Math.min(recommendedMaxAnalyze, 1);
  }
  if (settings?.faceTier === 'cloud') {
    recommendedMaxAnalyze = 1;
  }
  recommendedMaxAnalyze = applyResourceScale(recommendedMaxAnalyze, memScale, loadScale, 1);

  const userAnalyze = settings?.analyzeParallelism;
  const analyzePhotoConcurrency =
    userAnalyze !== undefined
      ? Math.max(1, Math.min(userAnalyze, recommendedMaxAnalyze))
      : recommendedMaxAnalyze;

  const dupeConcurrency = applyResourceScale(Math.min(6, snap.cpuCount), memScale, loadScale, 1);

  let captionBase = snap.totalRamGb >= 16 && snap.freeRamGb >= 4 ? 2 : 1;
  const captionConcurrency = applyResourceScale(captionBase, memScale, loadScale, 1);

  let workerBase = 0;
  if (snap.totalRamGb >= 8 && snap.freeRamGb >= 1.5) {
    workerBase = Math.min(2, Math.floor((snap.totalRamGb - 8) / 4));
  }
  const workerConcurrency = applyResourceScale(workerBase, memScale, loadScale, 0);

  return {
    decodeConcurrency,
    ioConcurrency,
    analyzePhotoConcurrency,
    dupeConcurrency,
    repairConcurrency,
    captionConcurrency,
    workerConcurrency,
    recommendedMaxAnalyzeParallelism: recommendedMaxAnalyze,
    resourcePressureScale: pressure,
  };
}

export function getPerformanceLimits(ai?: Partial<AiSettings>): PerformanceLimits {
  return computePerformanceLimits(getResourceSnapshot(), ai);
}

export async function getAiProfileRecommendation(
  settings?: Partial<AiSettings>,
): Promise<AiProfileRecommendation> {
  const ai = normalizeAiSettings(settings);
  const profile = getHardwareProfile();
  const ollamaPreset = REMOTE_LLM_PRESETS.find((p) => p.id === 'ollama');
  const ollamaBaseUrl = ai.remoteLlmPreset === 'ollama' ? ai.remoteLlmBaseUrl : ollamaPreset?.baseUrl ?? '';
  const ollamaDetected = ollamaBaseUrl ? await isLocalLlmDetected(ollamaBaseUrl) : false;

  return {
    profile,
    recommendedFaceTier: recommendFaceTier(profile),
    recommendedCaptionProvider: recommendCaptionProvider(profile, ollamaDetected),
    ollamaDetected,
    performanceLimits: getPerformanceLimits(ai),
  };
}
