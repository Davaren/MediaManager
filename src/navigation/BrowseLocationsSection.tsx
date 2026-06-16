import { useAppSession } from '../context/AppSessionContext';
import LocationScopePanel from '../components/LocationScopePanel';

/** Mounted locations with rename, rescan, and remove — shown under Browse. */
export default function BrowseLocationsSection() {
  const { locations, locationPanelProps } = useAppSession();
  return (
    <LocationScopePanel
      {...locationPanelProps}
      locations={locations}
      className="nav-menu-locations-panel"
    />
  );
}
