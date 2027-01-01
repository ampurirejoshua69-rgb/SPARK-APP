import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  Heart,
  Lock,
  MapPin,
  MessageCircle,
  Play,
  Plus,
  Radio,
  Share2,
  Star,
  UserX,
  X,
} from 'lucide-react';
import { getCountryFlag } from '../lib/currency';
import { getLiteImageUrl } from '../lib/liteMode';
import { getFilterClassName } from '../lib/soundPlayer';
import { BusinessEnquiry, ChatThread, CreatorReview, LiveStream, User, VideoPost } from '../types';
import { VerifiedBadge } from './VerifiedBadge';
import { UserAvatar } from './UserAvatar';

interface CreatorProfileModalProps {
  creator: User;
  currentUser: User;
  videos: VideoPost[];
  reviews: CreatorReview[];
  enquiries?: BusinessEnquiry[];
  chats?: ChatThread[];
  activeLive?: LiveStream;
  initialTab?: 'profile' | 'business';
  onClose: () => void;
  onHireMe: (creatorId: string) => void;
  onSendEnquiry?: (creatorId: string) => void;
  onOpenChat: (creatorId: string) => void;
  onToggleFollow: (creatorId: string) => void;
  onToggleBlockUser?: (creatorId: string) => void;
  onJoinLive: (liveId: string) => void;
  onAddReview: (creatorId: string, rating: number, comment: string) => void;
  onReportCreator?: (creatorId: string, reason: string) => void;
  onSelectVideo?: (videoId: string) => void;
  hasActiveStatus?: boolean;
  onOpenStatus?: (userId: string) => void;
  dataSaver?: boolean;
}

