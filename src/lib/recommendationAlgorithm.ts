import { VideoPost } from '../types';
import { syncWatchSignalToSupabase } from './supabase';

const STORAGE_KEY = 'spark_recommendation_preferences_v1';

export interface RecommendationPreferences {
  categoryAffinity: Record<string, number>;
  creatorAffinity: Record<string, number>;
  soundAffinity: Record<string, number>;
  hashtagAffinity: Record<string, number>;
  preferredCategories: string[];
  hiddenCreatorIds: string[];
  blockedCreatorIds: string[];
  notInterestedVideoIds: string[];
  lastHookCategory?: string;
  lastHookCreatorId?: string;
  lastHookHashtags?: string[];
  lastHookSoundId?: string;
  lastUpdated: number;
}

const DEFAULT_PREFERENCES: RecommendationPreferences = {
  categoryAffinity: {
    Dance: 10,
    Comedy: 10,
    Music: 10,
    Fashion: 8,
    Afrobeats: 12,
  },
  creatorAffinity: {},
  soundAffinity: {},
  hashtagAffinity: {},
  preferredCategories: ['Dance', 'Comedy', 'Music', 'Afrobeats'],
  hiddenCreatorIds: [],
  blockedCreatorIds: [],
  notInterestedVideoIds: [],
  lastUpdated: Date.now(),
};

