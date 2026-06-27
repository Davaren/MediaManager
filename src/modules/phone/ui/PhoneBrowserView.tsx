import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../../api';
import type { ManagedLocation, PhoneAppSummary, PhoneBrowserCapabilities, PhoneCategory } from '../../../shared/types';
import AppToolbar from '../../../components/AppToolbar';
import { ToolbarGroup } from '../../../components/ui/Toolbar';
import MessagesPane from './MessagesPane';
import ContactsPane from './ContactsPane';
import CalendarPane from './CalendarPane';
import NotesPane from './NotesPane';
import MailPane from './MailPane';
import MusicPane from './MusicPane';
import CameraRollPane, { type CameraRollMediaActions } from './CameraRollPane';
import BrowserHistoryPane from './BrowserHistoryPane';
import CallsPane from './CallsPane';
import VoicemailPane from './VoicemailPane';
import AppsPane from './AppsPane';
import AppFilesPane from './AppFilesPane';
import AppMessagesPane from './AppMessagesPane';
import PhoneCategoryRail from './primitives/PhoneCategoryRail';
import PhoneDeviceBanner from './primitives/PhoneDeviceBanner';
import { unavailableReasonFor } from './phoneCategories';

export interface PhoneBrowserState {
  location: ManagedLocation;
  category?: PhoneCategory;
  chatId?: number;
  itemId?: string;
  highlightMessageId?: number;
  appId?: string;
  appPath?: string;
  appChatId?: string;
  /** Toolbar title when drilled into a conversation or item. */
  drillTitle?: string;
}

interface Props {
  state: PhoneBrowserState;
  onOpenPhoto?: (photoId: string) => void;
  onExportBackup?: (location: ManagedLocation) => void;
  cameraRollActions?: CameraRollMediaActions;
  leadingSlot?: React.ReactNode;
  toolbarTitle?: string;
  shellDrillIn?: boolean;
  onPhoneDrillIn?: (patch: {
    category?: PhoneCategory;
    chatId?: number;
    itemId?: string;
    appId?: string;
    appPath?: string;
    appChatId?: string;
    title?: string;
  }) => void;
  onPhoneCategoryChange?: (category: PhoneCategory) => void;
  onBrowseMedia?: () => void;
  onUnlock?: () => void;
}

