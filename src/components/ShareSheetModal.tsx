import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Columns2,
  Download,
  Flag,
  HelpCircle,
  Link2,
  MessageSquare,
  Plus,
  Repeat2,
  Send,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import { SHARE_FRIENDS } from '../data/seedData';
import {
  buildVideoShareData,
  copyTextToClipboard,
  triggerNativeShare,
} from '../lib/shareUtils';
import { User, VideoPost } from '../types';
import { UserAvatar } from './UserAvatar';

export interface ShareFriendTarget {
  id: string;
  name: string;
  handle: string;
  avatar: string;
}

interface ShareSheetModalProps {
  video: VideoPost;
  creator: User;
  currentUser: User;
  users: User[];
  onClose: () => void;
  onSendToFriend: (video: VideoPost, friend: ShareFriendTarget) => void;
  onRepost: (video: VideoPost) => void;
  onTrackExternalShare: (videoId: string, channelLabel: string) => void;
  onReport: (video: VideoPost) => void;
  onDownload: (video: VideoPost) => void;
  onAddToStory: (video: VideoPost) => void;
  onDuet: (video: VideoPost) => void;
}

const WhatsAppSvg: React.FC<{ isBusiness?: boolean }> = ({ isBusiness = false }) => (
  <svg viewBox="0 0 24 24" className="h-6 w-6 fill-current" aria-hidden="true">
    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm0 18.14c-1.48 0-2.93-.4-4.2-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.23 8.23 0 0 1-1.26-4.37c0-4.54 3.7-8.24 8.25-8.24 4.54 0 8.24 3.7 8.24 8.24 0 4.54-3.7 8.23-8.24 8.23z" />
    {isBusiness ? (
      <text
        x="12"
        y="15.2"
        textAnchor="middle"
        fontSize="8.8"
        fontWeight="800"
        fill="currentColor"
        fontFamily="system-ui, sans-serif"
      >
        B
      </text>
    ) : (
      <path d="M16.57 14.3c-.25-.12-1.47-.72-1.7-.8-.23-.09-.4-.13-.56.12-.17.25-.64.8-.79.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.24-1.47-1.39-1.72-.14-.25-.02-.38.11-.51.11-.11.25-.29.37-.43.13-.15.17-.25.25-.42.08-.17.04-.31-.02-.44-.06-.12-.56-1.35-.77-1.85-.2-.49-.41-.42-.56-.43h-.48c-.17 0-.44.06-.67.31s-.88.86-.88 2.1.9 2.43 1.03 2.6c.13.17 1.78 2.71 4.3 3.8.6.26 1.07.41 1.44.53.6.19 1.15.16 1.58.1.48-.07 1.47-.6 1.68-1.18.21-.58.21-1.08.15-1.18-.07-.11-.23-.17-.48-.29z" />
    )}
  </svg>
);

const SnapchatSvg: React.FC = () => (
  <svg viewBox="0 0 24 24" className="h-6 w-6 fill-current" aria-hidden="true">
    <path d="M12 3.2c-3.1 0-5.1 2.1-5.1 5.3v1.5c-.6.2-1.2.1-1.6.4-.3.2-.4.7 0 1 .5.4 1.3.4 1.5.9-.3 1.5-1.4 2.7-3 3.3-.4.2-.6.6-.4 1 .2.5.8.7 1.5.8.5.1.8.4 1 1 .2.5.6.6 1.1.5.9-.2 1.7-.1 2.7.5.7.4 1.5.6 2.3.6s1.6-.2 2.3-.6c1-.6 1.8-.7 2.7-.5.5.1.9 0 1.1-.5.2-.6.5-.9 1-1 .7-.1 1.3-.3 1.5-.8.2-.4 0-.8-.4-1-1.6-.6-2.7-1.8-3-3.3.2-.5 1-.5 1.5-.9.4-.3.3-.8 0-1-.4-.3-1-.2-1.6-.4V8.5c0-3.2-2-5.3-5.1-5.3z" />
  </svg>
);

const FacebookSvg: React.FC = () => (
  <svg viewBox="0 0 24 24" className="h-6 w-6 fill-current" aria-hidden="true">
    <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.33-.04-1.56-.14-2.86-.14-2.72 0-4.64 1.66-4.64 4.7v2.8H7v4h3V22h4v-8.5z" />
  </svg>
);