export function loadRecommendationPreferences(): RecommendationPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<RecommendationPreferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      categoryAffinity: {
        ...DEFAULT_PREFERENCES.categoryAffinity,
        ...(parsed.categoryAffinity || {}),
      },
      creatorAffinity: { ...(parsed.creatorAffinity || {}) },
      soundAffinity: { ...(parsed.soundAffinity || {}) },
      hashtagAffinity: { ...(parsed.hashtagAffinity || {}) },
      hiddenCreatorIds: Array.isArray(parsed.hiddenCreatorIds) ? parsed.hiddenCreatorIds : [],
      blockedCreatorIds: Array.isArray(parsed.blockedCreatorIds) ? parsed.blockedCreatorIds : [],
      notInterestedVideoIds: Array.isArray(parsed.notInterestedVideoIds)
        ? parsed.notInterestedVideoIds
        : [],
      preferredCategories:
        Array.isArray(parsed.preferredCategories) && parsed.preferredCategories.length > 0
          ? parsed.preferredCategories
          : DEFAULT_PREFERENCES.preferredCategories,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function saveRecommendationPreferences(prefs: RecommendationPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * TIKTOK ENGAGEMENT ENGINE:
 * - >10s watch triggers a STRONG deep-interest lock on category, hashtags, sound, and creator
 *   so upcoming swipes immediately serve more of those videos.
 * - 5-10s watch gives moderate interest.
 * - <1.5s fast swipe applies a gentle negative signal.
 */
export function recordWatchEvent(
  video: VideoPost,
  durationSec: number,
  completed: boolean
): RecommendationPreferences {
  const prefs = loadRecommendationPreferences();
  const cat = video.category || 'General';
  const creatorId = video.creatorId;

  if (durationSec >= 10) {
    // Strong >10-second TikTok hook boost
    prefs.categoryAffinity[cat] = (prefs.categoryAffinity[cat] || 0) + 30;
    prefs.creatorAffinity[creatorId] = (prefs.creatorAffinity[creatorId] || 0) + 22;
    if (video.soundId) {
      prefs.soundAffinity[video.soundId] = (prefs.soundAffinity[video.soundId] || 0) + 18;
    }
    if (Array.isArray(video.hashtags)) {
      video.hashtags.forEach((tag) => {
        prefs.hashtagAffinity[tag] = (prefs.hashtagAffinity[tag] || 0) + 16;
      });
    }
    prefs.lastHookCategory = cat;
    prefs.lastHookCreatorId = creatorId;
    prefs.lastHookHashtags = Array.isArray(video.hashtags) ? video.hashtags.slice(0, 6) : [];
    prefs.lastHookSoundId = video.soundId;
  } else if (durationSec >= 5) {
    // 5-10s interest boost
    prefs.categoryAffinity[cat] = (prefs.categoryAffinity[cat] || 0) + 10;
    prefs.creatorAffinity[creatorId] = (prefs.creatorAffinity[creatorId] || 0) + 7;
    if (video.soundId) {
      prefs.soundAffinity[video.soundId] = (prefs.soundAffinity[video.soundId] || 0) + 5;
    }
    if (Array.isArray(video.hashtags)) {
      video.hashtags.forEach((tag) => {
        prefs.hashtagAffinity[tag] = (prefs.hashtagAffinity[tag] || 0) + 4;
      });
    }
  } else if (durationSec >= 3) {
    prefs.categoryAffinity[cat] = (prefs.categoryAffinity[cat] || 0) + 3;
    prefs.creatorAffinity[creatorId] = (prefs.creatorAffinity[creatorId] || 0) + 2;
  } else if (durationSec < 1.5 && !completed) {
    prefs.categoryAffinity[cat] = Math.max(-20, (prefs.categoryAffinity[cat] || 0) - 2);
    prefs.creatorAffinity[creatorId] = Math.max(-20, (prefs.creatorAffinity[creatorId] || 0) - 2);
  }

  if (completed) {
    prefs.categoryAffinity[cat] = (prefs.categoryAffinity[cat] || 0) + 12;
    prefs.creatorAffinity[creatorId] = (prefs.creatorAffinity[creatorId] || 0) + 10;
  }

  prefs.lastUpdated = Date.now();
  saveRecommendationPreferences(prefs);
  void syncWatchSignalToSupabase({
    videoId: video.id,
    creatorId: video.creatorId,
    category: cat,
    hashtags: Array.isArray(video.hashtags) ? video.hashtags : [],
    soundId: video.soundId,
    watchSeconds: Math.max(0, Math.round(durationSec)),
    completed,
    skippedQuickly: durationSec < 1.5 && !completed,
  });
  return prefs;
}

export function recordInteraction(
  video: VideoPost,
  action: 'like' | 'comment' | 'share' | 'save' | 'follow' | 'business'
): RecommendationPreferences {
  const prefs = loadRecommendationPreferences();
  const cat = video.category || 'General';
  const creatorId = video.creatorId;

  const weights: Record<string, { cat: number; creator: number }> = {
    like: { cat: 22, creator: 18 },
    comment: { cat: 14, creator: 12 },
    share: { cat: 16, creator: 14 },
    save: { cat: 16, creator: 14 },
    follow: { cat: 12, creator: 28 },
    business: { cat: 12, creator: 18 },
  };

  const w = weights[action] || { cat: 6, creator: 6 };
  prefs.categoryAffinity[cat] = (prefs.categoryAffinity[cat] || 0) + w.cat;
  prefs.creatorAffinity[creatorId] = (prefs.creatorAffinity[creatorId] || 0) + w.creator;

  if (action === 'like' || action === 'save' || action === 'share') {
    if (video.soundId) {
      prefs.soundAffinity[video.soundId] = (prefs.soundAffinity[video.soundId] || 0) + 14;
    }
    if (Array.isArray(video.hashtags)) {
      video.hashtags.forEach((tag) => {
        prefs.hashtagAffinity[tag] = (prefs.hashtagAffinity[tag] || 0) + 12;
      });
    }
    prefs.lastHookCategory = cat;
    prefs.lastHookCreatorId = creatorId;
    prefs.lastHookHashtags = Array.isArray(video.hashtags) ? video.hashtags.slice(0, 6) : [];
    prefs.lastHookSoundId = video.soundId;
  }

  prefs.lastUpdated = Date.now();
  saveRecommendationPreferences(prefs);
  void syncWatchSignalToSupabase({
    videoId: video.id,
    creatorId: video.creatorId,
    category: cat,
    hashtags: Array.isArray(video.hashtags) ? video.hashtags : [],
    soundId: video.soundId,
    liked: action === 'like' ? true : undefined,
    commented: action === 'comment' ? true : undefined,
    shared: action === 'share' ? true : undefined,
    saved: action === 'save' ? true : undefined,
    followedCreator: action === 'follow' ? true : undefined,
  });
  return prefs;
}

export function markNotInterested(video: VideoPost): RecommendationPreferences {
  const prefs = loadRecommendationPreferences();
  if (!prefs.notInterestedVideoIds.includes(video.id)) {
    prefs.notInterestedVideoIds.push(video.id);
  }
  const cat = video.category || 'General';
  prefs.categoryAffinity[cat] = (prefs.categoryAffinity[cat] || 0) - 18;
  if (Array.isArray(video.hashtags)) {
    video.hashtags.forEach((tag) => {
      prefs.hashtagAffinity[tag] = (prefs.hashtagAffinity[tag] || 0) - 8;
    });
  }
  if (prefs.lastHookCategory === cat) {
    prefs.lastHookCategory = undefined;
  }
  prefs.lastUpdated = Date.now();
  saveRecommendationPreferences(prefs);
  void syncWatchSignalToSupabase({
    videoId: video.id,
    creatorId: video.creatorId,
    category: cat,
    hashtags: Array.isArray(video.hashtags) ? video.hashtags : [],
    soundId: video.soundId,
    notInterested: true,
  });
  return prefs;
}

export function hideCreator(creatorId: string): RecommendationPreferences {
  const prefs = loadRecommendationPreferences();
  if (!prefs.hiddenCreatorIds.includes(creatorId)) {
    prefs.hiddenCreatorIds.push(creatorId);
  }
  prefs.creatorAffinity[creatorId] = -100;
  prefs.lastUpdated = Date.now();
  saveRecommendationPreferences(prefs);
  return prefs;
}

export function blockCreator(creatorId: string): RecommendationPreferences {
  const prefs = loadRecommendationPreferences();
  if (!prefs.blockedCreatorIds.includes(creatorId)) {
    prefs.blockedCreatorIds.push(creatorId);
  }
  prefs.creatorAffinity[creatorId] = -200;
  prefs.lastUpdated = Date.now();
  saveRecommendationPreferences(prefs);
  return prefs;
}

export function setPreferredCategories(categories: string[]): RecommendationPreferences {
  const prefs = loadRecommendationPreferences();
  prefs.preferredCategories = categories;
  categories.forEach((cat) => {
    prefs.categoryAffinity[cat] = (prefs.categoryAffinity[cat] || 0) + 15;
  });
  prefs.lastUpdated = Date.now();
  saveRecommendationPreferences(prefs);
  return prefs;
}

export function recordSearchInterest(
  term: string,
  matchedCategory?: string
): RecommendationPreferences {
  const prefs = loadRecommendationPreferences();
  const clean = term.trim().toLowerCase();
  if (!clean) return prefs;

  if (matchedCategory) {
    prefs.categoryAffinity[matchedCategory] = (prefs.categoryAffinity[matchedCategory] || 0) + 12;
  }

  const categoryKeywords: Record<string, string[]> = {
    Music: ['music', 'song', 'beat', 'afrobeats', 'amapiano', 'gospel', 'singer', 'studio'],
    Comedy: ['comedy', 'funny', 'laugh', 'skit', 'mc', 'joke'],
    Business: ['business', 'hire', 'worker', 'freelance', 'agency', 'brand'],
    Fashion: ['fashion', 'style', 'couture', 'outfit', 'tailor'],
    Beauty: ['beauty', 'makeup', 'glam', 'hair', 'skin'],
    Dance: ['dance', 'choreo', 'routine'],
    Technology: ['tech', 'software', 'code', 'app', 'developer'],
    Construction: ['construction', 'builder', 'plumbing', 'mason'],
    Agriculture: ['agriculture', 'farm', 'agro', 'crops'],
    Engineering: ['engineer', 'civil', 'electrical', 'solar'],
    Food: ['food', 'cook', 'chef', 'bakery'],
    Sports: ['sport', 'football', 'fitness', 'gym'],
    Education: ['teach', 'tutor', 'school', 'education'],
    Travel: ['travel', 'tour', 'safari', 'hotel'],
    'Professional services': ['service', 'consultant', 'designer', 'photographer', 'lawyer'],
  };

  Object.entries(categoryKeywords).forEach(([cat, words]) => {
    if (words.some((w) => clean.includes(w) || w.includes(clean))) {
      prefs.categoryAffinity[cat] = (prefs.categoryAffinity[cat] || 0) + 12;
    }
  });

  prefs.hashtagAffinity[`#${clean.replace(/[^a-z0-9]/g, '')}`] =
    (prefs.hashtagAffinity[`#${clean.replace(/[^a-z0-9]/g, '')}`] || 0) + 8;

  prefs.lastUpdated = Date.now();
  saveRecommendationPreferences(prefs);
  return prefs;
}

export function getBlockedAndHiddenIds(): {
  hiddenCreatorIds: string[];
  blockedCreatorIds: string[];
  notInterestedVideoIds: string[];
} {
  const prefs = loadRecommendationPreferences();
  return {
    hiddenCreatorIds: prefs.hiddenCreatorIds,
    blockedCreatorIds: prefs.blockedCreatorIds,
    notInterestedVideoIds: prefs.notInterestedVideoIds,
  };
}

export function resetRecommendations(): RecommendationPreferences {
  const fresh: RecommendationPreferences = {
    ...DEFAULT_PREFERENCES,
    categoryAffinity: { ...DEFAULT_PREFERENCES.categoryAffinity },
    creatorAffinity: {},
    soundAffinity: {},
    hashtagAffinity: {},
    hiddenCreatorIds: [],
    blockedCreatorIds: [],
    notInterestedVideoIds: [],
    lastHookCategory: undefined,
    lastHookCreatorId: undefined,
    lastHookHashtags: undefined,
    lastHookSoundId: undefined,
    lastUpdated: Date.now(),
  };
  saveRecommendationPreferences(fresh);
  return fresh;
}

function scoreVideo(
  video: VideoPost,
  prefs: RecommendationPreferences,
  creatorVideoCounts: Map<string, number>,
  followingSet: Set<string>
): number {
  let score = 0;

  // 1. Base engagement
  const likes = Number(video.likesCount || 0);
  const views = Number(video.viewsCount || 0);
  score += Math.log10(1 + likes) * 3;
  score += Math.log10(1 + views) * 2;

  // 2. Category Affinity
  const cat = video.category || 'General';
  const catAff = prefs.categoryAffinity[cat] || 0;
  score += catAff * 2.6;

  if (prefs.preferredCategories.includes(cat)) {
    score += 18;
  }

  // 3. Active >10s watch / Like Hook Bonus (instant TikTok-style feed adaptation)
  if (prefs.lastHookCategory && cat === prefs.lastHookCategory) {
    score += 36;
  }
  if (prefs.lastHookCreatorId && video.creatorId === prefs.lastHookCreatorId) {
    score += 24;
  }
  if (prefs.lastHookSoundId && video.soundId === prefs.lastHookSoundId) {
    score += 22;
  }
  if (
    Array.isArray(prefs.lastHookHashtags) &&
    prefs.lastHookHashtags.length > 0 &&
    Array.isArray(video.hashtags)
  ) {
    const overlap = video.hashtags.filter((t) => prefs.lastHookHashtags?.includes(t)).length;
    score += overlap * 18;
  }

  // 4. Followed Creator Boost (blend followed accounts into For You like TikTok)
  if (followingSet.has(video.creatorId)) {
    score += 38;
  }

  // 5. Creator Affinity
  const crAff = prefs.creatorAffinity[video.creatorId] || 0;
  score += crAff * 2.0;

  // 6. Hashtag Affinity
  if (Array.isArray(video.hashtags)) {
    video.hashtags.forEach((tag) => {
      score += (prefs.hashtagAffinity[tag] || 0) * 1.5;
    });
  }

  // 7. Sound Affinity
  if (video.soundId && prefs.soundAffinity[video.soundId]) {
    score += prefs.soundAffinity[video.soundId] * 2.0;
  }

  // 8. Fair discovery boost for new creators
  const totalByCreator = creatorVideoCounts.get(video.creatorId) || 1;
  if (totalByCreator <= 2) {
    score += 8;
  }

  // 9. Boosted Video promotion
  if (video.isBoosted) {
    score += 28;
  }

  return score;
}

export interface FeedCountryContext {
  viewerCountry?: string;
  creatorCountryById?: Record<string, string | undefined>;
}

export function normalizeCountryName(country?: string | null): string {
  return (country || '').trim().toLowerCase();
}

function buildDiverseQueue(
  videos: VideoPost[],
  followingSet: Set<string>
): VideoPost[] {
  const ranked: VideoPost[] = [];
  const remaining = [...videos];

  while (remaining.length > 0) {
    let candidateIndex = 0;
    const lastVideo = ranked[ranked.length - 1];
    const secondLastVideo = ranked[ranked.length - 2];

    // Every 4th video, prefer picking a followed-account video if available (like TikTok)
    const shouldSurfaceFollowed = followingSet.size > 0 && ranked.length % 4 === 2;
    if (shouldSurfaceFollowed) {
      const followedIdx = remaining.findIndex(
        (v) =>
          followingSet.has(v.creatorId) &&
          (!lastVideo || v.creatorId !== lastVideo.creatorId)
      );
      if (followedIdx !== -1) {
        const [chosen] = remaining.splice(followedIdx, 1);
        ranked.push(chosen);
        continue;
      }
    }

    for (let i = 0; i < remaining.length; i++) {
      const v = remaining[i];
      const sameCreatorAsLast = lastVideo && v.creatorId === lastVideo.creatorId;
      const sameCategoryStreak =
        lastVideo &&
        secondLastVideo &&
        v.category === lastVideo.category &&
        v.category === secondLastVideo.category;

      if (!sameCreatorAsLast && !sameCategoryStreak) {
        candidateIndex = i;
        break;
      }
    }

    const [chosen] = remaining.splice(candidateIndex, 1);
    ranked.push(chosen);
  }

  return ranked;
}

/**
 * Ranks videos according to the TikTok For You algorithm:
 * - Filters out blocked/hidden creators and "Not Interested" videos
 * - Boosts videos matching >10s watch sessions, likes, and followed accounts
 * - When viewerCountry is provided, mixes ~80% local posts (4) with ~20% trending/other-country posts (1)
 * - Never leaves the feed empty: fills from the other pool whenever one pool runs out
 * - Enforces diversity (no same creator back-to-back, max 2 consecutive same topic)
 */
export function rankVideosForYou(
  videos: VideoPost[],
  _currentUserId?: string,
  userPrefs?: RecommendationPreferences,
  followingIds: string[] = [],
  countryContext?: FeedCountryContext
): VideoPost[] {
  const prefs = userPrefs || loadRecommendationPreferences();
  const followingSet = new Set(followingIds);

  const eligible = videos.filter((v) => {
    if (prefs.blockedCreatorIds.includes(v.creatorId)) return false;
    if (prefs.hiddenCreatorIds.includes(v.creatorId)) return false;
    if (prefs.notInterestedVideoIds.includes(v.id)) return false;
    return true;
  });

  if (eligible.length <= 1) return eligible;

  const counts = new Map<string, number>();
  eligible.forEach((v) => {
    counts.set(v.creatorId, (counts.get(v.creatorId) || 0) + 1);
  });

  const scored = eligible.map((video) => ({
    video,
    score: scoreVideo(video, prefs, counts, followingSet),
  }));

  scored.sort((a, b) => b.score - a.score);

  const viewerCountryNorm = normalizeCountryName(countryContext?.viewerCountry);
  if (!viewerCountryNorm) {
    return buildDiverseQueue(
      scored.map((s) => s.video),
      followingSet
    );
  }

  const creatorMap = countryContext?.creatorCountryById || {};
  const primaryRaw: VideoPost[] = [];
  const otherTrendingRaw: VideoPost[] = [];

  for (const s of scored) {
    const postCountryNorm = normalizeCountryName(
      s.video.country || creatorMap[s.video.creatorId]
    );
    const isFromViewerCountry = Boolean(postCountryNorm && postCountryNorm === viewerCountryNorm);
    const isFromFollowedCreator = followingSet.has(s.video.creatorId);
    if (isFromViewerCountry || isFromFollowedCreator) {
      primaryRaw.push(s.video);
    } else {
      otherTrendingRaw.push(s.video);
    }
  }

  // Sort the 20% other-country pool by trending engagement (views + likes)
  otherTrendingRaw.sort((a, b) => {
    const aTrend =
      Number(a.viewsCount || 0) +
      Number(a.likesCount || 0) * 2 +
      Number(a.completionsCount || 0) * 3 +
      (a.isBoosted ? 1000 : 0);
    const bTrend =
      Number(b.viewsCount || 0) +
      Number(b.likesCount || 0) * 2 +
      Number(b.completionsCount || 0) * 3 +
      (b.isBoosted ? 1000 : 0);
    return bTrend - aTrend;
  });

  // If all videos are in one pool, return diverse queue directly (never empty!)
  if (primaryRaw.length === 0) {
    return buildDiverseQueue(otherTrendingRaw, followingSet);
  }
  if (otherTrendingRaw.length === 0) {
    return buildDiverseQueue(primaryRaw, followingSet);
  }

  const primaryQueue = buildDiverseQueue(primaryRaw, followingSet);
  const otherTrendingQueue = buildDiverseQueue(otherTrendingRaw, new Set());

  // Mix 4 local/followed posts (~80%) followed by 1 trending other-country post (~20%)
  const mixed: VideoPost[] = [];
  let primaryIdx = 0;
  let otherIdx = 0;
  while (primaryIdx < primaryQueue.length || otherIdx < otherTrendingQueue.length) {
    for (let k = 0; k < 4 && primaryIdx < primaryQueue.length; k++) {
      mixed.push(primaryQueue[primaryIdx++]);
    }
    if (otherIdx < otherTrendingQueue.length) {
      mixed.push(otherTrendingQueue[otherIdx++]);
    }
    // If local/followed posts ran out, fill the rest with trending other-country posts so feed stays full
    if (primaryIdx >= primaryQueue.length && otherIdx < otherTrendingQueue.length) {
      while (otherIdx < otherTrendingQueue.length) {
        mixed.push(otherTrendingQueue[otherIdx++]);
      }
    }
  }

  return mixed;
}

/**
 * Returns an infinite sequence of videos for TikTok-like non-stop vertical swiping.
 * Re-indexes and cycles pools with diversity so there is NEVER an "end of feed" stop.
 */
export function buildInfiniteFeedList(rankedVideos: VideoPost[], cycles = 10): VideoPost[] {
  const seen = new Set<string>();
  const uniqueRanked: VideoPost[] = [];
  for (const item of rankedVideos) {
    const baseId = item.id.replace(/-cyc\d+$/, '');
    if (!seen.has(baseId)) {
      seen.add(baseId);
      uniqueRanked.push({ ...item, id: baseId });
    }
  }

  if (uniqueRanked.length === 0) return [];
  if (uniqueRanked.length === 1) return uniqueRanked;

  const usedIds = new Set<string>();
  const result: VideoPost[] = [];
  for (let c = 0; c < cycles; c++) {
    for (let i = 0; i < uniqueRanked.length; i++) {
      const base = uniqueRanked[i];
      let cyc = c;
      let candidateId = cyc === 0 ? base.id : `${base.id}-cyc${cyc}`;
      while (usedIds.has(candidateId)) {
        cyc += 1;
        candidateId = `${base.id}-cyc${cyc}`;
      }
      usedIds.add(candidateId);
      result.push(
        candidateId === base.id
          ? base
          : {
              ...base,
              id: candidateId,
            }
      );
    }
  }
  return result;
}

/**
 * Instant queue re-ranker (>10s watch, likes, and followed accounts):
 * Preserves already-watched / current video(s) and re-ranks only the unseen upcoming items
 * so swiping next immediately brings more videos matching the user's interests & followed accounts.
 */
export function rerankUpcomingFeed(
  upcomingVideos: VideoPost[],
  currentUserId?: string,
  userPrefs?: RecommendationPreferences,
  existingIds?: Set<string>,
  followingIds: string[] = [],
  countryContext?: FeedCountryContext
): VideoPost[] {
  if (upcomingVideos.length === 0) return [];
  const prefs = userPrefs || loadRecommendationPreferences();
  const seenBaseIds = new Set<string>();
  const dedupedBase: VideoPost[] = [];
  for (const item of upcomingVideos) {
    const baseId = item.id.replace(/-cyc\d+$/, '');
    if (!seenBaseIds.has(baseId)) {
      seenBaseIds.add(baseId);
      dedupedBase.push({ ...item, id: baseId });
    }
  }
  const rankedBase = rankVideosForYou(
    dedupedBase,
    currentUserId,
    prefs,
    followingIds,
    countryContext
  );
  const totalCycles = Math.max(
    3,
    Math.ceil(upcomingVideos.length / Math.max(1, rankedBase.length))
  );
  const usedIds = new Set<string>(existingIds ? Array.from(existingIds) : []);
  const result: VideoPost[] = [];
  for (let c = 0; c < totalCycles; c++) {
    for (let i = 0; i < rankedBase.length; i++) {
      const base = rankedBase[i];
      let cyc = c;
      let candidateId = cyc === 0 ? base.id : `${base.id}-cyc${cyc}`;
      while (usedIds.has(candidateId)) {
        cyc += 1;
        candidateId = `${base.id}-cyc${cyc}`;
      }
      usedIds.add(candidateId);
      result.push({ ...base, id: candidateId });
    }
  }
  return result;
}