export const CreatorProfileModal: React.FC<CreatorProfileModalProps> = ({
  creator,
  currentUser,
  videos,
  reviews,
  enquiries = [],
  chats = [],
  activeLive,
  initialTab = 'profile',
  onClose,
  onHireMe,
  onSendEnquiry,
  onOpenChat,
  onToggleFollow,
  onToggleBlockUser,
  onJoinLive,
  onAddReview,
  onReportCreator,
  onSelectVideo,
  hasActiveStatus = false,
  onOpenStatus,
  dataSaver = false,
}) => {
  const [activeTab, setActiveTab] = useState<'profile' | 'business'>(initialTab);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [showReportPicker, setShowReportPicker] = useState(false);
  const [reportNotice, setReportNotice] = useState<string | null>(null);
  const [shareToast, setShareToast] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
    setLightboxIndex(null);
    setShowReportPicker(false);
  }, [creator.id, initialTab]);

  const isFollowing = (Array.isArray(currentUser.followingIds) ? currentUser.followingIds : []).includes(creator.id);
  const creatorSkills = Array.isArray(creator.skills) ? creator.skills : [];
  const isMe = currentUser.id === creator.id;
  const seenCreatorVidIds = new Set<string>();
  const creatorVideos = videos.filter((v) => {
    if (!v?.id || seenCreatorVidIds.has(v.id)) return false;
    seenCreatorVidIds.add(v.id);
    return v.creatorId === creator.id || v.repostedByIds?.includes(creator.id);
  });
  const creatorReviews = reviews.filter((r) => r.creatorId === creator.id);
  const businessPhotos = (creator.businessPhotos || []).slice(0, 10);
  const businessLocation = creator.businessLocation?.trim() || creator.country;
  const businessDescription =
    creator.businessDescription?.trim() || creator.bio;
  const creatorServices = creator.services || [];
  const countryFlag = creator.countryFlag || getCountryFlag(creator.country);
  const verifiedJobs = creator.verifiedJobsCount || 0;
  const hasRealReviews = verifiedJobs > 0 || creator.reviewsCount > 0;

  const hasCompletedJobWithCreator =
    enquiries.some(
      (e) =>
        e.creatorId === creator.id &&
        e.senderId === currentUser.id &&
        e.status === 'completed'
    ) ||
    chats.some(
      (c) =>
        c.participantId === creator.id &&
        c.messages.some((m) => m.bookingQuote?.status === 'Completed')
    );

  const handleShareProfile = async () => {
    const url = `${window.location.origin}/@${creator.handle.replace(/^@+/, '')}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${creator.name} on SPARK`,
          text: `Check out ${creator.name} (${creator.handle}) on SPARK`,
          url,
        });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
      }
      setShareToast('Profile link copied!');
    } catch {
      setShareToast('Profile link ready to share.');
    }
    setTimeout(() => setShareToast(null), 2200);
  };

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewText.trim() || !hasCompletedJobWithCreator) return;
    onAddReview(creator.id, reviewRating, reviewText.trim());
    setReviewText('');
    setReviewRating(5);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center lg:p-6">
      <div className="h-full w-full lg:max-w-xl lg:max-h-[90dvh] bg-zinc-950 lg:border lg:border-zinc-800 lg:rounded-3xl flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-900 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-300 hover:text-white hover:bg-zinc-900"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="text-center">
            <div className="flex items-center justify-center gap-1">
              <p className="font-display text-sm font-bold text-white">{creator.name}</p>
              <span className="text-xs">{countryFlag}</span>
              <VerifiedBadge
                followersCount={creator.followersCount}
                isVerified={creator.isVerified}
                badgeColor={creator.verificationBadgeColor}
                size="sm"
              />
            </div>
            <p className="text-xs text-zinc-400">{creator.handle}</p>
          </div>
          <div className="min-w-[44px] flex items-center justify-end gap-1.5">
            {activeLive && (
              <button
                type="button"
                onClick={() => onJoinLive(activeLive.id)}
                className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold flex items-center gap-1"
              >
                <Radio className="h-3.5 w-3.5 animate-pulse" />
                LIVE
              </button>
            )}
            <button
              type="button"
              onClick={handleShareProfile}
              aria-label="Share profile"
              className="min-h-[38px] min-w-[38px] rounded-xl bg-zinc-900 border border-zinc-800 hover:border-[#8000FF] flex items-center justify-center text-zinc-300 hover:text-white"
            >
              <Share2 className="h-4 w-4" />
            </button>
            {!isMe && onToggleBlockUser && (
              <button
                type="button"
                onClick={() => onToggleBlockUser(creator.id)}
                aria-label="Block user"
                title="Block user"
                className="min-h-[38px] min-w-[38px] rounded-xl bg-zinc-900 border border-zinc-800 hover:border-amber-500/40 flex items-center justify-center text-zinc-400 hover:text-amber-300"
              >
                <UserX className="h-4 w-4" />
              </button>
            )}
            {!isMe && onReportCreator && (
              <button
                type="button"
                onClick={() => setShowReportPicker((s) => !s)}
                aria-label="Report user"
                className="min-h-[38px] min-w-[38px] rounded-xl bg-zinc-900 border border-zinc-800 hover:border-red-500/40 flex items-center justify-center text-zinc-400 hover:text-red-300"
              >
                <Flag className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {(reportNotice || shareToast) && (
          <div className="px-5 py-2 bg-emerald-500/15 border-b border-emerald-500/30 text-xs text-emerald-300 text-center shrink-0">
            {reportNotice || shareToast}
          </div>
        )}

        {showReportPicker && onReportCreator && (
          <div className="px-5 py-3 bg-zinc-900 border-b border-zinc-800 space-y-2 shrink-0">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-white">Report {creator.name}</p>
              <button
                type="button"
                onClick={() => setShowReportPicker(false)}
                className="text-xs text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['Spam or scam', 'Inappropriate content', 'Fake BUSINESS info', 'Harassment'].map(
                (reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => {
                      onReportCreator(creator.id, reason);
                      setShowReportPicker(false);
                      setReportNotice('Report sent to SPARK Admin.');
                      setTimeout(() => setReportNotice(null), 2500);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 hover:border-red-400 text-xs text-zinc-200"
                  >
                    {reason}
                  </button>
                )
              )}
            </div>
          </div>
        )}

        {/* Sticky Profile vs BUSINESS Tab Bar */}
        <div className="px-5 py-2.5 border-b border-zinc-900 shrink-0 bg-zinc-950">
          <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('business')}
              className={`min-h-[40px] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'business'
                  ? 'bg-[#8000FF] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Briefcase className="h-3.5 w-3.5" />
              BUSINESS
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'profile'
                  ? 'bg-white text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Portfolio &amp; Videos ({creatorVideos.length})
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-6 space-y-6">
          {activeTab === 'business' ? (
            /* Public BUSINESS Tab — Visible to Everyone */
            <div className="space-y-5">
              {/* Owner Compact Header + Location + Verified Jobs */}
              <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-4 flex items-center gap-3.5">
                <UserAvatar
                  src={creator.avatar}
                  name={creator.name}
                  email={creator.email}
                  hasActiveStatus={hasActiveStatus}
                  onStatusClick={
                    hasActiveStatus && onOpenStatus
                      ? () => onOpenStatus(creator.id)
                      : undefined
                  }
                  className="h-14 w-14 rounded-full object-cover border-2 border-[#8000FF] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h2 className="font-display text-base font-bold text-white truncate">
                      {creator.name}
                    </h2>
                    <span className="text-sm">{countryFlag}</span>
                    <VerifiedBadge
                      followersCount={creator.followersCount}
                      isVerified={creator.isVerified}
                      badgeColor={creator.verificationBadgeColor}
                      size="sm"
                    />
                  </div>
                  <p className="text-xs text-[#C4B5FD] font-medium flex items-center gap-1 mt-1">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{businessLocation}</span>
                  </p>
                  {verifiedJobs > 0 && (
                    <p className="text-[11px] text-emerald-400 font-semibold flex items-center gap-1 mt-1">
                      <CheckCircle2 className="h-3 w-3" />
                      {verifiedJobs} verified completed {verifiedJobs === 1 ? 'job' : 'jobs'}
                    </p>
                  )}
                </div>
              </div>

              {/* Big Business Information Card */}
              <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                    <Briefcase className="h-4 w-4 text-[#A78BFA]" />
                    About This BUSINESS
                  </h3>
                  <span className="text-[11px] font-semibold text-zinc-400">
                    {creatorSkills.join(' · ')}
                  </span>
                </div>
                <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">
                  {businessDescription}
                </p>
                <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between gap-2 text-xs text-zinc-400">
                  <span className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#A78BFA] shrink-0" />
                    Location: <strong className="text-white">{businessLocation}</strong>
                  </span>
                  {hasRealReviews ? (
                    <span className="text-amber-400 font-bold flex items-center gap-1">
                      <Star className="h-3.5 w-3.5 fill-amber-400" />
                      {creator.rating.toFixed(1)} ({creator.reviewsCount})
                    </span>
                  ) : (
                    <span className="text-[11px] text-zinc-500">No verified reviews yet</span>
                  )}
                </div>
              </div>

              {/* Services List */}
              {creatorServices.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="font-display text-sm font-bold text-white">
                    Services Offered ({creatorServices.length})
                  </h3>
                  <div className="space-y-2">
                    {creatorServices.map((srv) => (
                      <div
                        key={srv.id}
                        className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white">{srv.title}</p>
                          {srv.description && (
                            <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                              {srv.description}
                            </p>
                          )}
                        </div>
                        <span className="text-xs font-mono font-bold text-[#C4B5FD] shrink-0">
                          {srv.priceLabel}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Business Photos Gallery (Up to 10) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-white">
                    Portfolio Photos ({businessPhotos.length}/10)
                  </h3>
                  {businessPhotos.length > 0 && (
                    <span className="text-[11px] text-zinc-400">Tap any photo to view full size</span>
                  )}
                </div>

                {businessPhotos.length === 0 ? (
                  <div className="rounded-2xl border border-zinc-900 bg-zinc-900/30 p-6 text-center text-xs text-zinc-500">
                    No BUSINESS portfolio photos uploaded yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {businessPhotos.map((photoUrl, idx) => (
                      <button
                        key={`${idx}-${photoUrl.slice(0, 24)}`}
                        type="button"
                        onClick={() => setLightboxIndex(idx)}
                        className="relative aspect-square rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 hover:border-[#8000FF] transition-colors group"
                      >
                        <img
                          src={getLiteImageUrl(photoUrl, Boolean(dataSaver))}
                          alt={`${creator.name} business photo ${idx + 1}`}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                          referrerPolicy="no-referrer"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Action Bar: Send Enquiry + Message for BUSINESS */}
              {!isMe && (
                <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-4 space-y-3">
                  <div>
                    <p className="text-sm font-bold text-white">Work With {creator.name}</p>
                    <p className="text-xs text-zinc-400 flex items-center gap-1 mt-0.5">
                      <Lock className="h-3 w-3 text-[#A78BFA]" />
                      BUSINESS enquiries &amp; direct messaging are 100% free
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {onSendEnquiry && (
                      <button
                        type="button"
                        onClick={() => onSendEnquiry(creator.id)}
                        className="min-h-[46px] rounded-xl bg-[#FF8A00] hover:bg-orange-500 text-black font-extrabold text-sm flex items-center justify-center gap-2 transition-colors"
                      >
                        <Briefcase className="h-4 w-4" />
                        Send Enquiry
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenChat(creator.id)}
                      className="min-h-[46px] rounded-xl bg-[#8000FF] hover:bg-[#6D28D9] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-lg shadow-[#8000FF]/25"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Chat
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Header Info */}
              <div className="flex flex-col items-center text-center">
                <div className="relative">
                  <UserAvatar
                    src={creator.avatar}
                    name={creator.name}
                    email={creator.email}
                    hasActiveStatus={hasActiveStatus}
                    onStatusClick={
                      hasActiveStatus && onOpenStatus
                        ? () => onOpenStatus(creator.id)
                        : undefined
                    }
                    className="h-24 w-24 rounded-full object-cover border-2 border-[#8000FF]"
                  />
                  {creator.online && (
                    <span className="absolute bottom-1 right-1 h-4 w-4 rounded-full bg-emerald-500 border-2 border-zinc-950" />
                  )}
                </div>

                <div className="mt-3 flex items-center justify-center gap-1.5">
                  <h2 className="font-display text-xl font-bold text-white">{creator.name}</h2>
                  <span className="text-base">{countryFlag}</span>
                  <VerifiedBadge
                    followersCount={creator.followersCount}
                    isVerified={creator.isVerified}
                    badgeColor={creator.verificationBadgeColor}
                    size="md"
                  />
                </div>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {creator.handle} · {creator.role === 'creator' ? 'Creator' : 'BUSINESS'} · {creator.lastSeen}
                </p>

                {hasActiveStatus && onOpenStatus && (
                  <button
                    type="button"
                    onClick={() => onOpenStatus(creator.id)}
                    className="mt-2.5 min-h-[34px] px-3.5 rounded-full bg-[#8000FF]/20 border border-[#8000FF]/60 hover:bg-[#8000FF]/35 text-xs font-bold text-[#E9D5FF] inline-flex items-center gap-1.5"
                  >
                    <span className="h-2 w-2 rounded-full bg-[#A78BFA]" />
                    View Status
                  </button>
                )}

                {/* Real Stats Only */}
                <div className="mt-4 grid grid-cols-4 gap-2 py-3 px-3 rounded-2xl bg-zinc-900/70 border border-zinc-800/80 w-full max-w-sm">
                  <div>
                    <p className="font-mono text-base font-bold text-white tabular-nums">
                      {(creator.followersCount ?? 0).toLocaleString()}
                    </p>
                    <p className="text-[11px] text-zinc-400">Followers</p>
                  </div>
                  <div>
                    <p className="font-mono text-base font-bold text-white tabular-nums">
                      {(typeof creator.followingCount === 'number'
                        ? creator.followingCount
                        : Array.isArray(creator.followingIds)
                        ? creator.followingIds.length
                        : 0
                      ).toLocaleString()}
                    </p>
                    <p className="text-[11px] text-zinc-400">Following</p>
                  </div>
                  <div>
                    <p className="font-mono text-base font-bold text-white tabular-nums">
                      {(typeof creator.totalLikes === 'number'
                        ? creator.totalLikes
                        : creatorVideos.reduce((sum, v) => sum + (v.likesCount ?? 0), 0)
                      ).toLocaleString()}
                    </p>
                    <p className="text-[11px] text-zinc-400">Likes</p>
                  </div>
                  <div>
                    <p className="font-mono text-base font-bold text-white tabular-nums">
                      {creatorVideos.length}
                    </p>
                    <p className="text-[11px] text-zinc-400">Videos</p>
                  </div>
                </div>
                {hasRealReviews && (
                  <p className="mt-2 text-xs text-zinc-400 flex items-center justify-center gap-1 tabular-nums">
                    <Star className="h-3.5 w-3.5 text-amber-400 fill-amber-400" />
                    <span className="font-semibold text-white">{creator.rating.toFixed(1)}</span>
                    <span>
                      {verifiedJobs > 0 ? `${verifiedJobs} Verified Jobs` : `${creator.reviewsCount} Reviews`}
                    </span>
                  </p>
                )}

                <p className="mt-4 text-sm text-zinc-300 leading-relaxed max-w-md">{creator.bio}</p>

                {/* Skills */}
                {creatorSkills.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-zinc-400">
                    <span className="font-semibold text-zinc-200">Skills:</span>
                    {creatorSkills.map((skill, idx) => (
                      <React.Fragment key={skill}>
                        <span>{skill}</span>
                        {idx < creatorSkills.length - 1 && <span aria-hidden="true">·</span>}
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>

              {/* Action Bar */}
              {!isMe && (
                <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-white">Connect &amp; Book</p>
                      <p className="text-xs text-zinc-400 flex items-center gap-1 mt-0.5">
                        <Lock className="h-3 w-3 text-[#A78BFA]" />
                        BUSINESS &amp; messaging are 100% free forever
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleFollow(creator.id)}
                      className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-colors ${
                        isFollowing
                          ? 'border-zinc-700 bg-zinc-800 text-zinc-200'
                          : 'border-zinc-700 bg-zinc-950 text-white hover:border-[#8000FF]'
                      }`}
                    >
                      {isFollowing ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      {isFollowing ? 'Following' : 'Follow'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveTab('business')}
                      className="min-h-[46px] rounded-xl bg-[#8000FF] hover:bg-[#6D28D9] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Briefcase className="h-4 w-4" />
                      BUSINESS
                    </button>
                    {onSendEnquiry && (
                      <button
                        type="button"
                        onClick={() => onSendEnquiry(creator.id)}
                        className="min-h-[46px] rounded-xl bg-[#FF8A00] hover:bg-orange-500 text-black font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors"
                      >
                        Send Enquiry
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenChat(creator.id)}
                      className="min-h-[46px] rounded-xl bg-white text-black hover:bg-zinc-200 font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors col-span-2 sm:col-span-1"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Chat
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Verified Job Reviews */}
          <div className="space-y-3">
            <h3 className="font-display text-sm font-bold text-white">
              Verified Reviews ({creator.reviewsCount})
            </h3>

            {!isMe && (
              hasCompletedJobWithCreator ? (
                <form
                  onSubmit={handleReviewSubmit}
                  className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-300">
                      Review your completed job with {creator.name}
                    </span>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setReviewRating(num)}
                          aria-label={`Rate ${num} stars`}
                          className="p-0.5"
                        >
                          <Star
                            className={`h-4 w-4 ${
                              num <= reviewRating
                                ? 'text-amber-400 fill-amber-400'
                                : 'text-zinc-600'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={reviewText}
                      onChange={(e) => setReviewText(e.target.value)}
                      placeholder="Write your verified job review..."
                      className="flex-1 min-h-[40px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
                    />
                    <button
                      type="submit"
                      disabled={!reviewText.trim()}
                      className="min-h-[40px] px-3.5 rounded-xl bg-[#8000FF] hover:bg-[#6D28D9] disabled:opacity-40 text-xs font-semibold text-white shrink-0"
                    >
                      Post
                    </button>
                  </div>
                </form>
              ) : (
                <p className="text-[11px] text-zinc-500 rounded-2xl bg-zinc-900/40 border border-zinc-900 p-3">
                  Verified reviews unlock after completing a real BUSINESS enquiry or booking job with {creator.name}.
                </p>
              )
            )}

            {creatorReviews.length > 0 && (
              <div className="space-y-2">
                {creatorReviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-2xl bg-zinc-900/50 border border-zinc-800/80 p-3 flex items-start gap-3"
                  >
                    <img
                      src={getLiteImageUrl(rev.reviewerAvatar, Boolean(dataSaver))}
                      alt={rev.reviewerName}
                      loading="lazy"
                      decoding="async"
                      className="h-8 w-8 rounded-full object-cover shrink-0"
                      referrerPolicy="no-referrer"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">
                          {rev.reviewerName}
                        </span>
                        <span className="flex items-center gap-0.5 text-[11px] font-bold text-amber-400">
                          {rev.rating}.0
                          <Star className="h-3 w-3 fill-amber-400" />
                        </span>
                      </div>
                      <p className="text-xs text-zinc-300 mt-0.5">{rev.comment}</p>
                      <span className="text-[10px] text-zinc-500">{rev.createdAt}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Videos Grid (shown on Profile & Videos tab) */}
          {activeTab === 'profile' && (
            <div>
              <h3 className="font-display text-sm font-bold text-white mb-3">
                Videos ({creatorVideos.length})
              </h3>
              {creatorVideos.length === 0 ? (
                <p className="text-xs text-zinc-500 py-6 text-center rounded-2xl border border-zinc-900">
                  No videos posted yet.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {creatorVideos.map((vid) => (
                    <button
                      key={vid.id}
                      type="button"
                      onClick={() => onSelectVideo?.(vid.id)}
                      aria-label={`Watch ${vid.title}`}
                      className="relative aspect-[9/16] rounded-xl overflow-hidden bg-zinc-900 border border-zinc-800/80 text-left group cursor-pointer"
                    >
                      {vid.coverUrl ? (
                        <img
                          src={getLiteImageUrl(vid.coverUrl, Boolean(dataSaver))}
                          alt={vid.title}
                          loading="lazy"
                          decoding="async"
                          className={`h-full w-full object-cover group-hover:scale-105 transition-transform duration-300 ${getFilterClassName(vid.filterId)}`}
                          referrerPolicy="no-referrer"
                        />
                      ) : vid.isVideoFile ? (
                        dataSaver ? (
                          <div className="h-full w-full bg-gradient-to-br from-zinc-900 via-zinc-950 to-[#2E1065]/45 flex items-center justify-center">
                            <Play className="h-6 w-6 text-white/75" />
                          </div>
                        ) : (
                          <video
                            src={vid.mediaUrl}
                            muted
                            playsInline
                            preload="metadata"
                            className={`h-full w-full object-cover ${getFilterClassName(vid.filterId)}`}
                          />
                        )
                      ) : (
                        <img
                          src={getLiteImageUrl(vid.mediaUrl, Boolean(dataSaver))}
                          alt={vid.title}
                          loading="lazy"
                          decoding="async"
                          className={`h-full w-full object-cover group-hover:scale-105 transition-transform duration-300 ${getFilterClassName(vid.filterId)}`}
                          referrerPolicy="no-referrer"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                      {vid.creatorId !== creator.id && (
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-amber-400 text-[10px] font-extrabold text-zinc-950">
                          Reposted
                        </span>
                      )}
                      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] font-semibold text-white tabular-nums">
                        <span className="flex items-center gap-1">
                          <Heart className="h-3 w-3" />
                          {vid.likesCount.toLocaleString()}
                        </span>
                        <Play className="h-3 w-3" />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Fullscreen Photo Lightbox */}
      {lightboxIndex !== null && businessPhotos[lightboxIndex] && (
        <div
          onClick={() => setLightboxIndex(null)}
          className="fixed inset-0 z-[60] bg-black/95 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxIndex(null)}
            aria-label="Close photo lightbox"
            className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-full bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center"
          >
            <X className="h-5 w-5" />
          </button>

          {businessPhotos.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((prev) =>
                    prev === null
                      ? 0
                      : (prev - 1 + businessPhotos.length) % businessPhotos.length
                  );
                }}
                aria-label="Previous photo"
                className="absolute left-3 sm:left-6 min-h-[44px] min-w-[44px] rounded-full bg-zinc-900/90 border border-zinc-700 text-white flex items-center justify-center"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((prev) =>
                    prev === null ? 0 : (prev + 1) % businessPhotos.length
                  );
                }}
                aria-label="Next photo"
                className="absolute right-3 sm:right-6 min-h-[44px] min-w-[44px] rounded-full bg-zinc-900/90 border border-zinc-700 text-white flex items-center justify-center"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}

          <div
            onClick={(e) => e.stopPropagation()}
            className="flex flex-col items-center gap-3 max-w-full"
          >
            <img
              src={businessPhotos[lightboxIndex]}
              alt={`${creator.name} business photo ${lightboxIndex + 1}`}
              className="max-h-[80dvh] max-w-full rounded-2xl object-contain"
              referrerPolicy="no-referrer"
            />
            <span className="text-xs font-mono text-zinc-400">
              {lightboxIndex + 1} / {businessPhotos.length}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

