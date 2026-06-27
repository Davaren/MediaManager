import { useEffect, useState } from 'react';
import { api } from '../../../api';
import type {
  CharacterSheetBuildRequest,
  CharacterSheetEraKey,
  CharacterSheetSamplingOptions,
  PersonCharacterReferenceSheet,
  PersonCharacterSheetManifest,
} from '../../../shared/characterSheet';
import { CHARACTER_SHEET_DEFAULT_RECENT_PHOTO_LIMIT } from '../../../shared/characterSheet';
import {
  CHARACTER_SHEET_BODY_SLOT_KEYS,
  CHARACTER_SHEET_EXPRESSION_SLOT_KEYS,
  CHARACTER_SHEET_FACE_SLOT_KEYS,
  CHARACTER_SHEET_SLOT_LABELS,
  CHARACTER_SHEET_VIDEO_SLOT_KEYS,
} from '../../../shared/characterSheetLayout';
import CharacterSheetSlotCell from './CharacterSheetSlotCell';
import CharacterSheetPhotoPicker from './CharacterSheetPhotoPicker';
import './characterSheetBuilder.css';

const SLOT_ROWS = [
  { label: 'Face angles', className: 'character-sheet-row--face', keys: CHARACTER_SHEET_FACE_SLOT_KEYS },
  { label: 'Body poses', className: 'character-sheet-row--body', keys: CHARACTER_SHEET_BODY_SLOT_KEYS },
  {
    label: 'Expressions',
    className: 'character-sheet-row--expression',
    keys: CHARACTER_SHEET_EXPRESSION_SLOT_KEYS,
  },
  { label: 'Video', className: 'character-sheet-row--video', keys: CHARACTER_SHEET_VIDEO_SLOT_KEYS },
];

interface Props {
  personId: string;
  personName: string;
  onClose: () => void;
}

