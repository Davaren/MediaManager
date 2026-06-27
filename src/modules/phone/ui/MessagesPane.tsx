import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../api';
import { formatDate } from '../../../format';
import { thumbUrl } from '../../../mediaUrls';
import type { PhoneCategory, PhoneChatSummary, PhoneMessage, ManagedLocation } from '../../../shared/types';
import ConversationMediaPane from './ConversationMediaPane';
import type { CameraRollMediaActions } from './CameraRollPane';
import { collectConversationMedia } from '../../../shared/messageAttachments';
import NavBackButton from '../../../components/ui/NavBackButton';
import VirtualList from '../../../components/ui/VirtualList';
import PhoneSearchField, { PhonePaneMeta } from './primitives/PhoneSearchField';
import PhoneListRow from './primitives/PhoneListRow';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';

type ConversationTab = 'messages' | 'media';

interface Props {
  location: ManagedLocation;
  initialChatId?: number;
  highlightMessageId?: number;
  onOpenPhoto?: (photoId: string) => void;
  mediaActions?: CameraRollMediaActions;
  unavailableReason?: string;
  shellDrillIn?: boolean;
  onOpenChat?: (chatId: number, title: string) => void;
}

export default function MessagesPane({
  location,
  initialChatId,
  highlightMessageId,
  onOpenPhoto,
  mediaActions,
  unavailableReason,
  shellDrillIn = false,
  onOpenChat,
}: Props) {
  const [chats, setChats] = useState<PhoneChatSummary[]>([]);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const [loadingChats, setLoadingChats] = useState(true);
  const [chatError, setChatError] = useState<string | null>(null);
  const [selectedChatId, setSelectedChatId] = useState<number | null>(initialChatId ?? null);
  const [activeTab, setActiveTab] = useState<ConversationTab>('messages');
  const [messages, setMessages] = useState<PhoneMessage[]>([]);
  const [allMessages, setAllMessages] = useState<PhoneMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingAllMessages, setLoadingAllMessages] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [allMessagesError, setAllMessagesError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const highlightRef = useRef<HTMLDivElement | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const scrollRestoreRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const shouldScrollToBottomRef = useRef(false);
  const allMessagesGenerationRef = useRef(0);

  useEffect(() => {
    setSelectedChatId(initialChatId ?? null);
  }, [initialChatId]);

  useEffect(() => {
    if (initialChatId == null || !shellDrillIn || !onOpenChat) return;
    const chat = chats.find((c) => c.id === initialChatId);
    if (chat) {
      onOpenChat(chat.id, chat.title || 'Conversation');
    }
  }, [initialChatId, shellDrillIn, onOpenChat, chats]);

  const loadChats = useCallback(async () => {
    setLoadingChats(true);
    try {
      const result = await api.getPhoneChats(location.id, debouncedSearch || undefined);
      setChats(result);
      setChatError(null);
    } catch (e) {
      setChats([]);
      setChatError(e instanceof Error ? e.message : 'Failed to load conversations');
    } finally {
      setLoadingChats(false);
    }
  }, [location.id, debouncedSearch]);

  const loadMessages = useCallback(
    async (chatId: number, beforeId?: number) => {
      if (beforeId && threadRef.current) {
        const el = threadRef.current;
        scrollRestoreRef.current = { scrollHeight: el.scrollHeight, scrollTop: el.scrollTop };
      } else {
        scrollRestoreRef.current = null;
        shouldScrollToBottomRef.current = !highlightMessageId;
      }
      setLoading(true);
      try {
        const result = await api.getPhoneMessages(location.id, {
          chatId,
          beforeId,
          limit: 50,
          highlightMessageId,
        });
        setMessages((prev) => (beforeId ? [...result.messages, ...prev] : result.messages));
        setHasMore(result.hasMore);
        setMessageError(null);
      } catch (e) {
        const errMsg = e instanceof Error ? e.message : 'Failed to load messages';
        if (!beforeId) setMessages([]);
        setMessageError(errMsg);
      } finally {
        setLoading(false);
      }
    },
    [location.id, highlightMessageId],
  );

  const loadAllMessages = useCallback(
    async (chatId: number) => {
      const generation = ++allMessagesGenerationRef.current;
      setLoadingAllMessages(true);
      setAllMessagesError(null);
      try {
        let beforeId: number | undefined;
        let hasMorePages = true;

        while (hasMorePages) {
          if (allMessagesGenerationRef.current !== generation) return;
          const result = await api.getPhoneMessages(location.id, {
            chatId,
            beforeId,
            limit: 300,
          });
          if (allMessagesGenerationRef.current !== generation) return;
          setAllMessages((prev) => [...result.messages, ...prev]);
          hasMorePages = result.hasMore;
          beforeId = result.messages[0]?.id;
          if (hasMorePages && beforeId === undefined) break;
        }
      } catch (e) {
        if (allMessagesGenerationRef.current !== generation) return;
        setAllMessages([]);
        setAllMessagesError(e instanceof Error ? e.message : 'Failed to load media');
      } finally {
        if (allMessagesGenerationRef.current === generation) {
          setLoadingAllMessages(false);
        }
      }
    },
    [location.id],
  );

  useEffect(() => {
    if (unavailableReason) {
      setLoadingChats(false);
      setChats([]);
      setChatError(unavailableReason);
      return;
    }
    void loadChats();
  }, [loadChats, unavailableReason]);

  useEffect(() => {
    if (initialChatId !== undefined) setSelectedChatId(initialChatId);
  }, [initialChatId]);

  useEffect(() => {
    if (selectedChatId === null) return;
    allMessagesGenerationRef.current++;
    setActiveTab('messages');
    setAllMessages([]);
    setAllMessagesError(null);
    void loadMessages(selectedChatId);
  }, [selectedChatId, loadMessages]);

  useEffect(() => {
    if (selectedChatId === null || activeTab !== 'media') return;
    if (allMessages.length > 0 || loadingAllMessages) return;
    void loadAllMessages(selectedChatId);
  }, [selectedChatId, activeTab, allMessages.length, loadingAllMessages, loadAllMessages]);

  useEffect(() => {
    if (loading) return;
    const el = threadRef.current;
    if (!el || messages.length === 0) return;

    if (highlightMessageId && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const restore = scrollRestoreRef.current;
    if (restore) {
      el.scrollTop = restore.scrollTop + (el.scrollHeight - restore.scrollHeight);
      scrollRestoreRef.current = null;
      return;
    }

    if (shouldScrollToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      shouldScrollToBottomRef.current = false;
    }
  }, [messages, loading, highlightMessageId]);

  const handleThreadScroll = useCallback(() => {
    const el = threadRef.current;
    if (!el || loading || !hasMore || selectedChatId === null) return;
    if (el.scrollTop < 80) {
      void loadMessages(selectedChatId, messages[0]?.id);
    }
  }, [loading, hasMore, selectedChatId, messages, loadMessages]);

  const conversationMedia = useMemo(
    () => collectConversationMedia(allMessages.length > 0 ? allMessages : messages),
    [allMessages, messages],
  );

  const conversationPhotoIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of conversationMedia) {
      if (item.photoId) ids.add(item.photoId);
    }
    return [...ids];
  }, [conversationMedia]);

  if (selectedChatId === null) {
    return (
      <div className="phone-pane phone-messages">
        <div className="phone-pane-toolbar">
          <PhoneSearchField
            value={search}
            onChange={setSearch}
            placeholder="Search messages…"
            aria-label="Search messages"
          />
          {!loadingChats && !chatError && chats.length > 0 && (
            <PhonePaneMeta>{chats.length.toLocaleString()} conversations</PhonePaneMeta>
          )}
        </div>
        <div className="phone-list">
          {loadingChats && <div className="phone-pane-loading">Loading conversations…</div>}
          {chatError && <div className="phone-error">{chatError}</div>}
          {!loadingChats && !chatError && chats.length === 0 && (
            <div className="phone-empty">No conversations found.</div>
          )}
          {!loadingChats && !chatError && chats.length > 0 && (
            <VirtualList
              className="phone-list"
              items={chats}
              estimateSize={72}
              getKey={(chat) => chat.id}
              renderItem={(chat) => (
                <PhoneListRow
                  title={chat.title}
                  preview={chat.preview}
                  meta={chat.lastMessageAt ? formatDate(chat.lastMessageAt) : undefined}
                  onClick={() => {
                    const title = chat.title || 'Conversation';
                    if (shellDrillIn && onOpenChat) {
                      onOpenChat(chat.id, title);
                    } else {
                      setSelectedChatId(chat.id);
                    }
                  }}
                />
              )}
            />
          )}
        </div>
      </div>
    );
  }

  const chatTitle = (() => {
    const fromList = chats.find((c) => c.id === selectedChatId)?.title;
    if (fromList && fromList !== 'Unknown') return fromList;
    const incoming = messages.find((m) => !m.isFromMe && (m.partyName || m.handle));
    return incoming?.partyName ?? incoming?.handle ?? fromList ?? 'Conversation';
  })();

  const mediaTabLabel =
    conversationMedia.length > 0
      ? `Media (${conversationMedia.length}${loadingAllMessages ? '+' : ''})`
      : 'Media';

  return (
    <div className="phone-pane phone-messages">
      <div className="phone-pane-toolbar">
        {!shellDrillIn && selectedChatId != null ? (
          <NavBackButton onClick={() => setSelectedChatId(null)} label="Back to conversations" />
        ) : null}
        <span className="phone-thread-title">{chatTitle}</span>
      </div>
      <div className="phone-thread-tabs" role="tablist" aria-label="Conversation view">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'messages'}
          className={activeTab === 'messages' ? 'active' : ''}
          onClick={() => setActiveTab('messages')}
        >
          Messages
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
      {activeTab === 'messages' ? (
        <div className="phone-thread" ref={threadRef} onScroll={handleThreadScroll}>
          {hasMore && (
            <button
              type="button"
              className="button-secondary phone-load-more"
              disabled={loading}
              onClick={() => void loadMessages(selectedChatId, messages[0]?.id)}
            >
              {loading ? 'Loading…' : 'Load earlier messages'}
            </button>
          )}
          {messageError && <div className="phone-error">{messageError}</div>}
          {messages.map((msg) => (
            <div
              key={msg.id}
              ref={msg.id === highlightMessageId ? highlightRef : undefined}
              className={`phone-bubble ${msg.isFromMe ? 'from-me' : 'from-them'}${msg.id === highlightMessageId ? ' highlighted' : ''}`}
            >
              {!msg.isFromMe && (msg.partyName ?? msg.handle) && (
                <div className="phone-bubble-handle">{msg.partyName ?? msg.handle}</div>
              )}
              {msg.text && <div className="phone-bubble-text">{msg.text}</div>}
              {msg.attachments?.map((att, i) =>
                att.photoId ? (
                  onOpenPhoto ? (
                    <button
                      key={i}
                      type="button"
                      className="phone-attachment-thumb"
                      onClick={() => onOpenPhoto(att.photoId!)}
                    >
                      <img src={thumbUrl(att.photoId)} alt={att.fileName ?? 'Attachment'} />
                    </button>
                  ) : (
                    <div key={i} className="phone-attachment-thumb">
                      <img src={thumbUrl(att.photoId)} alt={att.fileName ?? 'Attachment'} />
                    </div>
                  )
                ) : att.fileName ? (
                  <div key={i} className="phone-attachment-name">
                    {att.fileName}
                  </div>
                ) : null,
              )}
              <div className="phone-bubble-date">{formatDate(msg.dateMs)}</div>
            </div>
          ))}
          {messages.length === 0 && !loading && !messageError && (
            <div className="phone-empty">No messages in this thread.</div>
          )}
        </div>
      ) : mediaActions ? (
        <div className="phone-conversation-tab">
          <ConversationMediaPane
            location={location}
            photoIds={conversationPhotoIds}
            loadingPhotoIds={loadingAllMessages}
            error={allMessagesError}
            actions={mediaActions}
          />
        </div>
      ) : (
        <div className="phone-empty">Media browser is unavailable.</div>
      )}
    </div>
  );
}

export function isMessagesCategory(category: PhoneCategory): boolean {
  return category === 'messages';
}
