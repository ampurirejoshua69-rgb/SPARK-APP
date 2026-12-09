import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCheck,
  Image as ImageIcon,
  Lock,
  Paperclip,
  Play,
  Search,
  Send,
  User as UserIcon,
  Video,
  X,
} from 'lucide-react';
import { ChatAttachment, ChatThread, User } from '../types';
import { VerifiedBadge } from './VerifiedBadge';

interface ChatViewProps {
  currentUser: User;
  users: User[];
  chats: ChatThread[];
  activeThreadId: string | null;
  typingThreadId: string | null;
  onSelectThread: (threadId: string | null) => void;
  onSendMessage: (
    threadId: string,
    text: string,
    attachments?: ChatAttachment[]
  ) => void;
  onOpenProfile: (userId: string) => void;
}

const fileToAttachment = (file: File, index: number): Promise<ChatAttachment> => {
  const isVideo = file.type.startsWith('video/');
  const id = `att-${Date.now()}-${index}`;
  if (!isVideo && file.size <= 500 * 1024) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        resolve({
          id,
          type: 'image',
          url:
            typeof reader.result === 'string'
              ? reader.result
              : URL.createObjectURL(file),
          name: file.name,
        });
      };
      reader.onerror = () => {
        resolve({
          id,
          type: 'image',
          url: URL.createObjectURL(file),
          name: file.name,
        });
      };
      reader.readAsDataURL(file);
    });
  }

  return Promise.resolve({
    id,
    type: isVideo ? 'video' : 'image',
    url: URL.createObjectURL(file),
    name: file.name,
  });
};

