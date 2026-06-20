import { locationDisplayName } from '../format';
import type { ManagedLocation } from '../shared/types';
import { Menu } from './ui/Menu';
import {
  LocationActionMenuItems,
  LocationActionSheet,
  type LocationActionHandlers,
} from './LocationActionMenuItems';

export interface LocationContextMenuState {
  location: ManagedLocation;
  x: number;
  y: number;
  touch?: boolean;
}

interface Props {
  state: LocationContextMenuState;
  onClose: () => void;
  onBrowseMedia: (location: ManagedLocation) => void;
  onOpenPhoneBrowser: (location: ManagedLocation) => void;
  onExportBackup: (location: ManagedLocation) => void;
  onMergeBackups?: (location: ManagedLocation) => void;
  canMergeBackups?: boolean;
  onRename: (location: ManagedLocation) => void;
  onRescan: (location: ManagedLocation) => void;
  onUnlock: (location: ManagedLocation) => void;
  onRemove: (location: ManagedLocation) => void;
}

export default function LocationContextMenu({
  state,
  onClose,
  ...handlers
}: Props) {
  const { location, x, y, touch } = state;
  const actionHandlers: LocationActionHandlers = {
    location,
    ...handlers,
    onClose,
  };

  if (touch) {
    return (
      <LocationActionSheet
        handlers={actionHandlers}
        title={location.label ?? locationDisplayName(location)}
      />
    );
  }

  return (
    <Menu open onClose={onClose} variant="context" anchor={{ mode: 'fixed', x, y }}>
      <LocationActionMenuItems {...actionHandlers} />
    </Menu>
  );
}
