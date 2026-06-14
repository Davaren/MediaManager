import type { ManagedLocation } from '../shared/types';
import { Menu, MenuItem } from './ui/Menu';

export interface LocationContextMenuState {
  location: ManagedLocation;
  x: number;
  y: number;
}

interface Props {
  state: LocationContextMenuState;
  onClose: () => void;
  onOpenPhoneBrowser: (location: ManagedLocation) => void;
  onExportBackup: (location: ManagedLocation) => void;
}

export default function LocationContextMenu({
  state,
  onClose,
  onOpenPhoneBrowser,
  onExportBackup,
}: Props) {
  const { location, x, y } = state;
  const locked = !!location.backupMeta?.locked;

  return (
    <Menu open onClose={onClose} variant="context" anchor={{ mode: 'fixed', x, y }}>
      <MenuItem
        disabled={locked}
        title={locked ? 'Unlock backup first' : undefined}
        onSelect={() => {
          onOpenPhoneBrowser(location);
          onClose();
        }}
      >
        Open phone browser
      </MenuItem>
      <MenuItem
        disabled={locked}
        title={locked ? 'Unlock backup first' : undefined}
        onSelect={() => {
          onExportBackup(location);
          onClose();
        }}
      >
        Export backup…
      </MenuItem>
    </Menu>
  );
}
