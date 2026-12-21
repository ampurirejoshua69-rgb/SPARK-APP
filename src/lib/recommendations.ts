import { VideoPost } from '../types';

export interface VideoWatchSignal {
  videoId: string;
  creatorId: string;
  category: string;
  hashtags: string[];
  soundId?: string;
  watchSeconds: number;
  watchPercentage: number;
  completed: boolean;
  rewatchCount: number;
  skippedQuickly: boolean;
  liked: boolean;
  commented: boolean;
  shared: boolean;
  saved: boolean;
  followedCreator: boolean;
  notInterested: boolean;
  impressions: number;
  lastWatchedAt: number;
}

type SignalMap = Record<string, VideoWatchSignal>;
const STORAGE_PREFIX = 'spark_recommendation_signals_v1:';

function storageKey(userId: string) {
  return `${STORAGE_PREFIX}${userId}`;
}

export function readWatchSignals(userId: string): SignalMap {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    return raw ? (JSON.parse(raw) as SignalMap) : {};
  } catch {
    return {};
  }
}

function writeSignals(userId: string, signals: SignalMap) {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(signals));
  } catch {
    // Keep the feed usable if browser storage is full or unavailable.
  }
}

function updateSignal(
  userId: string,
  video: VideoPost,
  patch: Partial<VideoWatchSignal>
) {
  const signals = readWatchSignals(userId);
  const previous = signals[video.id];
  signals[video.id] = {
    videoId: video.id,
    creatorId: video.creatorId,
    category: video.category,
    hashtags: video.hashtags || [],
    soundId: video.soundId,
    watchSeconds: 0,
    watchPercentage: 0,
    completed: false,
    rewatchCount: 0,
    skippedQuickly: false,
    liked: false,
    commented: false,
    shared: false,
    saved: false,
    followedCreator: false,
    notInterested: false,
    impressions: 0,
    lastWatchedAt: Date.now(),
    ...previous,
    ...patch,
    lastWatchedAt: Date.now(),
  };
  writeSignals(userId, signals);
}

export function recordVideoImpression(userId: string, video: VideoPost) {
  const previous = readWatchSignals(userId)[video.id];
  updateSignal(userId, video, {
    impressions: (previous?.impressions || 0) + 1,
    rewatchCount: previous && previous.impressions > 0
      ? previous.rewatchCount + 1
      : previous?.rewatchCount || 0,
  });
}

export function recordWatchTime(userId: string, video: VideoPost, seconds = 1) {
  if (seconds <= 0) return;
  const previous = readWatchSignals(userId)[video.id];
  updateSignal(userId, video, {
    watchSeconds: (previous?.watchSeconds || 0) + seconds,
    skippedQuickly: false,
  });
}

export function recordWatchProgress(userId: string, video: VideoPost, percentage: number) {
  const previous = readWatchSignals(userId)[video.id];
  if (Math.floor(percentage) <= Math.floor(previous?.watchPercentage || 0)) return;
  updateSignal(userId, video, {
    watchPercentage: Math.max(previous?.watchPercentage || 0, Math.min(100, percentage)),
  });
}

export function recordVideoCompletion(userId: string, video: VideoPost) {
  updateSignal(userId, video, { completed: true });
}

export function recordQuickSkip(userId: string, video: VideoPost, seconds: number) {
  if (seconds < 2) updateSignal(userId, video, { skippedQuickly: true });
}

export function recordVideoAction(
  userId: string,
  video: VideoPost,
  action: 'liked' | 'commented' | 'shared' | 'saved' | 'followedCreator' | 'notInterested',
  value = true
) {
  updateSignal(userId, video, { [action]: value } as Partial<VideoWatchSignal>);
}

function engagementScore(video: VideoPost) {
  return Math.min(video.likesCount, 10000) * 0.002
    + Math.min(video.sharesCount, 3000) * 0.012
    + Math.min(video.comments.length, 1000) * 0.02
    + (video.isBoosted ? 3 : 0);
}

function freshnessScore(createdAt: string) {
  const value = createdAt.toLowerCase();
  if (value.includes('just now') || value.includes('minute')) return 6;
  const hours = value.match(/(\d+)\s*h/);
  if (hours) return Math.max(0, 6 - Number(hours[1]) * 0.3);
  const days = value.match(/(\d+)\s*d/);
  if (days) return Math.max(0, 3 - Number(days[1]) * 0.5);
  return 1;
}

function personalScore(video: VideoPost, signals: SignalMap) {
  const own = signals[video.id];
  if (own?.notInterested) return -1000;

  let score = 0;
  if (own) {
    if (own.watchSeconds >= 10) score += 12;
    if (own.watchPercentage >= 90) score += 8;
    if (own.completed) score += 16;
    score += Math.min(own.rewatchCount, 3) * 5;
    if (own.liked) score += 8;
    if (own.commented) score += 10;
    if (own.shared) score += 9;
    if (own.saved) score += 8;
    if (own.followedCreator) score += 7;
    if (own.skippedQuickly) score -= 22;
  }

  const history = Object.values(signals).filter((item) =>
    item.notInterested || item.skippedQuickly ||
    item.watchSeconds >= 10 || item.completed || item.liked || item.saved
  );
  for (const item of history) {
    if (item.videoId === video.id) continue;
    const negative = item.notInterested || item.skippedQuickly;
    const direction = negative ? -1 : 1;
    if (item.category === video.category) score += 5 * direction;
    if (video.soundId && item.soundId === video.soundId) score += 6 * direction;
    const sharedTags = video.hashtags.filter((tag) => item.hashtags.includes(tag)).length;
    score += Math.min(sharedTags, 3) * 2 * direction;
    if (item.creatorId === video.creatorId) score += 2 * direction;
  }

  return score;
}

export function rankForYouVideos(
  videos: VideoPost[],
  userId: string,
  followingIds: string[]
): VideoPost[] {
  const signals = readWatchSignals(userId);
  const ranked = videos
    .filter((video) => !signals[video.id]?.notInterested)
    .map((video) => ({
      video,
      score: engagementScore(video) + personalScore(video, signals)
        + freshnessScore(video.createdAt)
        + (!Object.values(signals).some((signal) => signal.creatorId === video.creatorId) ? 3 : 0)
        + (video.isBoosted ? 2 : 0),
    }))
    .sort((a, b) => b.score - a.score);

  // New creators and new uploads receive a discovery lift so the feed does not
  // become a closed loop around the user's existing watch history.
  const candidates = ranked.map((item) => item.video);
  const result: VideoPost[] = [];
  const remaining = [...candidates];
  let lastCreator = '';
  let creatorRun = 0;
  while (remaining.length) {
    let pickIndex = remaining.findIndex((video) =>
      video.creatorId !== lastCreator || creatorRun < 2
    );
    if (pickIndex < 0) pickIndex = 0;

    // Periodically insert a creator the user does not follow, where possible.
    if (result.length > 0 && result.length % 5 === 4) {
      const discoveryIndex = remaining.findIndex((video) =>
        !followingIds.includes(video.creatorId) && video.creatorId !== lastCreator
      );
      if (discoveryIndex >= 0) pickIndex = discoveryIndex;
    }

    const [picked] = remaining.splice(pickIndex, 1);
    result.push(picked);
    if (picked.creatorId === lastCreator) creatorRun += 1;
    else {
      lastCreator = picked.creatorId;
      creatorRun = 1;
    }
  }

  return result;
}
