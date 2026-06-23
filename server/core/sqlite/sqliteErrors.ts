/** Shared SQLite error classification helpers. */

/** True when an error indicates on-disk database corruption. */
export function isSqliteCorruptError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /malformed|corrupt|not a database/i.test(message);
}