export default function CharacterReferenceSheetBuilder({ personId, personName, onClose }: Props) {
  const [manifest, setManifest] = useState<PersonCharacterSheetManifest | null>(null);
  const [eraKey, setEraKey] = useState<CharacterSheetEraKey>('recent');
  const [sheet, setSheet] = useState<PersonCharacterReferenceSheet | null>(null);
  const [label, setLabel] = useState('Most recent');
  const [sampling, setSampling] = useState<CharacterSheetSamplingOptions>({
    recentPhotoLimit: CHARACTER_SHEET_DEFAULT_RECENT_PHOTO_LIMIT,
  });
  const [pickSlotKey, setPickSlotKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cacheVersion, setCacheVersion] = useState(Date.now());

  const loadManifest = async () => {
    const m = await api.listCharacterReferenceSheets(personId);
    setManifest(m);
    const active = m.activeEraKey ?? m.sheets[0]?.eraKey ?? 'recent';
    setEraKey(active);
    const entry = m.sheets.find((s) => s.eraKey === active);
    if (entry) setLabel(entry.label);
    await loadSheet(active);
  };

  const loadSheet = async (key: CharacterSheetEraKey) => {
    try {
      const s = await api.getCharacterReferenceSheet(personId, key);
      setSheet(s);
    } catch {
      setSheet(null);
    }
    setCacheVersion(Date.now());
  };

  useEffect(() => {
    void loadManifest();
  }, [personId]);

  const handleAutoBuild = async () => {
    setBusy(true);
    setError(null);
    try {
      const request: CharacterSheetBuildRequest = {
        buildMode: 'library_only',
        sampling: { ...sampling, label },
        replaceExisting: true,
        preserveManualSlots: true,
      };
      const result = await api.buildCharacterReferenceSheet(personId, request);
      if ('error' in result) {
        setError(result.error);
        return;
      }
      setEraKey(result.eraKey);
      setSheet(result.sheet);
      setCacheVersion(Date.now());
      await loadManifest();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConvertToAi = async () => {
    setBusy(true);
    setError(null);
    try {
      const { taskId } = await api.normalizeCharacterReferenceSheet(personId, eraKey, {
        useCurrentSlots: true,
        normalization: { backdrop: 'neutral_gray', clothingPreset: 'form_fitting_neutral' },
      });
      const poll = async () => {
        const progress = await api.getCharacterSheetNormalizeProgress(personId, eraKey, taskId);
        if (!progress || progress.status === 'running') {
          setTimeout(poll, 1000);
          return;
        }
        await loadSheet(eraKey);
        setBusy(false);
      };
      void poll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  const handleSetActive = async () => {
    await api.setCharacterReferenceSheetActive(personId, eraKey);
    await loadManifest();
  };

  const handleSlotPick = async (photoId: string, faceId?: string) => {
    if (!pickSlotKey) return;
    setPickSlotKey(null);
    setBusy(true);
    try {
      const result = await api.assignCharacterReferenceSheetSlot(personId, eraKey, pickSlotKey, {
        photoId,
        faceId,
      });
      if ('error' in result) {
        setError(result.error);
      } else {
        setSheet(result.sheet);
        setCacheVersion(Date.now());
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVariantChange = async (key: CharacterSheetEraKey) => {
    setEraKey(key);
    const entry = manifest?.sheets.find((s) => s.eraKey === key);
    if (entry) setLabel(entry.label);
    await loadSheet(key);
  };

  const slots = sheet?.slots ?? [];

  return (
    <div className="character-sheet-builder">
      <div className="character-sheet-builder-header">
        <h2>{personName} — Character reference sheet</h2>
        <select
          value={eraKey}
          onChange={(e) => void handleVariantChange(e.target.value as CharacterSheetEraKey)}
        >
          {(manifest?.sheets.length ? manifest.sheets : [{ eraKey: 'recent' as const, label }]).map(
            (entry) => (
              <option key={entry.eraKey} value={entry.eraKey}>
                {entry.label}
              </option>
            ),
          )}
        </select>
        <input
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={() => void api.renameCharacterReferenceSheetLabel(personId, eraKey, label)}
          aria-label="Sheet label"
        />
        <div className="character-sheet-builder-toolbar">
          <button type="button" className="button-secondary" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="button-secondary"
            disabled={busy}
            onClick={() => void handleAutoBuild()}
          >
            Auto build
          </button>
          <button
            type="button"
            className="button-secondary"
            disabled={busy}
            onClick={() => void handleConvertToAi()}
          >
            Convert to AI
          </button>
          <button type="button" className="button-primary" disabled={busy} onClick={() => void handleSetActive()}>
            Set as active
          </button>
          <button
            type="button"
            className="button-secondary"
            onClick={() => void api.exportCharacterReferenceSheet(personId, eraKey)}
          >
            Export PNG
          </button>
        </div>
      </div>

      {error ? <p role="alert">{error}</p> : null}
      {busy ? <p>Working…</p> : null}

      <div className="character-sheet-grid">
        {SLOT_ROWS.map((row) => (
          <div key={row.label} className={`character-sheet-row ${row.className}`}>
            <div className="character-sheet-row-label">{row.label}</div>
            {row.keys.map((key) => {
              const slot = slots.find((s) => s.key === key) ?? {
                key,
                category: 'face_angle' as const,
                label: CHARACTER_SHEET_SLOT_LABELS[key] ?? key,
                source: 'empty' as const,
              };
              return (
                <CharacterSheetSlotCell
                  key={key}
                  slot={slot}
                  personId={personId}
                  eraKey={eraKey}
                  cacheVersion={cacheVersion}
                  onClick={() => setPickSlotKey(key)}
                />
              );
            })}
          </div>
        ))}
      </div>

      {pickSlotKey ? (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-panel">
            <CharacterSheetPhotoPicker
              personId={personId}
              onPick={(photoId, faceId) => void handleSlotPick(photoId, faceId)}
              onCancel={() => setPickSlotKey(null)}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
