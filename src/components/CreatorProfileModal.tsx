import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  Lock,
  MapPin,
  MessageCircle,
  Play,
  Plus,
  Radio,
  Star,
  X,
} from 'lucide-react';
import { getFilterClassName } from '../lib/soundPlayer';
import { CreatorReview, LiveStream, User, VideoPost } from '../types';
import { VerifiedBadge } from './VerifiedBadge';

interface CreatorProfileModalProps {
  creator: User;
  currentUser: User;
  videos: VideoPost[];
  reviews: CreatorReview[];
  activeLive?: LiveStream;
  initialTab?: 'profile' | 'business';
  onClose: () => void;
  onHireMe: (creatorId: string) => void;
  onOpenChat: (creatorId: string) => void;
  onToggleFollow: (creatorId: string) => void;
  onJoinLive: (liveId: string) => void;
  onAddReview: (creatorId: string, rating: number, comment: string) => void;
}

export const CreatorProfileModal: React.FC<CreatorProfileModalProps> = ({
  creator,
  currentUser,
  videos,
  reviews,
  activeLive,
  initialTab = 'profile',
  onClose,
  onHireMe,
  onOpenChat,
  onToggleFollow,
  onJoinLive,
  onAddReview,
}) => {
  const [activeTab, setActiveTab] = useState<'profile' | 'business'>(initialTab);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewText, setReviewText] = useState('');

  useEffect(() => {
    setActiveTab(initialTab);
    setLightboxIndex(null);
  }, [creator.id, initialTab]);

  const isFollowing = currentUser.followingIds.includes(creator.id);
  const isMe = currentUser.id === creator.id;
  const creatorVideos = videos.filter((v) => v.creatorId === creator.id);
  const creatorReviews = reviews.filter((r) => r.creatorId === creator.id);
  const businessPhotos = (creator.businessPhotos || []).slice(0, 10);
  const businessLocation = creator.businessLocation?.trim() || creator.country;
  const businessDescription =
    creator.businessDescription?.trim() || creator.bio;

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewText.trim()) return;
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
              <VerifiedBadge followersCount={creator.followersCount} size="sm" />
            </div>
            <p className="text-xs text-zinc-400">{creator.handle}</p>
          </div>
          <div className="min-w-[44px] flex justify-end">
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
          </div>
        </div>

        {/* Sticky Profile vs BUSINESS Tab Bar */}
        <div className="px-5 py-2.5 border-b border-zinc-900 shrink-0 bg-zinc-950">
          <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('business')}
              className={`min-h-[40px] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'business'
                  ? 'bg-[#7C3AED] text-white'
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
              Profile &amp; Videos ({creatorVideos.length})
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-6 space-y-6">
          {activeTab === 'business' ? (
            /* Public BUSINESS Tab — Visible to Everyone */
            <div className="space-y-5">
              {/* Owner Compact Header + Location */}
              <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-4 flex items-center gap-3.5">
                <img
                  src={creator.avatar}
                  alt={creator.name}
                  className="h-14 w-14 rounded-full object-cover border-2 border-[#7C3AED] shrink-0"
                  referrerPolicy="no-referrer"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <h2 className="font-display text-base font-bold text-white truncate">
                      {creator.name}
                    </h2>
                    <VerifiedBadge followersCount={creator.followersCount} size="sm" />
                  </div>
                  <p className="text-xs text-[#C4B5FD] font-medium flex items-center gap-1 mt-1">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{businessLocation}</span>
                  </p>
                </div>
              </div>

              {/* Big Business Information Card */}
              <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                    <Briefcase className="h-4 w-4 text-[#A78BFA]" />
                    About This BUSINESS
                  </h3>
                  <span className="text-[11px] font-semibold text-zinc-400">
                    {creator.skills.join(' · ')}
                  </span>
                </div>
                <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">
                  {businessDescription}
                </p>
                <div className="pt-2 border-t border-zinc-800/80 flex items-center gap-2 text-xs text-zinc-400">
                  <MapPin className="h-3.5 w-3.5 text-[#A78BFA] shrink-0" />
                  <span>Location: <strong className="text-white">{businessLocation}</strong></span>
                </div>
              </div>

              {/* Business Photos Gallery (Up to 10) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-white">
                    BUSINESS Photos ({businessPhotos.length}/10)
                  </h3>
                  {businessPhotos.length > 0 && (
                    <span className="text-[11px] text-zinc-400">Tap any photo to view full size</span>
                  )}
                </div>

                {businessPhotos.length === 0 ? (
                  <div className="rounded-2xl border border-zinc-900 bg-zinc-900/30 p-6 text-center text-xs text-zinc-500">
                    No BUSINESS photos uploaded yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {businessPhotos.map((photoUrl, idx) => (
                      <button
                        key={`${idx}-${photoUrl.slice(0, 24)}`}
                        type="button"
                        onClick={() => setLightboxIndex(idx)}
                        className="relative aspect-square rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 hover:border-[#7C3AED] transition-colors group"
                      >
                        <img
                          src={photoUrl}
                          alt={`${creator.name} business photo ${idx + 1}`}
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                          referrerPolicy="no-referrer"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Free BUSINESS Chat CTA */}
              {!isMe && (
                <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold text-white">Price: Ask in Chat</p>
                      <p className="text-xs text-zinc-400 flex items-center gap-1 mt-0.5">
                        <Lock className="h-3 w-3 text-[#A78BFA]" />
                        BUSINESS &amp; messaging are 100% free forever
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onHireMe(creator.id)}
                    className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-lg shadow-[#7C3AED]/25"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Message for BUSINESS (Free)
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Header Info */}
              <div className="flex flex-col items-center text-center">
                <div className="relative">
                  <img
                    src={creator.avatar}
                    alt={creator.name}
                    className="h-24 w-24 rounded-full object-cover border-2 border-[#7C3AED]"
                    referrerPolicy="no-referrer"
                  />
                  {creator.online && (
                    <span className="absolute bottom-1 right-1 h-4 w-4 rounded-full bg-emerald-500 border-2 border-zinc-950" />
                  )}
                </div>

                <div className="mt-3 flex items-center justify-center gap-1.5">
                  <h2 className="font-display text-xl font-bold text-white">{creator.name}</h2>
                  <VerifiedBadge followersCount={creator.followersCount} size="md" />
                </div>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {creator.handle} · {creator.role === 'creator' ? 'Creator' : 'BUSINESS'} · {creator.lastSeen}
                </p>

                {/* Rating & Stats */}
                <div className="mt-4 grid grid-cols-3 gap-6 py-3 px-6 rounded-2xl bg-zinc-900/70 border border-zinc-800/80 w-full max-w-sm">
                  <div>
                    <p className="font-mono text-base font-bold text-white tabular-nums">
                      {creator.followersCount.toLocaleString()}
                    </p>
                    <p className="text-[11px] text-zinc-400">Followers</p>
                  </div>
                  <div>
                    <p className="font-mono text-base font-bold text-white tabular-nums flex items-center justify-center gap-1">
                      {creator.rating.toFixed(1)}
                      <Star className="h-3.5 w-3.5 text-amber-400 fill-amber-400" />
                    </p>
                    <p className="text-[11px] text-zinc-400 tabular-nums">
                      {creator.reviewsCount} Reviews
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-base font-bold text-white tabular-nums">
                      {creatorVideos.length}
                    </p>
                    <p className="text-[11px] text-zinc-400">Videos</p>
                  </div>
                </div>

                <p className="mt-4 text-sm text-zinc-300 leading-relaxed max-w-md">{creator.bio}</p>

                {/* Skills */}
                <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-zinc-400">
                  <span className="font-semibold text-zinc-200">Skills:</span>
                  {creator.skills.map((skill, idx) => (
                    <React.Fragment key={skill}>
                      <span>{skill}</span>
                      {idx < creator.skills.length - 1 && <span aria-hidden="true">·</span>}
                    </React.Fragment>
                  ))}
                </div>
              </div>

              {/* Price: Ask in Chat + Free Action Bar */}
              {!isMe && (
                <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold text-white">Price: Ask in Chat</p>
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
                          : 'border-zinc-700 bg-zinc-950 text-white hover:border-[#7C3AED]'
                      }`}
                    >
                      {isFollowing ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      {isFollowing ? 'Following' : 'Follow'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveTab('business')}
                      className="min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                    >
                      <Briefcase className="h-4 w-4" />
                      BUSINESS
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenChat(creator.id)}
                      className="min-h-[48px] rounded-xl bg-white text-black hover:bg-zinc-200 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Chat
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* BUSINESS Reviews & Ratings */}
          <div className="space-y-3">
            <h3 className="font-display text-sm font-bold text-white">
              BUSINESS Reviews ({creator.reviewsCount})
            </h3>

            {!isMe && (
              <form
                onSubmit={handleReviewSubmit}
                className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-zinc-300">
                    Rate your experience with {creator.name}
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
                    placeholder="Write a quick BUSINESS review..."
                    className="flex-1 min-h-[40px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                  <button
                    type="submit"
                    disabled={!reviewText.trim()}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-40 text-xs font-semibold text-white shrink-0"
                  >
                    Post
                  </button>
                </div>
              </form>
            )}

            {creatorReviews.length > 0 && (
              <div className="space-y-2">
                {creatorReviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-2xl bg-zinc-900/50 border border-zinc-800/80 p-3 flex items-start gap-3"
                  >
                    <img
                      src={rev.reviewerAvatar}
                      alt={rev.reviewerName}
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
                    <div
                      key={vid.id}
                      className="relative aspect-[9/16] rounded-xl overflow-hidden bg-zinc-900 border border-zinc-800/80"
                    >
                      {vid.isVideoFile ? (
                        <video
                          src={vid.mediaUrl}
                          muted
                          playsInline
                          className={`h-full w-full object-cover ${getFilterClassName(vid.filterId)}`}
                        />
                      ) : (
                        <img
                          src={vid.mediaUrl}
                          alt={vid.title}
                          className={`h-full w-full object-cover ${getFilterClassName(vid.filterId)}`}
                          referrerPolicy="no-referrer"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] font-semibold text-white tabular-nums">
                        <span className="flex items-center gap-1">
                          <Heart className="h-3 w-3" />
                          {vid.likesCount.toLocaleString()}
                        </span>
                        <Play className="h-3 w-3" />
                      </div>
                    </div>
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

