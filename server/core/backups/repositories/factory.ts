import type { ManagedLocation } from '../../../../src/shared/types';
import type { PhotoIndex } from '../../store';
import type { PhoneBackupRepository } from './interfaces/phoneBackupRepository';
import { createRepositoryForHandler, resolveHandlerId } from './registry';
import {
  clearPhoneBackupRepository,
  getPhoneBackupRepository,
  setPhoneBackupRepository,
} from './store';

export function createPhoneBackupRepository(
  location: ManagedLocation,
  index: PhotoIndex,
): PhoneBackupRepository {
  const handlerId = resolveHandlerId(location);
  if (!handlerId) {
    throw new Error(`Cannot create phone backup repository: no handlerId for location ${location.id}`);
  }

  const existing = getPhoneBackupRepository(location.id);
  if (existing && existing.handlerId === handlerId) {
    return existing;
  }

  if (existing) {
    existing.invalidateCache?.();
  }

  const repo = createRepositoryForHandler(handlerId, location, index);
  setPhoneBackupRepository(location.id, repo);
  return repo;
}

export function getOrCreatePhoneBackupRepository(
  location: ManagedLocation,
  index: PhotoIndex,
): PhoneBackupRepository {
  const existing = getPhoneBackupRepository(location.id);
  if (existing) return existing;
  return createPhoneBackupRepository(location, index);
}

export function refreshPhoneBackupRepository(
  location: ManagedLocation,
  index: PhotoIndex,
): PhoneBackupRepository {
  clearPhoneBackupRepository(location.id);
  return createPhoneBackupRepository(location, index);
}

export { clearPhoneBackupRepository, getPhoneBackupRepository, resetPhoneBackupRepositoriesForTests } from './store';
