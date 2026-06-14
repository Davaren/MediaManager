import type { PersonWithStats } from '../shared/types';
import { Menu, MenuItem, MenuSeparator } from './ui/Menu';

export interface PersonContextMenuState {
  person: PersonWithStats;
  x: number;
  y: number;
}

interface Props {
  state: PersonContextMenuState;
  onClose: () => void;
  onViewPhotos: (person: PersonWithStats) => void;
  onRename: (person: PersonWithStats) => void;
  onChooseThumbnail: (person: PersonWithStats) => void;
  onMerge: (person: PersonWithStats) => void;
  onDelete: (person: PersonWithStats) => void;
}

export default function PersonContextMenu({
  state,
  onClose,
  onViewPhotos,
  onRename,
  onChooseThumbnail,
  onMerge,
  onDelete,
}: Props) {
  const { person, x, y } = state;

  const run = (action: () => void) => {
    action();
    onClose();
  };

  return (
    <Menu open onClose={onClose} variant="context" anchor={{ mode: 'fixed', x, y }}>
      <MenuItem onSelect={() => run(() => onViewPhotos(person))}>View photos</MenuItem>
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
