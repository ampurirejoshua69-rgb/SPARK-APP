import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Compass,
  Flame,
  Heart,
  MapPin,
  Radio,
  Search,
  Sparkles,
  Star,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  CATEGORIES,
  POPULAR_SKILLS,
  TRENDING_HASHTAGS,
  TRENDING_SOUNDS,
  TRENDING_TOPICS,
} from '../data/seedData';
import { getCountryFlag } from '../lib/currency';
import { getLiteImageUrl } from '../lib/liteMode';
import { recordSearchInterest } from '../lib/recommendationAlgorithm';
import { LiveStream, User, VideoCategory, VideoPost } from '../types';
import { VerifiedBadge } from './VerifiedBadge';
import { UserAvatar } from './UserAvatar';

interface DiscoverViewProps {
  currentUser: User;
  users: User[];
  videos: VideoPost[];
  liveStreams: LiveStream[];
  initialSearch?: string;
  onJoinLive: (liveId: string) => void;
  onOpenProfile: (userId: string) => void;
  onHireCreator: (userId: string) => void;
  onSendEnquiry?: (userId: string) => void;
  onSelectVideo: (videoId?: string) => void;
  onUseSound: (soundId: string) => void;
  onRemixVideo: (video: VideoPost, type: 'duet' | 'stitch') => void;
  activeStatusUserIds?: Set<string>;
  onOpenStatus?: (userId: string) => void;
  dataSaver?: boolean;
}

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  currentUser,
  users,
  videos,
  liveStreams,
  initialSearch = '',
  onJoinLive,
  onOpenProfile,
  onHireCreator,
  onSendEnquiry,
  onSelectVideo,
  onUseSound,
  onRemixVideo,
  activeStatusUserIds,
  onOpenStatus,
  dataSaver = false,
}) => {
  const [query, setQuery] = useState(initialSearch);
  const [selectedCategory, setSelectedCategory] = useState<'All' | VideoCategory>('All');
  const [searchScope, setSearchScope] = useState<'all' | 'accounts' | 'videos' | 'businesses'>('all');

  useEffect(() => {
    setQuery(initialSearch);
  }, [initialSearch]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length >= 2) {
      const t = window.setTimeout(() => {
        recordSearchInterest(trimmed, selectedCategory !== 'All' ? selectedCategory : undefined);
      }, 400);
      return () => window.clearTimeout(t);
    }
  }, [query, selectedCategory]);

  const activeLives = liveStreams.filter((l) => l.isLive);
  const blockedIds = new Set(currentUser.blockedUserIds || []);
  const seenAccountIds = new Set<string>();
  const searchableAccounts = users.filter((u) => {
    if (!u?.id || seenAccountIds.has(u.id) || u.isBanned || blockedIds.has(u.id)) return false;
    seenAccountIds.add(u.id);
    return true;
  });

  const q = query.trim().toLowerCase();
  const cleanQ = q.replace(/^@+/, '');
  const compactQ = cleanQ.replace(/\s+/g, '');

  const myFollowingIds = Array.isArray(currentUser.followingIds) ? currentUser.followingIds : [];

  const matchesAccount = (u: User) => {
    const nameLower = (u.name || '').toLowerCase();
    const handleLower = (u.handle || '').toLowerCase();
    const handleBare = handleLower.replace(/^@+/, '');
    const skills = Array.isArray(u.skills) ? u.skills : [];
    const servicesText = (Array.isArray(u.services) ? u.services : [])
      .map((s) => `${s?.title || ''} ${s?.description || ''}`)
      .join(' ')
      .toLowerCase();
    const locationText = `${u.country || ''} ${u.businessLocation || ''}`.toLowerCase();
    return (
      nameLower.includes(q) ||
      nameLower.includes(cleanQ) ||
      nameLower.replace(/\s+/g, '').includes(compactQ) ||
      handleLower.includes(q) ||
      handleBare.includes(cleanQ) ||
      handleBare.includes(compactQ) ||
      skills.some((s) => (s || '').toLowerCase().includes(cleanQ)) ||
      (u.bio || '').toLowerCase().includes(cleanQ) ||
      (u.businessDescription || '').toLowerCase().includes(cleanQ) ||
      servicesText.includes(cleanQ) ||
      locationText.includes(cleanQ)
    );
  };

  const viewerCountryNorm = (currentUser.country || 'Uganda').trim().toLowerCase();
  const isSameCountry = (country?: string | null) =>
    Boolean(country && country.trim().toLowerCase() === viewerCountryNorm);
  const rankUsersByCountry = (list: User[]) =>
    [...list].sort((a, b) => {
      const aLocal = isSameCountry(a.country) ? 1 : 0;
      const bLocal = isSameCountry(b.country) ? 1 : 0;
      if (aLocal !== bLocal) return bLocal - aLocal;
      return (b.followersCount || 0) - (a.followersCount || 0);
    });
  const rankVideosByCountryAndTrend = (list: VideoPost[]) =>
    [...list].sort((a, b) => {
      const aCreator = users.find((u) => u.id === a.creatorId);
      const bCreator = users.find((u) => u.id === b.creatorId);
      const aLocal = isSameCountry(a.country || aCreator?.country) ? 1 : 0;
      const bLocal = isSameCountry(b.country || bCreator?.country) ? 1 : 0;
      if (aLocal !== bLocal) return bLocal - aLocal;
      return (
        (b.viewsCount || 0) +
        b.likesCount * 2 -
        ((a.viewsCount || 0) + a.likesCount * 2)
      );
    });

  const filteredAccounts = rankUsersByCountry(
    searchableAccounts.filter((u) => {
      if (!q) return u.id !== currentUser.id;
      return matchesAccount(u);
    })
  );

  const filteredBusinesses = rankUsersByCountry(
    filteredAccounts.filter(
      (u) =>
        (Array.isArray(u.skills) && u.skills.length > 0) ||
        (Array.isArray(u.services) && u.services.length > 0) ||
        Boolean(u.businessDescription) ||
        u.role === 'creator'
    )
  );

  const seenVideoIds = new Set<string>();
  const filteredVideos = rankVideosByCountryAndTrend(
    videos.filter((v) => {
      if (!v?.id || seenVideoIds.has(v.id)) return false;
      seenVideoIds.add(v.id);
      if (blockedIds.has(v.creatorId) || v.isHidden) return false;
      const matchesCategory = selectedCategory === 'All' || v.category === selectedCategory;
      if (!matchesCategory) return false;
      if (!q) return true;
      const creator = users.find((u) => u.id === v.creatorId);
      const hashtags = Array.isArray(v.hashtags) ? v.hashtags : [];
      return (
        (v.caption || '').toLowerCase().includes(q) ||
        (v.title || '').toLowerCase().includes(q) ||
        (v.soundName || '').toLowerCase().includes(q) ||
        (v.category || '').toLowerCase().includes(q) ||
        hashtags.some((h) => (h || '').toLowerCase().includes(q)) ||
        (creator ? matchesAccount(creator) : false)
      );
    })
  );

  const trendingVideos = filteredVideos.slice(0, 8);

  const trendingSounds = useMemo(() => {
    return [...TRENDING_SOUNDS]
      .map((sound) => ({
        sound,
        uses: videos.filter((video) => video.soundId === sound.id).length,
        engagement: videos
          .filter((video) => video.soundId === sound.id)
          .reduce((total, video) => total + video.likesCount + video.sharesCount * 2, 0),
      }))
      .sort((a, b) => b.uses - a.uses || b.engagement - a.engagement)
      .slice(0, 6);
  }, [videos]);

  const localVideos = filteredVideos.filter((v) => {
    const creator = users.find((u) => u.id === v.creatorId);
    return isSameCountry(v.country || creator?.country);
  });

  const popularCreators = rankUsersByCountry(
    searchableAccounts.filter((u) => u.id !== currentUser.id)
  ).slice(0, 6);

  const creatorVideoCountMap = new Map<string, number>();
  videos.forEach((v) => {
    creatorVideoCountMap.set(v.creatorId, (creatorVideoCountMap.get(v.creatorId) || 0) + 1);
  });
  const newCreators = rankUsersByCountry(
    searchableAccounts.filter(
      (u) => u.id !== currentUser.id && (creatorVideoCountMap.get(u.id) || 0) <= 2
    )
  ).slice(0, 6);

  const recommendedAccounts = rankUsersByCountry(
    searchableAccounts.filter(
      (u) => u.id !== currentUser.id && !myFollowingIds.includes(u.id)
    )
  ).slice(0, 6);

  const getPrimaryCategoryForUser = (u: User) =>
    (Array.isArray(u.skills) ? u.skills[0] : undefined) ||
    (Array.isArray(u.services) && u.services[0]?.title) ||
    (u.role === 'creator' ? 'Creator & Business' : 'Member');

  const renderUserCard = (creator: User) => {
    const hasRealRating = (creator.verifiedJobsCount || 0) > 0 || creator.reviewsCount > 0;
    const flag = creator.countryFlag || getCountryFlag(creator.country);
    return (
      <div
        key={creator.id}
        className="rounded-2xl bg-zinc-950 border border-zinc-800/90 p-4 flex items-center justify-between gap-3"
      >
        <button
          type="button"
          onClick={() => onOpenProfile(creator.id)}
          className="flex items-center gap-3 min-w-0 text-left flex-1"
        >
          <UserAvatar
            src={creator.avatar}
            name={creator.name}
            email={creator.email}
            hasActiveStatus={Boolean(activeStatusUserIds?.has(creator.id))}
            onStatusClick={
              activeStatusUserIds?.has(creator.id) && onOpenStatus
                ? () => onOpenStatus(creator.id)
                : undefined
            }
            className="h-14 w-14 rounded-2xl object-cover border border-zinc-800 shrink-0"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <p className="font-display font-bold text-sm text-white truncate">
                {creator.name}
              </p>
              <span className="text-xs">{flag}</span>
              <VerifiedBadge
                followersCount={creator.followersCount}
                isVerified={creator.isVerified}
                badgeColor={creator.verificationBadgeColor}
                size="sm"
              />
              {hasRealRating && (
                <span className="text-xs text-amber-400 flex items-center gap-0.5 tabular-nums shrink-0">
                  <Star className="h-3 w-3 fill-amber-400" />
                  {creator.rating.toFixed(1)}
                  {(creator.verifiedJobsCount || 0) > 0 && (
                    <span className="text-[10px] text-zinc-400 ml-1">
                      ({creator.verifiedJobsCount} jobs)
                    </span>
                  )}
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              {creator.handle} · {getPrimaryCategoryForUser(creator)} · {creator.businessLocation || creator.country}
            </p>
            <p className="text-[11px] text-[#A78BFA] font-medium mt-1 truncate">
              {Array.isArray(creator.skills) && creator.skills.length > 0
                ? creator.skills.join(' · ')
                : creator.bio || ''}
            </p>
          </div>
        </button>

        <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 shrink-0">
          {onSendEnquiry && creator.id !== currentUser.id && (
            <button
              type="button"
              onClick={() => onSendEnquiry(creator.id)}
              className="min-h-[36px] px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-bold text-white shrink-0"
            >
              Enquire
            </button>
          )}
          <button
            type="button"
            onClick={() => onHireCreator(creator.id)}
            className="min-h-[38px] px-3.5 rounded-xl bg-[#8000FF] hover:bg-[#6D28D9] text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
          >
            <Briefcase className="h-3.5 w-3.5" />
            BUSINESS
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-black text-white px-4 py-5 lg:px-8 lg:py-7">
      <div className="max-w-5xl mx-auto space-y-7 pb-10">
        {/* Explore Header & Worker/Skill Search */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-2xl font-extrabold tracking-tight flex items-center gap-2">
                <Compass className="h-6 w-6 text-[#8000FF]" />
                Explore
              </h1>
              <p className="text-xs text-zinc-400 mt-0.5">
                Trending videos, local creators, businesses, workers &amp; skills
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-200">
              {getCountryFlag(currentUser.country)} {currentUser.country}
            </span>
          </div>

          <div className="relative">
            <Search className="h-4 w-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search workers & skills"
              aria-label="Search workers and skills"
              className="w-full min-h-[48px] rounded-2xl bg-zinc-900 border border-zinc-800 pl-11 pr-4 text-sm text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#8000FF]"
            />
          </div>

          {/* Search Scope Tabs */}
          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                { id: 'all', label: 'All Explore' },
                { id: 'accounts', label: `People (${filteredAccounts.length})` },
                { id: 'businesses', label: `Businesses & Workers (${filteredBusinesses.length})` },
                { id: 'videos', label: `Videos (${filteredVideos.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSearchScope(tab.id)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold transition-colors ${
                  searchScope === tab.id
                    ? 'bg-white text-black'
                    : 'bg-zinc-900 text-zinc-300 border border-zinc-800 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* All 15 Categories Filter */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {(['All', ...CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat);
                  if (cat !== 'All') {
                    recordSearchInterest(cat, cat);
                  }
                }}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  selectedCategory === cat
                    ? 'bg-[#8000FF] text-white'
                    : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-white'
                }`}
              >
                {cat === 'Business' ? 'BUSINESS' : cat}
              </button>
            ))}
          </div>
        </div>

        {/* Live Now Section */}
        {activeLives.length > 0 && searchScope === 'all' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Radio className="h-4 w-4 text-red-500" />
                Live Now
              </h2>
              <span className="text-xs text-zinc-400 tabular-nums">
                {activeLives.length} streaming
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {activeLives.map((live) => {
                const matchedCreator = users.find((u) => u.id === live.creatorId);
                const creator = matchedCreator || {
                  id: live.creatorId,
                  name: live.creatorName || 'Spark Creator',
                  username: (live.creatorName || 'creator').toLowerCase().replace(/[^a-z0-9]/g, ''),
                  avatar: live.creatorAvatar || '',
                  email: undefined,
                  country: 'UG' as const,
                  followersCount: 0,
                  isVerified: false,
                };
                return (
                  <button
                    key={live.id}
                    type="button"
                    onClick={() => onJoinLive(live.id)}
                    className="group relative rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 hover:border-[#8000FF] text-left transition-colors"
                  >
                    <div className="aspect-[16/10] relative overflow-hidden">
                      {live.videoUrl && !dataSaver ? (
                        <video
                          src={live.videoUrl}
                          poster={live.coverImage || undefined}
                          muted
                          loop
                          playsInline
                          autoPlay
                          preload="metadata"
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <img
                          src={getLiteImageUrl(live.coverImage, dataSaver)}
                          alt={live.title}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                          referrerPolicy="no-referrer"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
                      <div className="absolute top-3 left-3 flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-red-600 text-[10px] font-extrabold text-white flex items-center gap-1">
                          <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                          LIVE
                        </span>
                        {live.videoUrl && (
                          <span className="px-2 py-0.5 rounded bg-[#8000FF]/85 text-[10px] font-bold text-white">
                            VIDEO
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded bg-black/65 text-[11px] font-medium text-white flex items-center gap-1 tabular-nums">
                          <Users className="h-3 w-3" />
                          {live.viewersCount}
                        </span>
                      </div>
                    </div>
                    <div className="p-3.5 flex items-center gap-3">
                      <UserAvatar
                        src={creator.avatar}
                        name={creator.name}
                        email={creator.email}
                        hasActiveStatus={Boolean(activeStatusUserIds?.has(creator.id))}
                        onStatusClick={
                          activeStatusUserIds?.has(creator.id) && onOpenStatus
                            ? () => onOpenStatus(creator.id)
                            : undefined
                        }
                        className="h-10 w-10 rounded-full object-cover border border-[#8000FF]"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="font-semibold text-sm text-white truncate">
                            {creator.name}
                          </p>
                          <span>{getCountryFlag(creator.country)}</span>
                          <VerifiedBadge
                            followersCount={creator.followersCount}
                            isVerified={creator.isVerified}
                            badgeColor={
                              'verificationBadgeColor' in creator
                                ? creator.verificationBadgeColor
                                : undefined
                            }
                            size="sm"
                          />
                        </div>
                        <p className="text-xs text-zinc-400 truncate">{live.title}</p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Popular Skills + Trending Hashtags */}
        {searchScope === 'all' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-2xl bg-zinc-950 border border-zinc-900 p-4 space-y-3">
              <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Briefcase className="h-4 w-4 text-[#FF8A00]" />
                Popular Skills &amp; Workers
              </h2>
              <div className="flex flex-wrap gap-2">
                {POPULAR_SKILLS.map((skill) => (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => {
                      setQuery(skill);
                      recordSearchInterest(skill, 'Business');
                    }}
                    className="min-h-[34px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-[#FF8A00] text-xs font-semibold text-zinc-200 transition-colors"
                  >
                    {skill}
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-2xl bg-zinc-950 border border-zinc-900 p-4 space-y-3">
              <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Flame className="h-4 w-4 text-[#A78BFA]" />
                Popular Hashtags
              </h2>
              <div className="flex flex-wrap gap-2">
                {TRENDING_HASHTAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setQuery(tag);
                      recordSearchInterest(tag);
                    }}
                    className="min-h-[34px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-[#8000FF] text-xs font-semibold text-[#C4B5FD] transition-colors"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* Trending Sounds */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <span className="text-[#A78BFA]">♫</span>
              Trending Sounds
            </h2>
            <span className="text-[10px] text-zinc-500">Popular on SPARK</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {trendingSounds.map(({ sound, uses, engagement }, index) => (
              <div key={sound.id} className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-950 p-3">
                <div className="h-11 w-11 shrink-0 rounded-xl bg-gradient-to-br from-[#7C3AED] to-[#312E81] flex items-center justify-center text-white font-bold">
                  {index + 1}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">{sound.title}</p>
                  <p className="truncate text-[11px] text-zinc-400">{sound.artist} · {sound.duration}</p>
                  <p className="text-[10px] text-[#C4B5FD] mt-0.5">{uses} videos · {engagement.toLocaleString()} engagement</p>
                </div>
                <button
                  type="button"
                  onClick={() => onUseSound(sound.id)}
                  className="min-h-[38px] shrink-0 rounded-xl bg-[#7C3AED] px-3 text-[11px] font-bold text-white hover:bg-[#6D28D9]"
                >
                  Use sound
                </button>
              </div>
            ))}
          </div>
          <p className="text-[10px] leading-relaxed text-zinc-500">
            Sound trends are ranked from videos currently in SPARK. The starter sounds are studio-generated previews; licensed audio tracks can be connected in a later audio-library update.
          </p>
        </section>

        {/* Trending Topics */}
        {searchScope === 'all' && !q && (
          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#FF8A00]" />
              Trending Topics
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {TRENDING_TOPICS.map((topic) => (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(topic.category as VideoCategory);
                    recordSearchInterest(topic.title, topic.category);
                  }}
                  className="p-3.5 rounded-2xl bg-zinc-950 border border-zinc-800/90 hover:border-[#8000FF] text-left transition-colors flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">{topic.title}</p>
                    <p className="text-[11px] text-zinc-400 mt-0.5">{topic.category}</p>
                  </div>
                  <span className="text-[11px] font-semibold text-[#C4B5FD] shrink-0">
                    {topic.postsLabel}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Search / Business Discovery / People Results */}
        {(searchScope === 'all' || searchScope === 'accounts' || searchScope === 'businesses') && (
          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-white">
              {q
                ? `Matching People, Workers & Businesses (${
                    searchScope === 'businesses' ? filteredBusinesses.length : filteredAccounts.length
                  })`
                : searchScope === 'businesses'
                ? 'Business Discovery & Workers'
                : 'Business Discovery & Popular Creators'}
            </h2>
            {(searchScope === 'businesses' ? filteredBusinesses : filteredAccounts).length === 0 ? (
              <p className="text-xs text-zinc-400 py-4 rounded-2xl bg-zinc-950 border border-zinc-900 text-center">
                No matching accounts or workers found for &ldquo;{query}&rdquo;.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(searchScope === 'businesses' ? filteredBusinesses : filteredAccounts).map(renderUserCard)}
              </div>
            )}
          </section>
        )}

        {/* Recommended Accounts & New Creators */}
        {searchScope === 'all' && !q && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {recommendedAccounts.length > 0 && (
              <section className="space-y-3">
                <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#A78BFA]" />
                  Recommended Accounts
                </h2>
                <div className="space-y-2.5">
                  {recommendedAccounts.slice(0, 3).map(renderUserCard)}
                </div>
              </section>
            )}
            {(newCreators.length > 0 || popularCreators.length > 0) && (
              <section className="space-y-3">
                <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <Users className="h-4 w-4 text-emerald-400" />
                  {newCreators.length > 0 ? 'New & Rising Creators' : 'Popular Creators'}
                </h2>
                <div className="space-y-2.5">
                  {(newCreators.length > 0 ? newCreators : popularCreators)
                    .slice(0, 3)
                    .map(renderUserCard)}
                </div>
              </section>
            )}
          </div>
        )}

        {/* Local Content ({currentUser.country}) */}
        {searchScope === 'all' && !q && localVideos.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <MapPin className="h-4 w-4 text-emerald-400" />
              Local Content in {currentUser.country} {getCountryFlag(currentUser.country)}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {localVideos.slice(0, 4).map((vid) => {
                const creator = users.find((u) => u.id === vid.creatorId);
                return (
                  <button
                    key={`local-${vid.id}`}
                    type="button"
                    onClick={() => onSelectVideo(vid.id)}
                    className="relative aspect-[9/16] rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 text-left group"
                  >
                    {vid.coverUrl || !vid.isVideoFile ? (
                      <img
                        src={getLiteImageUrl(vid.coverUrl || vid.mediaUrl, dataSaver)}
                        alt={vid.title}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="h-full w-full bg-gradient-to-br from-zinc-900 via-zinc-950 to-[#2E1065]/50 flex items-center justify-center">
                        <span className="text-sm">▶</span>
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/85 to-transparent pointer-events-none" />
                    <div className="absolute bottom-2.5 left-2.5 right-2.5 space-y-1">
                      <p className="text-xs font-semibold text-white line-clamp-1">
                        {vid.caption}
                      </p>
                      <div className="flex items-center gap-1 text-[10px] text-zinc-300 truncate">
                        <span className="truncate">{creator?.name}</span>
                        {creator && (
                          <VerifiedBadge
                            followersCount={creator.followersCount}
                            isVerified={creator.isVerified}
                            badgeColor={creator.verificationBadgeColor}
                            size="sm"
                          />
                        )}
                        <span className="shrink-0">· {vid.category}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Trending & Filtered Explore Videos Grid */}
        {(searchScope === 'all' || searchScope === 'videos') && (
          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#A78BFA]" />
              {q ? `Matching Videos (${filteredVideos.length})` : `Trending Videos (${trendingVideos.length})`}
            </h2>
            {filteredVideos.length === 0 ? (
              <p className="text-xs text-zinc-400 py-6 text-center rounded-2xl bg-zinc-950 border border-zinc-900">
                No videos matched your filter. Try another category or keyword.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {(q ? filteredVideos : trendingVideos).map((vid) => {
                  const creator = users.find((u) => u.id === vid.creatorId);
                  const canRemix = !vid.privacy || vid.privacy === 'Everyone' ||
                    vid.creatorId === currentUser.id ||
                    (vid.privacy === 'Friends' && currentUser.followingIds.includes(vid.creatorId) && (creator?.followingIds.includes(currentUser.id) ?? false));
                  return (
                    <div
                      key={vid.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectVideo(vid.id)}
                      className="relative aspect-[9/16] rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 text-left group"
                    >
                      {vid.coverUrl ? (
                        <img
                          src={getLiteImageUrl(vid.coverUrl, dataSaver)}
                          alt={vid.title}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                          referrerPolicy="no-referrer"
                        />
                      ) : vid.isVideoFile ? (
                        dataSaver ? (
                          <div className="h-full w-full bg-gradient-to-br from-zinc-900 via-zinc-950 to-[#2E1065]/50 flex items-center justify-center">
                            <div className="h-10 w-10 rounded-full bg-black/50 border border-white/15 flex items-center justify-center text-white/80">
                              <span className="text-sm ml-0.5">▶</span>
                            </div>
                          </div>
                        ) : (
                          <video
                            src={vid.mediaUrl}
                            muted
                            playsInline
                            preload="metadata"
                            className="h-full w-full object-cover"
                          />
                        )
                      ) : (
                        <img
                          src={getLiteImageUrl(vid.mediaUrl, dataSaver)}
                          alt={vid.title}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                          referrerPolicy="no-referrer"
                        />
                      )}
                      <div
                        className={`absolute left-2 px-2 py-0.5 rounded bg-black/70 text-[10px] font-semibold text-white ${
                          canRemix ? 'top-12' : 'top-2'
                        }`}
                      >
                        {vid.category === 'Business' ? 'BUSINESS' : vid.category}
                      </div>
                      <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/85 to-transparent pointer-events-none" />
                      <div className="absolute bottom-2.5 left-2.5 right-2.5 space-y-1">
                        <p className="text-xs font-semibold text-white line-clamp-2">
                          {vid.caption}
                        </p>
                        <div className="flex items-center justify-between gap-1 text-[11px] text-zinc-300">
                          <span className="flex items-center gap-1 min-w-0">
                            <span className="truncate">
                              {creator?.name} {creator ? getCountryFlag(creator.country) : ''}
                            </span>
                            {creator && (
                              <VerifiedBadge
                                followersCount={creator.followersCount}
                                isVerified={creator.isVerified}
                                badgeColor={creator.verificationBadgeColor}
                                size="sm"
                              />
                            )}
                          </span>
                          <span className="flex items-center gap-1 tabular-nums shrink-0">
                            <Heart className="h-3 w-3" />
                            {(vid.likesCount ?? 0).toLocaleString()}
                          </span>
                        </div>
                      </div>
                    {canRemix && (
                      <div className="absolute top-2 left-2 right-2 flex gap-1.5">
                        <button
                          type="button"
                          onClick={(event) => { event.stopPropagation(); onRemixVideo(vid, 'duet'); }}
                          className="min-h-[34px] flex-1 rounded-lg border border-white/20 bg-black/75 px-2 text-[10px] font-bold text-white backdrop-blur"
                        >
                          Duet
                        </button>
                        <button
                          type="button"
                          onClick={(event) => { event.stopPropagation(); onRemixVideo(vid, 'stitch'); }}
                          className="min-h-[34px] flex-1 rounded-lg border border-white/20 bg-black/75 px-2 text-[10px] font-bold text-white backdrop-blur"
                        >
                          Stitch
                        </button>
                      </div>
                    )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};