export default function PhoneBrowserView({
  state,
  onOpenPhoto,
  onExportBackup,
  cameraRollActions,
  leadingSlot,
  toolbarTitle,
  shellDrillIn = false,
  onPhoneDrillIn,
  onPhoneCategoryChange,
  onBrowseMedia,
  onUnlock,
}: Props) {
  const { location } = state;
  const locked = !!location.backupMeta?.locked;
  const [capabilities, setCapabilities] = useState<PhoneBrowserCapabilities | null>(null);
  const [category, setCategory] = useState<PhoneCategory>(state.category ?? 'messages');
  const [selectedApp, setSelectedApp] = useState<PhoneAppSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const categories = capabilities?.categories ?? [];
  const unavailable = capabilities?.unavailable;

  const loadCapabilities = useCallback(async () => {
    if (locked) return;
    try {
      const caps = await api.getPhoneCapabilities(location.id);
      setCapabilities(caps);
      setCategory((current) =>
        caps.categories.length > 0 && !caps.categories.includes(current)
          ? caps.categories[0]
          : current,
      );
      setError(null);
    } catch (e) {
      setCapabilities(null);
      setError(e instanceof Error ? e.message : 'Failed to load phone data');
    }
  }, [location.id, locked]);

  useEffect(() => {
    void loadCapabilities();
  }, [loadCapabilities]);

  useEffect(() => {
    if (state.category) setCategory(state.category);
  }, [state.category, state.chatId, state.itemId, state.highlightMessageId, state.appId, state.appPath, state.appChatId]);

  useEffect(() => {
    if (!state.appId || !capabilities?.apps) {
      setSelectedApp(null);
      return;
    }
    const app = capabilities.apps.find((a) => a.id === state.appId) ?? null;
    setSelectedApp(app);
  }, [capabilities?.apps, state.appId]);

  const handleCategoryChange = useCallback(
    (cat: PhoneCategory) => {
      if (shellDrillIn && onPhoneCategoryChange) {
        onPhoneCategoryChange(cat);
      } else {
        setCategory(cat);
      }
    },
    [shellDrillIn, onPhoneCategoryChange],
  );

  const deviceLabel =
    location.backupMeta?.ownerName ??
    location.backupMeta?.deviceName ??
    location.label ??
    'Phone backup';

  const handleExport = useCallback(async () => {
    if (!onExportBackup || exporting) return;
    setExporting(true);
    try {
      await onExportBackup(location);
    } finally {
      setExporting(false);
    }
  }, [exporting, location, onExportBackup]);

  const paneUnavailable = useMemo(
    () => unavailableReasonFor(category, unavailable),
    [category, unavailable],
  );

  return (
    <div className="phone-browser">
      <AppToolbar
        title={toolbarTitle ?? deviceLabel}
        variant="scoped"
        aria-label="Phone backup browser"
        leadingSlot={leadingSlot}
        endSlot={
          <>
            {onBrowseMedia ? (
              <ToolbarGroup label="Backup views">
                <button type="button" className="button-secondary" onClick={onBrowseMedia}>
                  Media
                </button>
              </ToolbarGroup>
            ) : null}
            {onExportBackup ? (
              <ToolbarGroup label="Backup actions">
                <button
                  type="button"
                  className="button-secondary"
                  disabled={exporting || !!location.backupMeta?.locked}
                  title={location.backupMeta?.locked ? 'Unlock backup first' : undefined}
                  onClick={() => void handleExport()}
                >
                  {exporting ? 'Exporting…' : 'Export'}
                </button>
              </ToolbarGroup>
            ) : null}
          </>
        }
      />
      <PhoneDeviceBanner
        capabilities={capabilities}
        locked={locked}
        onUnlock={onUnlock}
      />
      {locked ? (
        <div className="phone-locked-panel">
          <p>This backup is encrypted. Enter the password you used when creating it to browse messages, contacts, and other phone data.</p>
          {onUnlock ? (
            <button type="button" className="button-primary" onClick={onUnlock}>
              Unlock backup…
            </button>
          ) : null}
        </div>
      ) : (
        <>
      {error && <div className="phone-error">{error}</div>}
      <div className="phone-browser-body">
        <PhoneCategoryRail
          categories={categories}
          unavailable={unavailable}
          active={category}
          onChange={handleCategoryChange}
        />
        <div className="phone-browser-content">
          {categories.length === 0 && !error && (
            <div className="phone-empty">Loading phone data…</div>
          )}
          {category === 'messages' && categories.includes('messages') && (
            <MessagesPane
              location={location}
              initialChatId={state.chatId}
              highlightMessageId={state.highlightMessageId}
              onOpenPhoto={onOpenPhoto}
              mediaActions={cameraRollActions}
              unavailableReason={paneUnavailable}
              shellDrillIn={shellDrillIn}
              onOpenChat={
                onPhoneDrillIn
                  ? (chatId, title) => onPhoneDrillIn({ category: 'messages', chatId, title })
                  : undefined
              }
            />
          )}
          {category === 'contacts' && categories.includes('contacts') && (
            <ContactsPane
              location={location}
              selectedId={category === 'contacts' ? state.itemId : undefined}
              unavailableReason={paneUnavailable}
              mediaActions={cameraRollActions}
              shellDrillIn={shellDrillIn}
              onSelectItem={
                onPhoneDrillIn
                  ? (itemId, title) => onPhoneDrillIn({ category: 'contacts', itemId, title })
                  : undefined
              }
            />
          )}
          {category === 'calendar' && categories.includes('calendar') && (
            <CalendarPane location={location} unavailableReason={paneUnavailable} />
          )}
          {category === 'notes' && categories.includes('notes') && (
            <NotesPane
              location={location}
              selectedId={category === 'notes' ? state.itemId : undefined}
              unavailableReason={paneUnavailable}
              shellDrillIn={shellDrillIn}
              onSelectItem={
                onPhoneDrillIn
                  ? (itemId, title) => onPhoneDrillIn({ category: 'notes', itemId, title })
                  : undefined
              }
            />
          )}
          {category === 'mail' && categories.includes('mail') && (
            <MailPane
              location={location}
              selectedId={category === 'mail' ? state.itemId : undefined}
              unavailableReason={paneUnavailable}
              shellDrillIn={shellDrillIn}
              onSelectItem={
                onPhoneDrillIn
                  ? (itemId, title) => onPhoneDrillIn({ category: 'mail', itemId, title })
                  : undefined
              }
            />
          )}
          {category === 'calls' && categories.includes('calls') && (
            <CallsPane location={location} unavailableReason={paneUnavailable} />
          )}
          {category === 'voicemail' && categories.includes('voicemail') && (
            <VoicemailPane location={location} unavailableReason={paneUnavailable} />
          )}
          {category === 'browser-history' && categories.includes('browser-history') && (
            <BrowserHistoryPane location={location} unavailableReason={paneUnavailable} />
          )}
          {category === 'music' && categories.includes('music') && cameraRollActions && (
            <MusicPane location={location} actions={cameraRollActions} />
          )}
          {category === 'camera-roll' && categories.includes('camera-roll') && cameraRollActions && (
            <CameraRollPane location={location} actions={cameraRollActions} />
          )}
          {category === 'apps' && categories.includes('apps') && (
            <>
              {!selectedApp && !state.appId ? (
                <AppsPane
                  location={location}
                  apps={capabilities?.apps}
                  unavailableReason={paneUnavailable}
                  shellDrillIn={shellDrillIn}
                  selectedAppId={state.appId}
                  onSelectApp={(app) => {
                    setSelectedApp(app);
                    if (shellDrillIn && onPhoneDrillIn) {
                      onPhoneDrillIn({
                        category: 'apps',
                        appId: app.id,
                        title: app.displayName,
                      });
                    }
                  }}
                />
              ) : selectedApp?.kind === 'whatsapp' || selectedApp?.kind === 'telegram' ? (
                <AppMessagesPane
                  location={location}
                  appReader={selectedApp.kind}
                  appTitle={selectedApp.displayName}
                  initialChatId={state.appChatId}
                  shellDrillIn={shellDrillIn}
                  onOpenChat={(chatId, title) =>
                    onPhoneDrillIn?.({
                      category: 'apps',
                      appId: selectedApp.id,
                      appChatId: chatId,
                      title,
                    })
                  }
                  onBack={() => {
                    if (shellDrillIn && onPhoneDrillIn) {
                      onPhoneDrillIn({ category: 'apps', appId: selectedApp.id, title: selectedApp.displayName });
                    } else {
                      setSelectedApp(null);
                    }
                  }}
                />
              ) : selectedApp ? (
                <AppFilesPane
                  location={location}
                  app={selectedApp}
                  pathPrefix={state.appPath ?? ''}
                  shellDrillIn={shellDrillIn}
                  onNavigate={(pathPrefix, title) =>
                    onPhoneDrillIn?.({
                      category: 'apps',
                      appId: selectedApp.id,
                      appPath: pathPrefix,
                      title,
                    })
                  }
                  onBack={() => {
                    if (shellDrillIn && onPhoneDrillIn) {
                      onPhoneDrillIn({ category: 'apps', title: 'Apps' });
                    } else {
                      setSelectedApp(null);
                    }
                  }}
                />
              ) : null}
            </>
          )}
        </div>
      </div>
        </>
      )}
    </div>
  );
}
