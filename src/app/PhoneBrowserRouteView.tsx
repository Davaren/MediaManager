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
  'calls',
  'voicemail',
  'browser-history',
  'apps',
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

function locationSnapshotEqual(a: ManagedLocation, b: ManagedLocation): boolean {
  return (
    a.id === b.id &&
    a.path === b.path &&
    a.label === b.label &&
    a.kind === b.kind &&
    a.backupMeta?.locked === b.backupMeta?.locked &&
    a.backupMeta?.deviceName === b.backupMeta?.deviceName &&
    a.backupMeta?.ownerName === b.backupMeta?.ownerName &&
    a.backupMeta?.lastBackupDate === b.backupMeta?.lastBackupDate
  );
}

function routeSliceEqual(
  prev: PhoneBrowserState,
  location: ManagedLocation,
  category: PhoneCategory | undefined,
  chatId: number | undefined,
  itemId: string | undefined,
  highlightMessageId: number | undefined,
): boolean {
  return (
    locationSnapshotEqual(prev.location, location) &&
    prev.category === category &&
    prev.chatId === chatId &&
    prev.itemId === itemId &&
    prev.highlightMessageId === highlightMessageId
  );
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
  onUnlock?: () => void;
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
  onUnlock,
  onOpenPhoto,
  onPhoneDrillIn,
  onPhoneCategoryChange,
  cameraRollActions,
}: Props) {
  const routeState = useMemo(
    () => routeStateFromParams(params, locations),
    [params, locations],
  );

  const locationId = typeof params.locationId === 'string' ? params.locationId : undefined;
  const routeCategory = parsePhoneCategory(params.category);
  const routeChatId = parseOptionalNumber(params.chatId);
  const routeItemId = typeof params.itemId === 'string' ? params.itemId : undefined;
  const routeHighlightMessageId = parseOptionalNumber(params.highlightMessageId);
  const routeDrillTitle =
    routeChatId != null || routeItemId != null
      ? typeof params.title === 'string'
        ? params.title
        : undefined
      : undefined;

  useEffect(() => {
    if (!locationId) return;
    const location = locations.find((l) => l.id === locationId);
    if (!location) return;

    setPhoneBrowser((prev) => {
      if (
        prev &&
        routeSliceEqual(prev, location, routeCategory, routeChatId, routeItemId, routeHighlightMessageId)
      ) {
        return prev;
      }

      if (!prev || prev.location.id !== locationId) {
        return {
          location,
          category: routeCategory,
          chatId: routeChatId,
          itemId: routeItemId,
          highlightMessageId: routeHighlightMessageId,
          drillTitle: routeDrillTitle,
        };
      }

      return {
        ...prev,
        location,
        category: routeCategory,
        chatId: routeChatId,
        itemId: routeItemId,
        highlightMessageId: routeHighlightMessageId,
        drillTitle: prev.drillTitle ?? routeDrillTitle,
      };
    });
  }, [
    locationId,
    locations,
    routeCategory,
    routeChatId,
    routeItemId,
    routeHighlightMessageId,
    routeDrillTitle,
    setPhoneBrowser,
  ]);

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
          onUnlock={onUnlock}
          onOpenPhoto={onOpenPhoto}
          cameraRollActions={cameraRollActions}
        />
      </Suspense>
    </AppErrorBoundary>
  );
}
