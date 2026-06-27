import type { PersonWithStats } from '../../../shared/types';
import { Menu, MenuItem, MenuSeparator } from '../../../components/ui/Menu';
import ActionSheet, { ActionSheetButton } from '../../../components/ui/ActionSheet';

export interface PersonContextMenuState {
  person: PersonWithStats;
  x: number;
  y: number;
  touch?: boolean;
}

interface Props {
  state: PersonContextMenuState;
  onClose: () => void;
  onViewPhotos: (person: PersonWithStats) => void;
  onExport: (person: PersonWithStats) => void;
  onRename: (person: PersonWithStats) => void;
  onChooseThumbnail: (person: PersonWithStats) => void;
  onMerge: (person: PersonWithStats) => void;
  onDelete: (person: PersonWithStats) => void;
}

export default function PersonContextMenu({
  state,
  onClose,
  onViewPhotos,
  onExport,
  onRename,
  onChooseThumbnail,
  onMerge,
  onDelete,
}: Props) {
  const { person, x, y, touch } = state;

  const run = (action: () => void) => {
    action();
    onClose();
  };

  if (touch) {
    return (
      <ActionSheet open title={person.name} onClose={onClose}>
        <ActionSheetButton onClick={() => run(() => onViewPhotos(person))}>
          View photos
        </ActionSheetButton>
        <ActionSheetButton
          onClick={() => {
            if (person.photoCount === 0) return;
            run(() => onExport(person));
          }}
        >
          Export person…
        </ActionSheetButton>
        <ActionSheetButton onClick={() => run(() => onRename(person))}>
          Rename person…
        </ActionSheetButton>
        <ActionSheetButton
          onClick={() => {
            if (person.faceCount === 0) return;
            run(() => onChooseThumbnail(person));
          }}
        >
          Choose thumbnail…
        </ActionSheetButton>
        <ActionSheetButton onClick={() => run(() => onMerge(person))}>
          Merge into another person…
        </ActionSheetButton>
        <div className="action-sheet-separator" role="separator" />
        <ActionSheetButton variant="danger" onClick={() => run(() => onDelete(person))}>
          Delete person
        </ActionSheetButton>
      </ActionSheet>
    );
  }

  return (
    <Menu open onClose={onClose} variant="context" anchor={{ mode: 'fixed', x, y }}>
      <MenuItem onSelect={() => run(() => onViewPhotos(person))}>View photos</MenuItem>
      <MenuItem
        disabled={person.photoCount === 0}
        onSelect={() => run(() => onExport(person))}
      >
        Export person…
      </MenuItem>
      <MenuItem onSelect={() => run(() => onRename(person))}>Rename person…</MenuItem>
      <MenuItem
        disabled={person.faceCount === 0}
        onSelect={() => run(() => onChooseThumbnail(person))}
      >
        Choose thumbnail…
      </MenuItem>
      <MenuItem onSelect={() => run(() => onMerge(person))}>Merge into another person…</MenuItem>
      <MenuSeparator />
      <MenuItem variant="danger" onSelect={() => run(() => onDelete(person))}>
        Delete person
      </MenuItem>
    </Menu>
  );
}