const InstagramSvg: React.FC = () => (
  <svg viewBox="0 0 24 24" className="h-6 w-6 stroke-current fill-none" strokeWidth="2" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="5" />
    <circle cx="12" cy="12" r="4" />
    <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
  </svg>
);

const XLogoSvg: React.FC = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden="true">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

export const ShareSheetModal: React.FC<ShareSheetModalProps> = ({
  video,
  creator,
  currentUser,
  users,
  onClose,
  onSendToFriend,
  onRepost,
  onTrackExternalShare,
  onReport,
  onDownload,
  onAddToStory,
  onDuet,
}) => {
  const [sentFriendIds, setSentFriendIds] = useState<Record<string, boolean>>({});
  const [copiedLink, setCopiedLink] = useState(false);
  const [showWhyPost, setShowWhyPost] = useState(false);

  const isReposted = Boolean(video.repostedByIds?.includes(currentUser.id));

  // Combine followed/app friends and suggested TikTok-style friends cleanly
  const friendList = useMemo<ShareFriendTarget[]>(() => {
    const followedSet = new Set(currentUser.followingIds);
    const appFriends = users
      .filter((u) => u.id !== currentUser.id)
      .sort((a, b) => Number(followedSet.has(b.id)) - Number(followedSet.has(a.id)))
      .map((u) => ({
        id: u.id,
        name: u.name,
        handle: u.handle,
        avatar: u.avatar,
      }));

    const seenNames = new Set(appFriends.map((f) => f.name.toLowerCase()));
    const merged: ShareFriendTarget[] = [...SHARE_FRIENDS];
    for (const f of appFriends) {
      if (!seenNames.has(f.name.toLowerCase()) || !merged.some((m) => m.id === f.id)) {
        if (!merged.some((m) => m.id === f.id)) {
          merged.push(f);
        }
      }
    }
    return merged;
  }, [currentUser.followingIds, currentUser.id, users]);

  const shareData = buildVideoShareData(video, creator);
  const videoUrl = shareData.url;
  const shareCaption = `${shareData.title} — Watch on SPARK`;
  const shareFullText = shareData.text;

  const handleCopyLink = async () => {
    await copyTextToClipboard(videoUrl);
    setCopiedLink(true);
    onTrackExternalShare(video.id, 'Link copied to clipboard!');
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleFriendTap = (friend: ShareFriendTarget) => {
    setSentFriendIds((prev) => ({ ...prev, [friend.id]: true }));
    onSendToFriend(video, friend);
  };

  const handleNativePhoneShare = async (channelName = 'Phone Share') => {
    const outcome = await triggerNativeShare(video, creator);
    if (outcome === 'shared') {
      onTrackExternalShare(video.id, `Shared via ${channelName}!`);
      return true;
    }
    if (outcome === 'cancelled') {
      return true;
    }
    await copyTextToClipboard(shareFullText);
    onTrackExternalShare(video.id, `Link copied for ${channelName}!`);
    return false;
  };

  const whyReasons = [
    video.isBoosted
      ? 'This creator boosted this video to reach more viewers across SPARK.'
      : `Trending in ${video.category} across ${creator.country} on SPARK.`,
    (Array.isArray(currentUser.followingIds) ? currentUser.followingIds : []).includes(creator.id)
      ? `You follow ${creator.name} (${creator.handle}).`
      : `Discover creators in ${video.category} similar to videos you liked.`,
    `Audio: "${video.soundName}"`,
  ];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-end justify-center"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Send to"
        className="w-full max-w-lg rounded-t-3xl bg-white text-zinc-900 shadow-2xl animate-slide-up pb-5 overflow-hidden"
      >
        {/* Top Drag Pill */}
        <div className="pt-2.5 pb-1 flex justify-center">
          <div className="h-1 w-10 rounded-full bg-zinc-300" />
        </div>

        {/* Sheet Header */}
        <div className="relative flex items-center justify-center px-4 py-2 border-b border-zinc-100">
          {showWhyPost ? (
            <button
              type="button"
              onClick={() => setShowWhyPost(false)}
              aria-label="Back to Share options"
              className="absolute left-3 min-h-[40px] min-w-[40px] rounded-full hover:bg-zinc-100 flex items-center justify-center text-zinc-700"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : null}

          <h3 className="font-display text-[15px] font-extrabold text-zinc-900">
            {showWhyPost ? 'Why this post' : 'Send to'}
          </h3>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close share sheet"
            className="absolute right-3 min-h-[40px] min-w-[40px] rounded-full hover:bg-zinc-100 flex items-center justify-center text-zinc-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {showWhyPost ? (
          <div className="p-5 space-y-4">
            <div className="flex items-center gap-3">
              <UserAvatar
                src={creator.avatar}
                name={creator.name}
                email={creator.email}
                className="h-11 w-11 rounded-full object-cover border border-zinc-200"
              />
              <div className="min-w-0">
                <p className="text-sm font-bold text-zinc-900 truncate">{creator.name}</p>
                <p className="text-xs text-zinc-500 truncate">
                  {creator.handle} · {video.category}
                </p>
              </div>
            </div>

            <div className="space-y-2.5 bg-zinc-50 rounded-2xl p-4 border border-zinc-200">
              {whyReasons.map((reason) => (
                <div key={reason} className="flex items-start gap-2.5 text-xs text-zinc-700">
                  <Sparkles className="h-4 w-4 text-[#7C3AED] shrink-0 mt-0.5" />
                  <span>{reason}</span>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowWhyPost(false)}
              className="w-full min-h-[44px] rounded-xl bg-zinc-900 text-white text-xs font-bold"
            >
              Got it
            </button>
          </div>
        ) : (
          <div>
            {/* 1. TOP ROW - SEND TO FRIENDS */}
            <div className="flex items-start gap-3 overflow-x-auto no-scrollbar px-4 pt-3.5 pb-3">
              {friendList.map((friend) => {
                const isSent = Boolean(sentFriendIds[friend.id]);
                return (
                  <button
                    key={friend.id}
                    type="button"
                    onClick={() => handleFriendTap(friend)}
                    className="shrink-0 w-[68px] flex flex-col items-center gap-1.5 group focus-visible:outline-none"
                  >
                    <div className="relative h-14 w-14">
                      <UserAvatar
                        src={friend.avatar}
                        name={friend.name}
                        className={`h-14 w-14 rounded-full object-cover border-2 transition-all ${
                          isSent
                            ? 'border-emerald-500 opacity-85'
                            : 'border-zinc-200 group-hover:border-[#7C3AED]'
                        }`}
                      />
                      {isSent && (
                        <span className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-emerald-500 border-2 border-white flex items-center justify-center text-white shadow">
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[11px] leading-tight text-center w-full truncate ${
                        isSent ? 'font-bold text-emerald-600' : 'font-medium text-zinc-700'
                      }`}
                    >
                      {isSent ? 'Sent' : friend.name}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* 2. SECOND ROW - SHARE OPTIONS */}
            <div className="border-t border-zinc-100 flex items-start gap-3.5 overflow-x-auto no-scrollbar px-4 py-3.5">
              {/* Native Phone Share Sheet */}
              <button
                type="button"
                onClick={() => {
                  void handleNativePhoneShare('Phone Share');
                }}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-[#7C3AED] text-white flex items-center justify-center shadow-sm transition-transform active:scale-95">
                  <Share2 className="h-5 w-5" />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  Share to
                </span>
              </button>

              {/* Copy link (Blue icon) */}
              <button
                type="button"
                onClick={() => {
                  void handleCopyLink();
                }}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-sky-500 text-white flex items-center justify-center shadow-sm transition-transform active:scale-95">
                  {copiedLink ? <Check className="h-6 w-6" /> : <Link2 className="h-6 w-6" />}
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  {copiedLink ? 'Copied' : 'Copy Link'}
                </span>
              </button>

              {/* WhatsApp */}
              <a
                href={`https://api.whatsapp.com/send?text=${encodeURIComponent(shareFullText)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onTrackExternalShare(video.id, 'Opening WhatsApp...')}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-[#25D366] text-white flex items-center justify-center shadow-sm transition-transform active:scale-95">
                  <WhatsAppSvg />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  WhatsApp
                </span>
              </a>

              {/* WhatsApp Business (Green icon) */}
              <a
                href={`https://wa.me/?text=${encodeURIComponent(shareFullText)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onTrackExternalShare(video.id, 'Opening WhatsApp Business...')}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-sm transition-transform active:scale-95">
                  <WhatsAppSvg isBusiness />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  WA Business
                </span>
              </a>

              {/* Facebook */}
              <a
                href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(videoUrl)}&quote=${encodeURIComponent(shareCaption)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onTrackExternalShare(video.id, 'Opening Facebook...')}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-[#1877F2] text-white flex items-center justify-center shadow-sm transition-transform active:scale-95">
                  <FacebookSvg />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  Facebook
                </span>
              </a>

              {/* Instagram */}
              <a
                href="https://www.instagram.com/"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  void copyTextToClipboard(shareFullText);
                  onTrackExternalShare(video.id, 'Link copied — opening Instagram!');
                }}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white flex items-center justify-center shadow-sm transition-transform active:scale-95">
                  <InstagramSvg />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  Instagram
                </span>
              </a>

              {/* Telegram */}
              <a
                href={`https://t.me/share/url?url=${encodeURIComponent(videoUrl)}&text=${encodeURIComponent(`${shareData.title}\nWatch on SPARK`)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onTrackExternalShare(video.id, 'Opening Telegram...')}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-[#229ED9] text-white flex items-center justify-center shadow-sm transition-transform active:scale-95">
                  <Send className="h-5 w-5 -translate-x-0.5" />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  Telegram
                </span>
              </a>

              {/* SMS / Message */}
              <a
                href={`sms:?&body=${encodeURIComponent(shareFullText)}`}
                onClick={() => onTrackExternalShare(video.id, 'Opening Messages...')}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-rose-500 text-white flex items-center justify-center shadow-sm transition-transform active:scale-95">
                  <MessageSquare className="h-5 w-5 fill-white" />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  SMS
                </span>
              </a>

              {/* X */}
              <a
                href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareCaption)}&url=${encodeURIComponent(videoUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onTrackExternalShare(video.id, 'Opening X...')}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-black text-white flex items-center justify-center shadow-sm transition-transform active:scale-95">
                  <XLogoSvg />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  X
                </span>
              </a>

              {/* Snapchat */}
              <a
                href={`https://www.snapchat.com/scan?attachmentUrl=${encodeURIComponent(videoUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onTrackExternalShare(video.id, 'Opening Snapchat...')}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-[#FFFC00] text-black flex items-center justify-center shadow-sm border border-zinc-200 transition-transform active:scale-95">
                  <SnapchatSvg />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  Snapchat
                </span>
              </a>

              {/* Repost (Yellow icon) */}
              <button
                type="button"
                onClick={() => onRepost(video)}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div
                  className={`h-12 w-12 rounded-full flex items-center justify-center shadow-sm transition-transform active:scale-95 ${
                    isReposted
                      ? 'bg-amber-500 text-white ring-2 ring-amber-300'
                      : 'bg-amber-400 text-zinc-950'
                  }`}
                >
                  <Repeat2 className="h-6 w-6" />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  {isReposted ? 'Reposted' : 'Repost'}
                </span>
              </button>
            </div>

            {/* 3. THIRD ROW - MORE ACTIONS */}
            <div className="border-t border-zinc-100 flex items-start gap-3.5 overflow-x-auto no-scrollbar px-4 pt-3.5 pb-2">
              {/* Report */}
              <button
                type="button"
                onClick={() => onReport(video)}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-800 flex items-center justify-center transition-colors">
                  <Flag className="h-5 w-5" />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  Report
                </span>
              </button>

              {/* Save video */}
              <button
                type="button"
                onClick={() => onDownload(video)}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-800 flex items-center justify-center transition-colors">
                  <Download className="h-5 w-5" />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  Save video
                </span>
              </button>

              {/* Add to Story */}
              <button
                type="button"
                onClick={() => onAddToStory(video)}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-800 flex items-center justify-center transition-colors">
                  <Plus className="h-5 w-5" />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  Add to Story
                </span>
              </button>

              {/* Why this post */}
              <button
                type="button"
                onClick={() => setShowWhyPost(true)}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-800 flex items-center justify-center transition-colors">
                  <HelpCircle className="h-5 w-5" />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  Why this post
                </span>
              </button>

              {/* Duet */}
              <button
                type="button"
                onClick={() => onDuet(video)}
                className="shrink-0 w-[62px] flex flex-col items-center gap-1.5"
              >
                <div className="h-12 w-12 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-800 flex items-center justify-center transition-colors">
                  <Columns2 className="h-5 w-5" />
                </div>
                <span className="text-[11px] font-medium text-zinc-700 text-center leading-tight">
                  Duet
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
