/** Errors that mean encrypted backup data needs a password to read. */
export function isBackupPasswordRequiredError(message: string): boolean {
  const m = message.toLowerCase();
  if (m.includes('incorrect backup password') || m.includes('incorrect android backup password')) {
    return true;
  }
  if (m.includes('backup is encrypted')) return true;
  if (m.includes('encrypted backup is locked')) return true;
  if (m.includes('encrypted backup missing backupkeybag')) return true;
  if (m.includes('this android backup is encrypted')) return true;
  if (m.includes('no encryption metadata for file')) return true;
  return false;
}

/** Guard when a location is already marked locked — not a fresh encryption discovery. */
export function isBackupLockedGuardError(message: string): boolean {
  return /^backup is locked\./i.test(message.trim());
}

/** True when a scan/unlock error indicates the backup needs a password. */
export function isBackupEncryptionError(message: string): boolean {
  return isBackupPasswordRequiredError(message);
}

/** Whether to show the unlock-password dialog after a scan error. */
export function shouldPromptBackupUnlockOnScanError(
  encrypted: boolean | undefined,
  error: string,
): boolean {
  if (isBackupPasswordRequiredError(error)) return true;
  if (encrypted && isBackupLockedGuardError(error)) return true;
  return false;
}
