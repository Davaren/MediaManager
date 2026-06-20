import { Suspense, lazy, useEffect, useMemo } from 'react';
import type { ManagedLocation, PhoneCategory } from '../shared/types';
import AppErrorBoundary from '../components/AppErrorBoundary';
import ViewLoading from '../components/ViewLoading';
import type { PhoneBrowserState } from '../components/phone/PhoneBrowserView';
import type { CameraRollMediaActions } from '../components/phone/CameraRollPane';

const PhoneBrowserView = lazy(() => import('../components/phone/PhoneBrowserView'));

const PHONE_CATEGORIES = new Set<PhoneCategory>([
  'messages',
  'contacts',
  'calendar',
  'notes',
  'mail',
  'browser-history',
  'music',
  'camera-roll',
]);

function parsePhoneCategory(value: unknown): PhoneCategory | undefined {
  return typeof value === 'string' && PHONE_CATEGORIES.has(value as PhoneCategory)
    ? (value as PhoneCategory)
    : undefined;
}

function parseOptionalNumber(value: unknown): number | undefined {
  if (value == null || value === '') return undefined;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function routeStateFromParams(
  params: Record<string, unknown>,
  locations: ManagedLocation[],
): PhoneBrowserState | null {
  const locationId = params.locationId;
  if (typeof locationId !== 'string') return null;
  const loc = locations.find((l) => l.id === locationId);
  if (!loc) return null;

  const chatId = parseOptionalNumber(params.chatId);
  const itemId = typeof params.itemId === 'string' ? params.itemId : undefined;

  return {
    location: loc,
    category: parsePhoneCategory(params.category),
    chatId,
    itemId,
    highlightMessageId: parseOptionalNumber(params.highlightMessageId),
    drillTitle:
      chatId != null || itemId != null
        ? typeof params.title === 'string'
          ? params.title
          : undefined
        : undefined,
  };
}

interface Props {
  params: Record<string, unknown>;
  locations: ManagedLocation[];
  phoneBrowser: PhoneBrowserState | null;
  setPhoneBrowser: React.Dispatch<React.SetStateAction<PhoneBrowserState | null>>;
  toolbarTitle?: string;
  shellDrillIn?: boolean;
  leadingSlot?: React.ReactNode;
  onExportBackup?: (location: ManagedLocation) => void;
  onBrowseMedia?: () => void;
  onOpenPhoto?: (photoId: string) => void;
  onPhoneDrillIn?: (patch: {
    category?: PhoneCategory;
    chatId?: number;
    itemId?: string;
    title?: string;
  }) => void;
  onPhoneCategoryChange?: (category: PhoneCategory) => void;
  cameraRollActions?: CameraRollMediaActions;
}

export default function PhoneBrowserRouteView({
  params,
  locations,
  phoneBrowser,
  setPhoneBrowser,
  toolbarTitle,
  shellDrillIn,
  leadingSlot,
  onExportBackup,
  onBrowseMedia,
  onOpenPhoto,
  onPhoneDrillIn,
  onPhoneCategoryChange,
  cameraRollActions,
}: Props) {
  const routeState = useMemo(
    () => routeStateFromParams(params, locations),
    [params, locations],
  );

  useEffect(() => {
    if (!routeState) return;
    setPhoneBrowser((prev) => {
      if (!prev || prev.location.id !== routeState.location.id) {
        return routeState;
      }
      return {
        ...prev,
        ...routeState,
        location: routeState.location,
        drillTitle: prev.drillTitle ?? routeState.drillTitle,
      };
    });
  }, [routeState, setPhoneBrowser]);

  const viewState = useMemo(() => {
    if (!routeState) return null;
    if (!phoneBrowser || phoneBrowser.location.id !== routeState.location.id) {
      return routeState;
    }
    return {
      ...phoneBrowser,
      ...routeState,
      location: routeState.location,
      drillTitle: phoneBrowser.drillTitle ?? routeState.drillTitle,
    };
  }, [routeState, phoneBrowser]);

  if (!viewState) return null;

  return (
    <AppErrorBoundary label="Phone browser">
      <Suspense fallback={<ViewLoading />}>
        <PhoneBrowserView
          state={viewState}
          onExportBackup={onExportBackup}
          leadingSlot={leadingSlot}
          toolbarTitle={toolbarTitle}
          shellDrillIn={shellDrillIn}
          onPhoneDrillIn={onPhoneDrillIn}
          onPhoneCategoryChange={onPhoneCategoryChange}
          onBrowseMedia={onBrowseMedia}
          onOpenPhoto={onOpenPhoto}
          cameraRollActions={cameraRollActions}
        />
      </Suspense>
    </AppErrorBoundary>
  );
}
