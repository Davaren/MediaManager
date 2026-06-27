import type { CaptureTaken } from '../../src/shared/captureTaken';
import { resolveCaptureTaken } from './capture/resolve';
import type { ScanEmbeddedHints } from './scanEmbedded';
import { readScanEmbeddedHints } from './scanEmbedded';

export type { ScanEmbeddedHints };

export interface ScanDateHints {
  embedded?: ScanEmbeddedHints;
  iosDateMs?: number;
  messageDateMs?: number;
}

export async function resolveScanCaptureTaken(
  filePath: string,
  timestamps: { mtimeMs: number; birthtimeMs?: number },
  ext: string,
  options: { readEmbedded?: boolean; hints?: ScanDateHints } = {},
): Promise<{ capture: CaptureTaken; embedded: ScanEmbeddedHints }> {
  const embedded =
    options.hints?.embedded ??
    (options.readEmbedded !== false ? await readScanEmbeddedHints(filePath, ext) : {});

  const capture = resolveCaptureTaken({
    photo: timestamps,
    embedded: embedded.embeddedCapture,
    iosDateMs: options.hints?.iosDateMs,
    messageDateMs: options.hints?.messageDateMs,
  });

  return { capture, embedded };
}

/** @deprecated Use resolveScanCaptureTaken */
export async function resolveScanDateTakenMs(
  filePath: string,
  _locationRoot: string,
  timestamps: { mtimeMs: number; birthtimeMs?: number },
  ext: string,
  options: { readExif?: boolean; embedded?: ScanEmbeddedHints } = {},
): Promise<{ dateMs: number; authoritative: boolean; embedded: ScanEmbeddedHints }> {
  const { capture, embedded } = await resolveScanCaptureTaken(filePath, timestamps, ext, {
    hints: { embedded: options.embedded },
    readEmbedded: options.readExif,
  });
  return {
    dateMs: capture.ms ?? 0,
    authoritative: capture.confidence === 'high',
    embedded,
  };
}
