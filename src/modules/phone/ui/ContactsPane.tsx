import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../../api';
import type { ManagedLocation, PhoneContact } from '../../../shared/types';
import { contactAvatarUrl } from '../../../mediaUrls';
import VirtualList from '../../../components/ui/VirtualList';
import { usePhonePaneLoad } from '../../../hooks/usePhonePaneLoad';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import PhoneMasterDetail from './PhoneMasterDetail';
import PhonePaneShell from './primitives/PhonePaneShell';
import PhoneListRow from './primitives/PhoneListRow';
import { initialsFromTitle } from './phoneCategories';
import ConversationMediaPane from './ConversationMediaPane';
import type { CameraRollMediaActions } from './CameraRollPane';
import { mailtoHref, telHref } from './contactLinks';

interface Props {
  location: ManagedLocation;
  shellDrillIn?: boolean;
  selectedId?: string;
  unavailableReason?: string;
  mediaActions?: CameraRollMediaActions;
  onSelectItem?: (itemId: string, title: string) => void;
}

type ContactTab = 'details' | 'media';

export default function ContactsPane({
  location,
  shellDrillIn = false,
  selectedId,
  unavailableReason,
  mediaActions,
  onSelectItem,
}: Props) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [localSelected, setLocalSelected] = useState<PhoneContact | null>(null);
  const [activeTab, setActiveTab] = useState<ContactTab>('details');
  const [contactPhotoIds, setContactPhotoIds] = useState<string[]>([]);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const load = useCallback(
    () => api.getPhoneContacts(location.id, debouncedSearch || undefined),
    [location.id, debouncedSearch],
  );
  const { items: contacts, loading, error } = usePhonePaneLoad(load);

  const selected =
    shellDrillIn && selectedId
      ? contacts.find((c) => c.id === selectedId) ?? localSelected
      : localSelected;

  const handleSelect = (contact: PhoneContact) => {
    setActiveTab('details');
    if (shellDrillIn && onSelectItem) {
      onSelectItem(contact.id, contact.displayName);
    } else {
      setLocalSelected(contact);
    }
  };

  useEffect(() => {
    if (!selected || activeTab !== 'media') return;
    let cancelled = false;
    setLoadingMedia(true);
    setMediaError(null);
    void api
      .getPhoneContactMedia(location.id, selected.id)
      .then((result) => {
        if (cancelled) return;
        setContactPhotoIds(result.photoIds);
      })
      .catch((e) => {
        if (cancelled) return;
        setMediaError(e instanceof Error ? e.message : 'Failed to load media');
        setContactPhotoIds([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingMedia(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, location.id, selected?.id]);

  const mediaTabLabel = useMemo(() => {
    if (loadingMedia) return 'Media';
    if (contactPhotoIds.length > 0) {
      return `Media (${contactPhotoIds.length})`;
    }
    return 'Media';
  }, [contactPhotoIds.length, loadingMedia]);

  const detailOpen = !!selected;

  if (unavailableReason) {
    return <PhonePaneShell unavailableReason={unavailableReason} />;
  }

  return (
    <PhonePaneShell
      search={{
        value: search,
        onChange: setSearch,
        placeholder: 'Search contacts…',
        ariaLabel: 'Search contacts',
      }}
      meta={
        !loading && !error && contacts.length > 0
          ? `${contacts.length.toLocaleString()} contacts`
          : undefined
      }
    >
      <PhoneMasterDetail
        detailOpen={detailOpen}
        shellDrillIn={shellDrillIn}
        onBack={() => setLocalSelected(null)}
        list={
          <>
            {loading && <div className="phone-pane-loading">Loading contacts…</div>}
            {error && <div className="phone-error">{error}</div>}
            {!loading && !error && contacts.length === 0 && (
              <div className="phone-empty">No contacts found.</div>
            )}
            {!loading && !error && contacts.length > 0 && (
              <VirtualList
                className="phone-list"
                items={contacts}
                estimateSize={64}
                getKey={(c) => c.id}
                renderItem={(c) => (
                  <PhoneListRow
                    title={c.displayName}
                    preview={c.organization}
                    avatarUrl={c.hasAvatar ? contactAvatarUrl(location.id, c.id) : undefined}
                    active={selected?.id === c.id}
                    onClick={() => handleSelect(c)}
                  />
                )}
              />
            )}
          </>
        }
        detail={
          selected ? (
            <div className="phone-contact-detail">
              <div className="phone-contact-header">
                {selected.hasAvatar ? (
                  <img
                    className="phone-contact-avatar-large"
                    src={contactAvatarUrl(location.id, selected.id)}
                    alt=""
                  />
                ) : (
                  <span className="phone-list-avatar phone-contact-avatar-large" aria-hidden>
                    {initialsFromTitle(selected.displayName)}
                  </span>
                )}
                <h3>{selected.displayName}</h3>
              </div>
              <div className="phone-thread-tabs" role="tablist" aria-label="Contact view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'details'}
                  className={activeTab === 'details' ? 'active' : ''}
                  onClick={() => setActiveTab('details')}
                >
                  Details
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'media'}
                  className={activeTab === 'media' ? 'active' : ''}
                  onClick={() => setActiveTab('media')}
                >
                  {mediaTabLabel}
                </button>
              </div>
              {activeTab === 'details' ? (
                <>
                  {selected.organization && <p>{selected.organization}</p>}
                  {selected.phones?.map((p) => (
                    <div key={p} className="phone-detail-row">
                      <span aria-hidden>📞</span>{' '}
                      <a href={telHref(p)} target="_blank" rel="noopener noreferrer">
                        {p}
                      </a>
                    </div>
                  ))}
                  {selected.emails?.map((e) => (
                    <div key={e} className="phone-detail-row">
                      <span aria-hidden>✉</span>{' '}
                      <a href={mailtoHref(e)} target="_blank" rel="noopener noreferrer">
                        {e}
                      </a>
                    </div>
                  ))}
                </>
              ) : mediaActions ? (
                <ConversationMediaPane
                  location={location}
                  photoIds={contactPhotoIds}
                  loadingPhotoIds={loadingMedia}
                  error={mediaError}
                  actions={mediaActions}
                />
              ) : (
                <div className="phone-empty">Media browser is unavailable.</div>
              )}
            </div>
          ) : (
            <div className="phone-empty">Select a contact</div>
          )
        }
      />
    </PhonePaneShell>
  );
}
