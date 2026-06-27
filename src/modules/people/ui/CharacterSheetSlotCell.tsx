import type { CharacterSheetSlot } from '../../../shared/characterSheet';
import { characterSheetPanelUrl } from '../../../mediaUrls';

interface Props {
  slot: CharacterSheetSlot;
  personId: string;
  eraKey: string;
  cacheVersion?: number;
  onClick: () => void;
}

export default function CharacterSheetSlotCell({
  slot,
  personId,
  eraKey,
  cacheVersion,
  onClick,
}: Props) {
  const filled = Boolean(slot.cropRelPath && slot.source !== 'empty');
  const thumbUrl = filled
    ? characterSheetPanelUrl(personId, eraKey, slot.key, cacheVersion)
    : null;

  return (
    <button type="button" className="character-sheet-slot" onClick={onClick}>
      {thumbUrl ? (
        <img className="character-sheet-slot-thumb" src={thumbUrl} alt={slot.label} loading="lazy" />
      ) : (
        <div className="character-sheet-slot-empty">Click to pick photo</div>
      )}
      <span className="character-sheet-slot-label">{slot.label}</span>
      {filled ? <span className="character-sheet-slot-source">{slot.source}</span> : null}
    </button>
  );
}
