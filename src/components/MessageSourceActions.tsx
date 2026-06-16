import { useEffect, useState } from 'react';
import { api } from '../api';
import type { PhoneMessageLink, PhotoSummary } from '../shared/types';

interface Props {
  photo: PhotoSummary;
  onViewInMessages?: (link: PhoneMessageLink) => void;
  onRescan?: (locationId: string) => void;
  compact?: boolean;
}

export default function MessageSourceActions({
  photo,
  onViewInMessages,
  onRescan,
  compact,
}: Props) {
  const [link, setLink] = useState<PhoneMessageLink | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (photo.backupSource !== 'messages') {
      setLink(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    void api
      .getPhotoMessageLink(photo.id)
      .then(setLink)
      .finally(() => setLoading(false));
  }, [photo.id, photo.backupSource]);

  if (photo.backupSource !== 'messages') return null;

  if (loading) {
    return (
      <div
        className={`message-source message-source--loading${compact ? ' message-source--compact' : ''}`}
        role="status"
      >
        <div className="view-loading-spinner" aria-hidden />
        <span className="phone-list-meta">Loading message link…</span>
      </div>
    );
  }

  if (!link) return null;

  const direction = link.isFromMe ? 'Sent' : 'Received';
  const handle = link.handle ?? 'Unknown';

  return (
    <div className={`message-source${compact ? ' message-source--compact' : ''}`}>
      <dl>
        <dt>From text message</dt>
        <dd>
          {direction} {link.dateMs ? `· ${new Date(link.dateMs).toLocaleString()}` : ''}
          <br />
          {handle}
        </dd>
      </dl>
      {link.needsRescan ? (
        <button
          type="button"
          className="button-secondary"
          onClick={() => onRescan?.(link.locationId)}
        >
          Rescan backup to enable message links
        </button>
      ) : (
        onViewInMessages && (
          <button type="button" className="button-secondary" onClick={() => onViewInMessages(link)}>
            View in Messages
          </button>
        )
      )}
    </div>
  );
}
