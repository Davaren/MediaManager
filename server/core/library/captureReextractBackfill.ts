import * as fs from 'fs';
import type { Settings } from '../../../src/shared/types';
import { readJson } from '../../../src/shared/jsonStore';
import { userDataFile } from '../paths';
import { getMetadataStore } from '../metadata';
import { resolveScanCaptureTaken } from '../scanDate';
import { getCatalogMeta, getLibraryDb, setCatalogMeta, flushLibraryDb } from './libraryDb';
import { runDeferredBatches } from './deferredBatch';
import { PHOTO_SELECT_SQL, photoRecordFromRow } from './photoRowCodec';
import { syncPhotoCatalogRow } from './queryIndex';
import { useSqliteCatalog } from './storePlan';
import type { CaptureSource } from '../../../src/shared/captureTaken';

const CAPTURE_REEXTRACT_KEY = 'capture_date_reextract_v1';
const CAPTURE_BACKFILL_BATCH = 40;

const CAPTURE_BACKFILL_PHOTO_SQL = PHOTO_SELECT_SQL.replace(
  'SELECT p.id',
  'SELECT p.capture_taken_ms, p.capture_source, p.id',
);

function loadLocationPathById(): Map<string, string> {
  const settings = readJson<Settings>(userDataFile('settings.json'), {
    locations: [],
  } as Settings);
  return new Map((settings.locations ?? []).map((location) => [location.id, location.path]));
}

async function fileIsReadable(filePath: string): Promise<boolean> {
  if (!filePath) return false;
  try {
    await fs.promises.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function recomputePhotoCapture(
  row: Record<string, unknown>,
  metadataStore: ReturnType<typeof getMetadataStore>,
): Promise<boolean> {
  const record = photoRecordFromRow(row as Parameters<typeof photoRecordFromRow>[0]);
  const beforeMs = row.capture_taken_ms as number | null | undefined;
  const beforeSource = String(row.capture_source ?? '') as CaptureSource;

  if (beforeSource === 'user') {
    syncPhotoCatalogRow(record, metadataStore, { userDateOverride: true });
    return false;
  }

  const messageDateMs = record.backupRef?.messageContext?.dateMs;
  let embeddedCapture = undefined;

  if (await fileIsReadable(record.path)) {
    const scanned = await resolveScanCaptureTaken(
      record.path,
      { mtimeMs: record.mtimeMs, birthtimeMs: record.birthtimeMs },
      record.ext,
    );
    embeddedCapture = scanned.embedded.embeddedCapture;
  }

  syncPhotoCatalogRow(record, metadataStore, {
    embeddedCapture,
    messageDateMs,
  });

  const after = getLibraryDb()
    .prepare('SELECT capture_taken_ms, capture_source FROM photos WHERE id = ?')
    .get(record.id) as { capture_taken_ms: number | null; capture_source: string } | undefined;

  const afterMs = after?.capture_taken_ms ?? null;
  const afterSource = String(after?.capture_source ?? '');
  return afterMs !== beforeMs || afterSource !== beforeSource;
}

/** One-time full capture re-extraction for photos already in library.db. */
export async function backfillCaptureDatesIfNeeded(): Promise<number> {
  if (!useSqliteCatalog()) return 0;
  if (getCatalogMeta(CAPTURE_REEXTRACT_KEY, 0) === 1) return 0;
  const updated = await rerunCaptureDateBackfill();
  setCatalogMeta(CAPTURE_REEXTRACT_KEY, 1);
  return updated;
}

export async function rerunCaptureDateBackfill(options: { all?: boolean } = {}): Promise<number> {
  if (!useSqliteCatalog()) return 0;

  const metadataStore = getMetadataStore();
  const pendingFilter = options.all
    ? ''
    : ' WHERE p.capture_taken_ms IS NULL OR p.capture_source = \'unknown\'';
  const rows = getLibraryDb().prepare(`${CAPTURE_BACKFILL_PHOTO_SQL}${pendingFilter}`).all() as Array<
    Record<string, unknown>
  >;
  if (rows.length === 0) return 0;

  console.log(`[capture backfill] ${rows.length} photo(s) to process${options.all ? ' (full)' : ''}`);

  let updated = 0;
  let processed = 0;

  await runDeferredBatches(rows, CAPTURE_BACKFILL_BATCH, async (batch) => {
    for (const row of batch) {
      try {
        if (await recomputePhotoCapture(row, metadataStore)) updated++;
      } catch (err) {
        const id = String(row.id ?? '');
        console.warn(`[capture backfill] skipped ${id}:`, err);
      }
      processed++;
      if (processed % 500 === 0 || processed === rows.length) {
        console.log(
          `[capture backfill] ${processed}/${rows.length} processed, ${updated} updated`,
        );
        flushLibraryDb();
      }
    }
  });

  flushLibraryDb();
  return updated;
}

export function markCaptureDateBackfillDone(): void {
  setCatalogMeta(CAPTURE_REEXTRACT_KEY, 1);
}

export function resetCaptureDateBackfillFlag(): void {
  setCatalogMeta(CAPTURE_REEXTRACT_KEY, 0);
}

/** @deprecated Use backfillCaptureDatesIfNeeded */
export const backfillEffectiveDatesIfNeeded = backfillCaptureDatesIfNeeded;
/** @deprecated Use rerunCaptureDateBackfill */
export const rerunEffectiveDateBackfill = rerunCaptureDateBackfill;
/** @deprecated Use markCaptureDateBackfillDone */
export const markEffectiveDateBackfillDone = markCaptureDateBackfillDone;
/** @deprecated Use resetCaptureDateBackfillFlag */
export const resetEffectiveDateBackfillFlag = resetCaptureDateBackfillFlag;
