import type { PhoneBackupRepository } from './interfaces/phoneBackupRepository';

const repositories = new Map<string, PhoneBackupRepository>();

export function setPhoneBackupRepository(locationId: string, repo: PhoneBackupRepository): void {
  repositories.set(locationId, repo);
}

export function getPhoneBackupRepository(locationId: string): PhoneBackupRepository | undefined {
  return repositories.get(locationId);
}

export function clearPhoneBackupRepository(locationId: string): void {
  const repo = repositories.get(locationId);
  if (repo?.invalidateCache) {
    repo.invalidateCache();
  }
  repositories.delete(locationId);
}

export function resetPhoneBackupRepositoriesForTests(): void {
  repositories.clear();
}
