import { describe, expect, it } from 'vitest';
import { runPool } from '../../server/core/workPool';
import {
  computePerformanceLimits,
  loadPressureScale,
  memoryPressureScale,
  type ResourceSnapshot,
} from '../../server/core/ai/hardwareProfile';

describe('runPool', () => {
  it('preserves result order with concurrency > 1', async () => {
    const items = [1, 2, 3, 4, 5];
    const results = await runPool(items, 3, async (n) => {
      await new Promise((r) => setTimeout(r, (6 - n) * 5));
      return n * 10;
    });
    expect(results).toEqual([10, 20, 30, 40, 50]);
  });
});

describe('resource scaling', () => {
  const baseSnap: ResourceSnapshot = {
    totalRamGb: 32,
    freeRamGb: 16,
    cpuCount: 8,
    loadAvg1: 2,
    platform: 'win32',
  };

  it('reduces limits under memory pressure', () => {
    const relaxed = computePerformanceLimits(baseSnap, { faceTier: 'enhanced' });
    const pressured = computePerformanceLimits(
      { ...baseSnap, freeRamGb: 1.5 },
      { faceTier: 'enhanced' },
    );
    expect(pressured.decodeConcurrency).toBeLessThanOrEqual(relaxed.decodeConcurrency);
    expect(pressured.resourcePressureScale).toBeLessThan(relaxed.resourcePressureScale);
  });

  it('caps user analyze parallelism to resource max', () => {
    const limits = computePerformanceLimits(
      { ...baseSnap, totalRamGb: 12, freeRamGb: 6, cpuCount: 8 },
      { faceTier: 'enhanced', analyzeParallelism: 4 },
    );
    expect(limits.recommendedMaxAnalyzeParallelism).toBeLessThanOrEqual(2);
    expect(limits.analyzePhotoConcurrency).toBeLessThanOrEqual(limits.recommendedMaxAnalyzeParallelism);
  });

  it('disables worker threads on low RAM systems', () => {
    const limits = computePerformanceLimits(
      { ...baseSnap, totalRamGb: 6, freeRamGb: 2, cpuCount: 4 },
      undefined,
    );
    expect(limits.workerConcurrency).toBe(0);
  });

  it('limits cloud analyze to 1 regardless of user setting', () => {
    const limits = computePerformanceLimits(baseSnap, {
      faceTier: 'cloud',
      analyzeParallelism: 4,
    });
    expect(limits.analyzePhotoConcurrency).toBe(1);
  });

  it('memoryPressureScale decreases as free RAM drops', () => {
    expect(memoryPressureScale(10, 32)).toBe(1);
    expect(memoryPressureScale(1, 32)).toBeLessThan(1);
  });

  it('loadPressureScale decreases as load exceeds cores', () => {
    expect(loadPressureScale(2, 8)).toBe(1);
    expect(loadPressureScale(10, 8)).toBeLessThan(1);
  });
});
