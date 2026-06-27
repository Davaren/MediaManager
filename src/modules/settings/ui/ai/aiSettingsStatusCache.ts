import type { AiCapabilityStatus, ModelInstallStatus } from '../../../../shared/types';

interface CachedStatus {
  key: string;
  installStatus: ModelInstallStatus | null;
  capabilityStatus: AiCapabilityStatus | null;
}

let cached: CachedStatus | null = null;

export function readAiSettingsStatusCache(key: string): CachedStatus | null {
  return cached?.key === key ? cached : null;
}

export function writeAiSettingsStatusCache(
  key: string,
  installStatus: ModelInstallStatus | null,
  capabilityStatus: AiCapabilityStatus | null,
): void {
  cached = { key, installStatus, capabilityStatus };
}