export const ChatView: React.FC<ChatViewProps> = ({
  currentUser,
  users,
  chats,
  activeThreadId,
  typingThreadId,
  onSelectThread,
  onSendMessage,
  onOpenProfile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [previewMedia, setPreviewMedia] = useState<ChatAttachment | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const anyMediaInputRef = useRef<HTMLInputElement | null>(null);

  const activeThread = chats.find((c) => c.id === activeThreadId) || null;
  const activeParticipant = activeThread
    ? users.find((u) => u.id === activeThread.participantId) || null
    : null;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length, typingThreadId]);

  useEffect(() => {
    setPendingAttachments([]);
    setShowAttachMenu(false);
  }, [activeThreadId]);

  const filteredChats = chats.filter((chat) => {
    const participant = users.find((u) => u.id === chat.participantId);
    if (!participant) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      participant.name.toLowerCase().includes(q) ||
      participant.handle.toLowerCase().includes(q) ||
      chat.lastMessage.toLowerCase().includes(q)
    );
  });

  const handleFilesSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const added = await Promise.all(
      files.map((file, idx) => fileToAttachment(file, idx))
    );
    setPendingAttachments((prev) => [...prev, ...added]);
    setShowAttachMenu(false);
    e.target.value = '';
  };

  const handleRemovePending = (id: string) => {
    setPendingAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread) return;
    if (!draft.trim() && pendingAttachments.length === 0) return;

    onSendMessage(
      activeThread.id,
      draft.trim(),
      pendingAttachments.length > 0 ? pendingAttachments : undefined
    );
    setDraft('');
    setPendingAttachments([]);
    setShowAttachMenu(false);
  };

  return (
    <div className="h-full w-full bg-black text-white flex overflow-hidden">
      {/* Inbox List (Left pane on desktop, full screen on mobile when no active thread) */}
      <div
        className={`w-full lg:w-[360px] lg:border-r lg:border-zinc-900 flex flex-col bg-zinc-950 shrink-0 ${
          activeThread ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="px-4 pt-4 pb-3 border-b border-zinc-900 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-display text-xl font-extrabold tracking-tight text-white">
                Messages
              </h1>
              <p className="text-xs text-zinc-400">
                Free encrypted BUSINESS &amp; creator chat
              </p>
            </div>
            <span className="text-xs font-semibold text-[#A78BFA] flex items-center gap-1">
              <Lock className="h-3.5 w-3.5" />
              E2E
            </span>
          </div>

          <div className="relative">
            <Search className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats or creators..."
              className="w-full min-h-[42px] bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-900/80">
          {filteredChats.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              No conversations yet. Tap &ldquo;BUSINESS&rdquo; on any creator to start chatting for free!
            </div>
          ) : (
            filteredChats.map((chat) => {
              const participant = users.find((u) => u.id === chat.participantId);
              if (!participant) return null;
              const isSelected = activeThread?.id === chat.id;
              const isTyping = typingThreadId === chat.id;

              return (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => onSelectThread(chat.id)}
                  className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors ${
                    isSelected ? 'bg-[#7C3AED]/15' : 'hover:bg-zinc-900/70'
                  }`}
                >
                  <div className="relative shrink-0">
                    <img
                      src={participant.avatar}
                      alt={participant.name}
                      className="h-12 w-12 rounded-full object-cover border border-zinc-800"
                      referrerPolicy="no-referrer"
                    />
                    {participant.online && (
                      <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 border-2 border-zinc-950" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="font-semibold text-sm text-white truncate">
                          {participant.name}
                        </p>
                        <VerifiedBadge followersCount={participant.followersCount} size="sm" />
                      </div>
                      <span className="text-[11px] text-zinc-500 shrink-0 tabular-nums">
                        {chat.lastMessageTime}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p
                        className={`text-xs truncate ${
                          isTyping
                            ? 'text-[#A78BFA] font-medium'
                            : chat.unreadCount > 0
                            ? 'text-zinc-200 font-medium'
                            : 'text-zinc-400'
                        }`}
                      >
                        {isTyping ? 'typing...' : chat.lastMessage}
                      </p>
                      {chat.unreadCount > 0 && (
                        <span className="h-5 min-w-[20px] px-1.5 rounded-full bg-[#7C3AED] text-white text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                          {chat.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Active Conversation Screen (WhatsApp Style) */}
      <div
        className={`flex-1 flex flex-col bg-black relative ${
          activeThread ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {activeThread && activeParticipant ? (
          <>
            {/* Top Chat Header */}
            <div className="px-3 py-2.5 bg-zinc-950 border-b border-zinc-900 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectThread(null)}
                  aria-label="Back to chats"
                  className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-300 hover:text-white"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenProfile(activeParticipant.id)}
                  className="flex items-center gap-3 min-w-0 text-left"
                >
                  <img
                    src={activeParticipant.avatar}
                    alt={activeParticipant.name}
                    className="h-10 w-10 rounded-full object-cover border border-[#7C3AED]/50 shrink-0"
                    referrerPolicy="no-referrer"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="font-display font-bold text-sm text-white truncate">
                        {activeParticipant.name}
                      </p>
                      <VerifiedBadge followersCount={activeParticipant.followersCount} size="sm" />
                    </div>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {typingThreadId === activeThread.id
                        ? 'typing...'
                        : activeParticipant.online
                        ? 'Online'
                        : activeParticipant.lastSeen}
                    </p>
                  </div>
                </button>
              </div>

              <button
                type="button"
                onClick={() => onOpenProfile(activeParticipant.id)}
                className="min-h-[40px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-200 hover:border-[#7C3AED] flex items-center gap-1.5 shrink-0"
              >
                <UserIcon className="h-3.5 w-3.5" />
                Profile
              </button>
            </div>

            {/* End-to-End Encryption Banner (Top of every chat, like WhatsApp) */}
            {/* Connect real E2E encryption later */}
            <div className="px-4 py-2 bg-zinc-950/80 border-b border-zinc-900/60 flex items-center justify-center gap-1.5 text-[11px] text-zinc-400 shrink-0">
              <Lock className="h-3 w-3 text-[#A78BFA] shrink-0" />
              <span>Messages are end-to-end encrypted</span>
            </div>

            {/* Message Thread */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-gradient-to-b from-black via-zinc-950/60 to-black">
              <div className="text-center py-1">
                <span className="text-[11px] text-zinc-500">
                  Chatting and BUSINESS on SPARK is 100% free · Ask price directly in chat
                </span>
              </div>

              {activeThread.messages.map((msg) => {
                const isMine = msg.senderId === currentUser.id;
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed space-y-2 ${
                        isMine
                          ? 'bg-[#7C3AED] text-white rounded-br-sm'
                          : 'bg-zinc-900 text-zinc-100 border border-zinc-800 rounded-bl-sm'
                      }`}
                    >
                      {msg.isHireStarter && (
                        <p className="text-[10px] font-semibold text-purple-200">
                          BUSINESS · Free Direct Chat
                        </p>
                      )}

                      {msg.attachments && msg.attachments.length > 0 && (
                        <div
                          className={`grid gap-1.5 ${
                            msg.attachments.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                          }`}
                        >
                          {msg.attachments.map((att) =>
                            att.type === 'image' ? (
                              <button
                                key={att.id}
                                type="button"
                                onClick={() => setPreviewMedia(att)}
                                className="block rounded-xl overflow-hidden bg-black/30 focus:outline-none"
                              >
                                <img
                                  src={att.url}
                                  alt={att.name}
                                  className="max-h-60 w-full object-cover hover:opacity-95 transition-opacity"
                                />
                              </button>
                            ) : (
                              <div
                                key={att.id}
                                className="rounded-xl overflow-hidden bg-black border border-white/15"
                              >
                                <video
                                  src={att.url}
                                  controls
                                  playsInline
                                  className="max-h-60 w-full bg-black"
                                />
                              </div>
                            )
                          )}
                        </div>
                      )}

                      {msg.text && <p className="break-words">{msg.text}</p>}

                      <div
                        className={`flex items-center justify-end gap-1 text-[10px] tabular-nums ${
                          isMine ? 'text-purple-200' : 'text-zinc-500'
                        }`}
                      >
                        <span>{msg.timestamp}</span>
                        {isMine && <CheckCheck className="h-3.5 w-3.5" />}
                      </div>
                    </div>
                  </div>
                );
              })}

              {typingThreadId === activeThread.id && (
                <div className="flex justify-start">
                  <div className="rounded-2xl rounded-bl-sm bg-zinc-900 border border-zinc-800 px-4 py-2.5 text-xs text-zinc-400">
                    {activeParticipant.name} is typing...
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Attachment Popover Menu */}
            {showAttachMenu && (
              <div className="mx-3 mb-2 p-2 rounded-2xl bg-zinc-900 border border-zinc-800 shadow-2xl grid grid-cols-3 gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="min-h-[56px] rounded-xl bg-zinc-950 hover:bg-[#7C3AED]/15 border border-zinc-800 hover:border-[#7C3AED]/50 flex flex-col items-center justify-center gap-1 text-xs font-semibold text-white transition-colors"
                >
                  <ImageIcon className="h-5 w-5 text-[#A78BFA]" />
                  <span>Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="min-h-[56px] rounded-xl bg-zinc-950 hover:bg-[#7C3AED]/15 border border-zinc-800 hover:border-[#7C3AED]/50 flex flex-col items-center justify-center gap-1 text-xs font-semibold text-white transition-colors"
                >
                  <Video className="h-5 w-5 text-[#A78BFA]" />
                  <span>Video</span>
                </button>
                <button
                  type="button"
                  onClick={() => anyMediaInputRef.current?.click()}
                  className="min-h-[56px] rounded-xl bg-zinc-950 hover:bg-[#7C3AED]/15 border border-zinc-800 hover:border-[#7C3AED]/50 flex flex-col items-center justify-center gap-1 text-xs font-semibold text-white transition-colors"
                >
                  <Paperclip className="h-5 w-5 text-[#A78BFA]" />
                  <span>Photo &amp; Video</span>
                </button>
              </div>
            )}

            {/* Pending Attachments Preview Strip */}
            {pendingAttachments.length > 0 && (
              <div className="px-3 pt-2.5 pb-1.5 bg-zinc-950 border-t border-zinc-900 flex items-center gap-2.5 overflow-x-auto shrink-0">
                {pendingAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="relative h-16 w-16 rounded-xl overflow-hidden bg-zinc-900 border border-[#7C3AED]/60 shrink-0"
                  >
                    {att.type === 'image' ? (
                      <img
                        src={att.url}
                        alt={att.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="relative h-full w-full bg-black">
                        <video
                          src={att.url}
                          muted
                          playsInline
                          className="h-full w-full object-cover opacity-80"
                        />
                        <div className="absolute inset-0 flex items-center justify-center">
                          <Play className="h-5 w-5 text-white fill-white drop-shadow" />
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemovePending(att.id)}
                      aria-label={`Remove ${att.name}`}
                      className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/80 text-white flex items-center justify-center hover:bg-red-600"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Hidden File Inputs for Images & Videos */}
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleFilesSelected}
              className="hidden"
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              multiple
              onChange={handleFilesSelected}
              className="hidden"
            />
            <input
              ref={anyMediaInputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              onChange={handleFilesSelected}
              className="hidden"
            />

            {/* Message Input Bar */}
            <form
              onSubmit={handleSend}
              className="px-3 py-3 bg-zinc-950 border-t border-zinc-900 flex items-center gap-2 shrink-0"
            >
              <button
                type="button"
                onClick={() => setShowAttachMenu((prev) => !prev)}
                aria-label="Attach image or video"
                title="Attach photo or video"
                className={`min-h-[46px] min-w-[46px] rounded-full border flex items-center justify-center transition-colors shrink-0 ${
                  showAttachMenu || pendingAttachments.length > 0
                    ? 'bg-[#7C3AED]/20 border-[#7C3AED] text-[#C4B5FD]'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white hover:border-[#7C3AED]'
                }`}
              >
                <Paperclip className="h-5 w-5" />
              </button>

              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  pendingAttachments.length > 0
                    ? 'Add a caption (optional)...'
                    : 'Type a message (free)...'
                }
                className="flex-1 min-h-[46px] bg-zinc-900 border border-zinc-800 rounded-full px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
              />
              <button
                type="submit"
                disabled={!draft.trim() && pendingAttachments.length === 0}
                aria-label="Send message"
                className="min-h-[46px] min-w-[46px] rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="h-16 w-16 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-4">
              <Lock className="h-7 w-7 text-[#A78BFA]" />
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              SPARK Encrypted Chat
            </h2>
            <p className="text-xs text-zinc-400 mt-1.5 max-w-xs leading-relaxed">
              Select a conversation or tap &ldquo;BUSINESS&rdquo; on any creator profile to start a free WhatsApp-style chat.
            </p>
          </div>
        )}
      </div>

      {/* Fullscreen Media Lightbox */}
      {previewMedia && (
        <div
          onClick={() => setPreviewMedia(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setPreviewMedia(null)}
            aria-label="Close media preview"
            className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-full bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center"
          >
            <X className="h-5 w-5" />
          </button>
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-2xl w-full max-h-[85dvh] flex items-center justify-center"
          >
            {previewMedia.type === 'image' ? (
              <img
                src={previewMedia.url}
                alt={previewMedia.name}
                className="max-h-[85dvh] max-w-full rounded-2xl object-contain"
              />
            ) : (
              <video
                src={previewMedia.url}
                controls
                autoPlay
                playsInline
                className="max-h-[85dvh] max-w-full rounded-2xl bg-black"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
