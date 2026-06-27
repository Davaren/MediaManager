import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../api';
import { formatDate } from '../../../format';
import type {
  ManagedLocation,
  PhoneAppChatSummary,
  PhoneAppMessage,
  PhoneAppReaderKind,
} from '../../../shared/types';
import NavBackButton from '../../../components/ui/NavBackButton';
import VirtualList from '../../../components/ui/VirtualList';
import { PhonePaneMeta } from './primitives/PhoneSearchField';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import { usePhonePaneLoad } from '../../../hooks/usePhonePaneLoad';
import PhoneMasterDetail from './PhoneMasterDetail';
import PhoneListRow from './primitives/PhoneListRow';
import PhonePaneShell from './primitives/PhonePaneShell';

interface Props {
  location: ManagedLocation;
  appReader: PhoneAppReaderKind;
  appTitle: string;
  initialChatId?: string;
  shellDrillIn?: boolean;
  onOpenChat?: (chatId: string, title: string) => void;
  onBack?: () => void;
}

export default function AppMessagesPane({
  location,
  appReader,
  appTitle,
  initialChatId,
  shellDrillIn = false,
  onOpenChat,
  onBack,
}: Props) {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(initialChatId ?? null);
  const [messages, setMessages] = useState<PhoneAppMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const threadRef = useRef<HTMLDivElement | null>(null);

  const loadChats = useCallback(
    () => api.getPhoneAppChats(location.id, appReader, debouncedSearch || undefined),
    [appReader, debouncedSearch, location.id],
  );
  const { items: chats, loading: loadingChats, error: chatError } = usePhonePaneLoad(loadChats);

  const selectedChat = useMemo(
    () => chats.find((c) => c.id === selectedChatId) ?? null,
    [chats, selectedChatId],
  );

  useEffect(() => {
    setSelectedChatId(initialChatId ?? null);
  }, [initialChatId]);

  const loadMessages = useCallback(
    async (chatId: string, beforeId?: string) => {
      setLoadingMessages(true);
      setMessageError(null);
      try {
        const result = await api.getPhoneAppMessages(location.id, appReader, {
          chatId,
          beforeId,
          limit: 50,
        });
        setMessages((prev) => (beforeId ? [...result.messages, ...prev] : result.messages));
        setHasMore(result.hasMore);
      } catch (e) {
        setMessageError(e instanceof Error ? e.message : 'Failed to load messages');
      } finally {
        setLoadingMessages(false);
      }
    },
    [appReader, location.id],
  );

  useEffect(() => {
    if (!selectedChatId) {
      setMessages([]);
      setHasMore(false);
      return;
    }
    void loadMessages(selectedChatId);
  }, [loadMessages, selectedChatId]);

  useEffect(() => {
    if (!selectedChatId || loadingMessages) return;
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight });
  }, [loadingMessages, selectedChatId, messages.length]);

  const handleSelectChat = (chat: PhoneAppChatSummary) => {
    if (shellDrillIn && onOpenChat) {
      onOpenChat(chat.id, chat.title);
    } else {
      setSelectedChatId(chat.id);
    }
  };

  const listPane = (
    <PhonePaneShell
      search={{
        value: search,
        onChange: setSearch,
        placeholder: 'Search conversations',
        ariaLabel: 'Search conversations',
      }}
      loading={loadingChats}
      error={chatError}
      empty={chats.length === 0 && !loadingChats ? 'No conversations found.' : undefined}
    >
      <VirtualList
        items={chats}
        estimateSize={56}
        renderItem={(chat) => (
          <PhoneListRow
            key={chat.id}
            title={chat.title}
            preview={chat.preview}
            meta={chat.lastMessageAt ? formatDate(chat.lastMessageAt) : undefined}
            active={selectedChatId === chat.id}
            onClick={() => handleSelectChat(chat)}
          />
        )}
      />
    </PhonePaneShell>
  );

  const detailPane = selectedChat ? (
    <div className="phone-conversation">
      {shellDrillIn && onBack ? (
        <div className="phone-pane-header-row">
          <NavBackButton onClick={onBack} />
          <span className="phone-pane-header-title">{selectedChat.title}</span>
        </div>
      ) : (
        <PhonePaneMeta>{selectedChat.title}</PhonePaneMeta>
      )}
      {hasMore ? (
        <button
          type="button"
          className="button-secondary phone-load-more"
          disabled={loadingMessages}
          onClick={() => void loadMessages(selectedChat.id, messages[0]?.id)}
        >
          Load earlier messages
        </button>
      ) : null}
      {messageError ? <div className="phone-error">{messageError}</div> : null}
      <div className="phone-thread" ref={threadRef}>
        {loadingMessages && messages.length === 0 ? (
          <div className="phone-empty">Loading messages…</div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`phone-message ${msg.isFromMe ? 'from-me' : 'from-them'}`}
            >
              {!msg.isFromMe && msg.partyName ? (
                <div className="phone-message-party">{msg.partyName}</div>
              ) : null}
              {msg.text ? <div className="phone-message-text">{msg.text}</div> : null}
              {msg.attachments?.map((att) => (
                <div key={att.attachmentId ?? att.fileName} className="phone-message-attachment">
                  {att.fileName ?? att.storagePath ?? 'Attachment'}
                </div>
              ))}
              <div className="phone-message-meta">{formatDate(msg.dateMs)}</div>
            </div>
          ))
        )}
      </div>
    </div>
  ) : (
    <div className="phone-empty">Select a conversation</div>
  );

  if (shellDrillIn) {
    return selectedChatId ? detailPane : listPane;
  }

  return (
    <PhoneMasterDetail
      detailOpen={!!selectedChatId}
      list={listPane}
      detail={detailPane}
    />
  );
}
