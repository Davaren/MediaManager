import { describe, expect, it } from 'vitest';
import {
  isBackupEncryptionError,
  isBackupLockedGuardError,
  isBackupPasswordRequiredError,
  shouldPromptBackupUnlockOnScanError,
} from './backupUnlock';

describe('isBackupPasswordRequiredError', () => {
  it('matches explicit encryption/password failures', () => {
    expect(isBackupPasswordRequiredError('Backup is encrypted. Unlock with password first.')).toBe(
      true,
    );
    expect(isBackupPasswordRequiredError('Encrypted backup is locked.')).toBe(true);
    expect(isBackupPasswordRequiredError('Incorrect backup password.')).toBe(true);
    expect(
      isBackupPasswordRequiredError('This Android backup is encrypted. Enter the backup password.'),
    ).toBe(true);
    expect(isBackupPasswordRequiredError('Incorrect Android backup password.')).toBe(true);
    expect(isBackupPasswordRequiredError('No encryption metadata for file')).toBe(true);
  });

  it('does not match generic locked guard or unrelated errors', () => {
    expect(isBackupPasswordRequiredError('Backup is locked. Unlock it first.')).toBe(false);
    expect(isBackupPasswordRequiredError('iOS backup session not initialized')).toBe(false);
    expect(isBackupPasswordRequiredError('Path does not exist or is not accessible.')).toBe(false);
  });
});

describe('isBackupEncryptionError', () => {
  it('matches password-required errors only', () => {
    expect(isBackupEncryptionError('Encrypted backup is locked.')).toBe(true);
    expect(isBackupEncryptionError('Backup is locked. Unlock it first.')).toBe(false);
  });
});

describe('shouldPromptBackupUnlockOnScanError', () => {
  it('prompts for encrypted backups with guard errors', () => {
    expect(
      shouldPromptBackupUnlockOnScanError(true, 'Backup is locked. Unlock it first.'),
    ).toBe(true);
  });

  it('does not prompt for unencrypted backups with guard errors', () => {
    expect(
      shouldPromptBackupUnlockOnScanError(false, 'Backup is locked. Unlock it first.'),
    ).toBe(false);
  });
});

describe('isBackupLockedGuardError', () => {
  it('detects the locked guard message', () => {
    expect(isBackupLockedGuardError('Backup is locked. Unlock it first.')).toBe(true);
    expect(isBackupLockedGuardError('Encrypted backup is locked.')).toBe(false);
  });
});
