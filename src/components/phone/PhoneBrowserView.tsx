import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import type { ManagedLocation, PhoneCategory } from '../../shared/types';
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
  highlightMessageId?: number;
}

interface Props {
  state: PhoneBrowserState;
  onOpenPhoto?: (photoId: string) => void;
  onExportBackup?: (location: ManagedLocation) => void;
  cameraRollActions?: CameraRollMediaActions;
  toolbarActions?: React.ReactNode;
}

export default function PhoneBrowserView({ state, onOpenPhoto, onExportBackup, cameraRollActions, toolbarActions }: Props) {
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
  }, [state.category, state.chatId, state.highlightMessageId]);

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
      <div className="phone-browser-header">
        <h1>{deviceLabel}</h1>
        <div className="phone-browser-header-actions">
          {onExportBackup && (
            <button
              type="button"
              className="button-secondary"
              disabled={exporting || !!location.backupMeta?.locked}
              title={location.backupMeta?.locked ? 'Unlock backup first' : undefined}
              onClick={() => void handleExport()}
            >
              {exporting ? 'Exporting…' : 'Export'}
            </button>
          )}
          {toolbarActions && <div className="phone-browser-toolbar-actions">{toolbarActions}</div>}
        </div>
      </div>
      {error && <div className="phone-error">{error}</div>}
      <div className="phone-browser-body">
        <nav className="phone-category-rail" aria-label="Phone data categories">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={category === cat ? 'active' : ''}
              onClick={() => setCategory(cat)}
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
            />
          )}
          {category === 'contacts' && categories.includes('contacts') && <ContactsPane location={location} />}
          {category === 'calendar' && categories.includes('calendar') && <CalendarPane location={location} />}
          {category === 'notes' && categories.includes('notes') && <NotesPane location={location} />}
          {category === 'mail' && categories.includes('mail') && <MailPane location={location} />}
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
