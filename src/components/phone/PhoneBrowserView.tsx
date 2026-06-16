import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import type { ManagedLocation, PhoneCategory } from '../../shared/types';
import AppToolbar from '../AppToolbar';
import { ToolbarGroup } from '../ui/Toolbar';
import MessagesPane from './MessagesPane';
import ContactsPane from './ContactsPane';
import CalendarPane from './CalendarPane';
import NotesPane from './NotesPane';
import MailPane from './MailPane';
import MusicPane from './MusicPane';
import CameraRollPane, { type CameraRollMediaActions } from './CameraRollPane';

const CATEGORY_LABELS: Record<PhoneCategory, string> = {
  messages: 'Messages',
  contacts: 'Contacts',
  calendar: 'Calendar',
  notes: 'Notes',
  mail: 'Email',
  music: 'Music',
  'camera-roll': 'Camera roll',
};

export interface PhoneBrowserState {
  location: ManagedLocation;
  category?: PhoneCategory;
  chatId?: number;
  itemId?: string;
  highlightMessageId?: number;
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
    title?: string;
  }) => void;
  onPhoneCategoryChange?: (category: PhoneCategory) => void;
  onBrowseMedia?: () => void;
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
}: Props) {
  const { location } = state;
  const [categories, setCategories] = useState<PhoneCategory[]>([]);
  const [category, setCategory] = useState<PhoneCategory>(state.category ?? 'messages');
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const loadCapabilities = useCallback(async () => {
    try {
      const caps = await api.getPhoneCapabilities(location.id);
      setCategories(caps.categories);
      setCategory((current) =>
        caps.categories.length > 0 && !caps.categories.includes(current)
          ? caps.categories[0]
          : current,
      );
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load phone data');
    }
  }, [location.id]);

  useEffect(() => {
    void loadCapabilities();
  }, [loadCapabilities]);

  useEffect(() => {
    if (state.category) setCategory(state.category);
  }, [state.category, state.chatId, state.itemId, state.highlightMessageId]);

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

  const deviceLabel = location.backupMeta?.deviceName ?? location.label ?? 'Phone backup';

  const handleExport = useCallback(async () => {
    if (!onExportBackup || exporting) return;
    setExporting(true);
    try {
      await onExportBackup(location);
    } finally {
      setExporting(false);
    }
  }, [exporting, location, onExportBackup]);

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
      {error && <div className="phone-error">{error}</div>}
      <div className="phone-browser-body">
        <nav className="phone-category-rail" aria-label="Phone data categories">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={category === cat ? 'active' : ''}
              onClick={() => handleCategoryChange(cat)}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </nav>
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
              shellDrillIn={shellDrillIn}
              onSelectItem={
                onPhoneDrillIn
                  ? (itemId, title) => onPhoneDrillIn({ category: 'contacts', itemId, title })
                  : undefined
              }
            />
          )}
          {category === 'calendar' && categories.includes('calendar') && <CalendarPane location={location} />}
          {category === 'notes' && categories.includes('notes') && (
            <NotesPane
              location={location}
              selectedId={category === 'notes' ? state.itemId : undefined}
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
              shellDrillIn={shellDrillIn}
              onSelectItem={
                onPhoneDrillIn
                  ? (itemId, title) => onPhoneDrillIn({ category: 'mail', itemId, title })
                  : undefined
              }
            />
          )}
          {category === 'music' && categories.includes('music') && cameraRollActions && (
            <MusicPane location={location} actions={cameraRollActions} />
          )}
          {category === 'camera-roll' && categories.includes('camera-roll') && cameraRollActions && (
            <CameraRollPane location={location} actions={cameraRollActions} />
          )}
        </div>
      </div>
    </div>
  );
}
