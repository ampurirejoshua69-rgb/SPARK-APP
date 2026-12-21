import React, { useMemo, useState } from 'react';
import { Briefcase, Heart, Radio, Search, Star, Users } from 'lucide-react';
import { CATEGORIES, TRENDING_HASHTAGS, TRENDING_SOUNDS } from '../data/seedData';
import { LiveStream, User, VideoCategory, VideoPost } from '../types';
import { VerifiedBadge } from './VerifiedBadge';

interface DiscoverViewProps {
  currentUser: User;
  users: User[];
  videos: VideoPost[];
  liveStreams: LiveStream[];
  initialSearch?: string;
  onJoinLive: (liveId: string) => void;
  onOpenProfile: (userId: string) => void;
  onHireCreator: (userId: string) => void;
  onSelectVideo: () => void;
  onUseSound: (soundId: string) => void;
  onRemixVideo: (video: VideoPost, type: 'duet' | 'stitch') => void;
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
  onSelectVideo,
  onUseSound,
  onRemixVideo,
}) => {
  const [query, setQuery] = useState(initialSearch);
  const [selectedCategory, setSelectedCategory] = useState<'All' | VideoCategory>('All');

  const activeLives = liveStreams.filter((l) => l.isLive);
  const creators = users.filter((u) => u.id !== currentUser.id && u.role === 'creator');

  const q = query.trim().toLowerCase();

  const filteredCreators = creators.filter((c) => {
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.handle.toLowerCase().includes(q) ||
      c.skills.some((s) => s.toLowerCase().includes(q)) ||
      c.bio.toLowerCase().includes(q)
    );
  });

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

  const filteredVideos = videos.filter((v) => {
    const matchesCategory = selectedCategory === 'All' || v.category === selectedCategory;
    if (!matchesCategory) return false;
    if (!q) return true;
    const creator = users.find((u) => u.id === v.creatorId);
    return (
      v.caption.toLowerCase().includes(q) ||
      v.title.toLowerCase().includes(q) ||
      v.hashtags.some((h) => h.toLowerCase().includes(q)) ||
      (creator?.name.toLowerCase().includes(q) ?? false)
    );
  });

  return (
    <div className="h-full w-full overflow-y-auto bg-black text-white px-4 py-5 lg:px-8 lg:py-7">
      <div className="max-w-5xl mx-auto space-y-7 pb-8">
        {/* Search Header */}
        <div className="space-y-4">
          <h1 className="font-display text-2xl font-extrabold tracking-tight">
            Discover Talent &amp; Live
          </h1>

          <div className="relative">
            <Search className="h-4 w-4 text-zinc-500 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search creators, skills, hashtags..."
              className="w-full min-h-[48px] rounded-2xl bg-zinc-900 border border-zinc-800 pl-11 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
            />
          </div>

          {/* Interactive Category Filter Buttons */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {(['All', ...CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  selectedCategory === cat
                    ? 'bg-[#7C3AED] text-white'
                    : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-white'
                }`}
              >
                {cat === 'Business' ? 'BUSINESS' : cat}
              </button>
            ))}
          </div>
        </div>

        {/* Live Now Section */}
        {activeLives.length > 0 && (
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
                const creator = users.find((u) => u.id === live.creatorId);
                if (!creator) return null;
                return (
                  <button
                    key={live.id}
                    type="button"
                    onClick={() => onJoinLive(live.id)}
                    className="group relative rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 hover:border-[#7C3AED] text-left transition-colors"
                  >
                    <div className="aspect-[16/10] relative overflow-hidden">
                      <img
                        src={live.coverImage}
                        alt={live.title}
                        className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
                      <div className="absolute top-3 left-3 flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-red-600 text-[10px] font-extrabold text-white flex items-center gap-1">
                          <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                          LIVE
                        </span>
                        <span className="px-2 py-0.5 rounded bg-black/65 text-[11px] font-medium text-white flex items-center gap-1 tabular-nums">
                          <Users className="h-3 w-3" />
                          {live.viewersCount}
                        </span>
                      </div>
                    </div>
                    <div className="p-3.5 flex items-center gap-3">
                      <img
                        src={creator.avatar}
                        alt={creator.name}
                        className="h-10 w-10 rounded-full object-cover border border-[#7C3AED]"
                        referrerPolicy="no-referrer"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="font-semibold text-sm text-white truncate">
                            {creator.name}
                          </p>
                          <VerifiedBadge followersCount={creator.followersCount} size="sm" />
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

        {/* Trending Hashtags */}
        <section className="space-y-3">
          <h2 className="font-display text-base font-bold text-white">
            Trending Hashtags
          </h2>
          <div className="flex flex-wrap gap-2">
            {TRENDING_HASHTAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setQuery(tag)}
                className="min-h-[38px] px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-[#7C3AED] text-xs font-semibold text-[#C4B5FD] transition-colors"
              >
                {tag}
              </button>
            ))}
          </div>
        </section>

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

        {/* Trending Creators (with Free Hire Me) */}
        <section className="space-y-3">
          <h2 className="font-display text-base font-bold text-white">
            Trending Creators
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredCreators.map((creator) => (
              <div
                key={creator.id}
                className="rounded-2xl bg-zinc-950 border border-zinc-800/90 p-4 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onOpenProfile(creator.id)}
                  className="flex items-center gap-3 min-w-0 text-left flex-1"
                >
                  <img
                    src={creator.avatar}
                    alt={creator.name}
                    className="h-14 w-14 rounded-2xl object-cover border border-zinc-800 shrink-0"
                    referrerPolicy="no-referrer"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="font-display font-bold text-sm text-white truncate">
                        {creator.name}
                      </p>
                      <VerifiedBadge followersCount={creator.followersCount} size="sm" />
                      <span className="text-xs text-amber-400 flex items-center gap-0.5 tabular-nums shrink-0">
                        <Star className="h-3 w-3 fill-amber-400" />
                        {creator.rating.toFixed(1)}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">
                      {creator.skills.join(' · ')}
                    </p>
                    <p className="text-[11px] text-[#A78BFA] font-medium mt-1">
                      Price: Ask in Chat
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onHireCreator(creator.id)}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  <Briefcase className="h-3.5 w-3.5" />
                  BUSINESS
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Video Results Grid */}
        <section className="space-y-3">
          <h2 className="font-display text-base font-bold text-white">
            Explore Videos ({filteredVideos.length})
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {filteredVideos.map((vid) => {
              const creator = users.find((u) => u.id === vid.creatorId);
              const canRemix = !vid.privacy || vid.privacy === 'Everyone' ||
                vid.creatorId === currentUser.id ||
                (vid.privacy === 'Friends' && currentUser.followingIds.includes(vid.creatorId) && (creator?.followingIds.includes(currentUser.id) ?? false));
              return (
                <div
                  key={vid.id}
                  className="relative aspect-[9/16] rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 group"
                >
                  <button
                    type="button"
                    onClick={onSelectVideo}
                    aria-label={`Open ${vid.title}`}
                    className="absolute inset-0 w-full h-full text-left"
                  >
                    {vid.isVideoFile ? (
                      <video src={vid.mediaUrl} muted playsInline className="h-full w-full object-cover" />
                    ) : (
                      <img src={vid.mediaUrl} alt={vid.title} className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300" referrerPolicy="no-referrer" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-transparent to-transparent" />
                    <div className="absolute bottom-2.5 left-2.5 right-2.5 space-y-1">
                      <p className="text-xs font-semibold text-white line-clamp-2">{vid.caption}</p>
                      <div className="flex items-center justify-between text-[11px] text-zinc-300">
                        <span className="truncate">{creator?.name}</span>
                        <span className="flex items-center gap-1 tabular-nums shrink-0">
                          <Heart className="h-3 w-3" />{vid.likesCount.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </button>
                  {canRemix && (
                    <div className="absolute top-2 left-2 right-2 flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => onRemixVideo(vid, 'duet')}
                        className="min-h-[34px] flex-1 rounded-lg border border-white/20 bg-black/75 px-2 text-[10px] font-bold text-white backdrop-blur"
                      >
                        Duet
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemixVideo(vid, 'stitch')}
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
        </section>
      </div>
    </div>
  );
};
