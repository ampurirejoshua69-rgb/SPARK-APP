import React, { useEffect, useRef, useState } from 'react';
import {
  Coins,
  Gem,
  Gift,
  Heart,
  Radio,
  Send,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { GIFTS, UGX_PER_COIN } from '../data/seedData';
import { formatMoneyFromUgx } from '../lib/currency';
import { GiftId, LiveStream, User } from '../types';
import { VerifiedBadge } from './VerifiedBadge';

interface LiveStreamViewProps {
  stream: LiveStream;
  creator: User;
  currentUser: User;
  isHost: boolean;
  onClose: () => void;
  onEndLive: (liveId: string) => void;
  onSendHeart: (liveId: string) => void;
  onSendComment: (liveId: string, text: string) => void;
  onSendGift: (liveId: string, giftId: GiftId) => boolean;
  onOpenWallet: () => void;
}

interface FloatingHeart {
  id: number;
  offsetX: number;
  color: string;
}

interface GiftBurst {
  id: number;
  emoji: string;
  name: string;
  totalCoins: number;
  creatorShare: number;
  sparkShare: number;
  senderName: string;
}

export const LiveStreamView: React.FC<LiveStreamViewProps> = ({
  stream,
  creator,
  currentUser,
  isHost,
  onClose,
  onEndLive,
  onSendHeart,
  onSendComment,
  onSendGift,
  onOpenWallet,
}) => {
  const [showGiftSheet, setShowGiftSheet] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [floatingHearts, setFloatingHearts] = useState<FloatingHeart[]>([]);
  const [giftBurst, setGiftBurst] = useState<GiftBurst | null>(null);
  const [endedSummary, setEndedSummary] = useState<LiveStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!isHost) return;
    let cancelled = false;
    if (navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            frameRate: { ideal: 60, min: 24 },
          },
          audio: false,
        })
        .catch(() =>
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          })
        )
        .catch(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }))
        .then((mediaStream) => {
          if (cancelled) {
            mediaStream.getTracks().forEach((t) => t.stop());
            return;
          }
          mediaStreamRef.current = mediaStream;
          if (videoRef.current) {
            videoRef.current.srcObject = mediaStream;
            videoRef.current.muted = true;
            videoRef.current.play().catch(() => {});
          }
          setCameraActive(true);
        })
        .catch(() => {
          setCameraActive(false);
        });
    }
    return () => {
      cancelled = true;
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [isHost]);

  useEffect(() => {
    if (isHost && cameraActive && videoRef.current && mediaStreamRef.current) {
      if (videoRef.current.srcObject !== mediaStreamRef.current) {
        videoRef.current.srcObject = mediaStreamRef.current;
      }
      videoRef.current.muted = true;
      videoRef.current.play().catch(() => {});
    }
  }, [isHost, cameraActive]);

  const spawnFloatingHeart = () => {
    onSendHeart(stream.id);
    const id = Date.now() + Math.random();
    const colors = ['#FB7185', '#7C3AED', '#A78BFA', '#F43F5E'];
    const color = colors[Math.floor(Math.random() * colors.length)];
    const offsetX = Math.floor(Math.random() * 54) - 27;
    setFloatingHearts((prev) => [...prev, { id, offsetX, color }]);
    setTimeout(() => {
      setFloatingHearts((prev) => prev.filter((h) => h.id !== id));
    }, 1900);
  };

  const handleGiftClick = (giftId: GiftId) => {
    const gift = GIFTS.find((g) => g.id === giftId);
    if (!gift) return;
    if (currentUser.coins < gift.coins) {
      return;
    }
    const ok = onSendGift(stream.id, giftId);
    if (ok) {
      const half = Math.floor(gift.coins / 2);
      setShowGiftSheet(false);
      setGiftBurst({
        id: Date.now(),
        emoji: gift.emoji,
        name: gift.name,
        totalCoins: gift.coins,
        creatorShare: half,
        sparkShare: gift.coins - half,
        senderName: currentUser.name,
      });
      setTimeout(() => {
        setGiftBurst(null);
      }, 3200);
    }
  };

  const handleFinishLive = () => {
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    setEndedSummary({ ...stream, isLive: false });
    onEndLive(stream.id);
  };

  const formatDuration = (startedAt: number) => {
    const seconds = Math.max(12, Math.floor((Date.now() - startedAt) / 1000));
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  if (endedSummary) {
    const creatorUgx = endedSummary.diamondsEarned * UGX_PER_COIN;
    const sparkUgx = endedSummary.sparkEarned * UGX_PER_COIN;

    return (
      <div className="fixed inset-0 z-50 bg-black text-white flex items-center justify-center p-5">
        <div className="w-full max-w-md rounded-3xl bg-zinc-950 border border-zinc-800 p-6 space-y-6">
          <div className="text-center space-y-1.5">
            <div className="h-14 w-14 rounded-2xl bg-[#7C3AED]/20 border border-[#7C3AED]/40 flex items-center justify-center mx-auto mb-3">
              <Sparkles className="h-7 w-7 text-[#A78BFA]" />
            </div>
            <h2 className="font-display text-2xl font-extrabold text-white">Live Ended</h2>
            <p className="text-xs text-zinc-400">{endedSummary.title}</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-3.5">
              <p className="text-xs text-zinc-400">Duration</p>
              <p className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
                {formatDuration(endedSummary.startedAt)}
              </p>
            </div>
            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-3.5">
              <p className="text-xs text-zinc-400">Peak Viewers</p>
              <p className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
                {endedSummary.peakViewers.toLocaleString()}
              </p>
            </div>
            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-3.5">
              <p className="text-xs text-zinc-400">Hearts</p>
              <p className="font-mono text-xl font-bold text-rose-400 mt-1 tabular-nums">
                {endedSummary.heartsCount.toLocaleString()}
              </p>
            </div>
            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-3.5">
              <p className="text-xs text-zinc-400">Total Gifts</p>
              <p className="font-mono text-xl font-bold text-amber-400 mt-1 tabular-nums">
                {endedSummary.giftsCount.toLocaleString()}
              </p>
            </div>
          </div>

          {/* 50 / 50 Split Summary */}
          <div className="rounded-2xl bg-[#7C3AED]/10 border border-[#7C3AED]/30 p-4 space-y-3">
            <p className="text-xs font-semibold text-[#C4B5FD]">
              50/50 Live Gift Revenue Split
            </p>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-zinc-400">Creator Earned (50%)</p>
                <p className="font-mono text-lg font-bold text-white tabular-nums">
                  {endedSummary.diamondsEarned.toLocaleString()} Diamonds
                </p>
              </div>
              <p className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                {formatMoneyFromUgx(creatorUgx, currentUser.country)}
              </p>
            </div>
            <div className="border-t border-white/10 pt-2.5 flex items-center justify-between">
              <div>
                <p className="text-xs text-zinc-400">SPARK Earned (50%)</p>
                <p className="font-mono text-lg font-bold text-[#A78BFA] tabular-nums">
                  {endedSummary.sparkEarned.toLocaleString()} Coins
                </p>
              </div>
              <p className="font-mono text-sm font-bold text-zinc-300 tabular-nums">
                {formatMoneyFromUgx(sparkUgx, currentUser.country)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-sm transition-colors"
          >
            Back to SPARK
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex items-center justify-center">
      <div className="relative h-full w-full lg:max-w-[460px] lg:h-[calc(100dvh-28px)] lg:rounded-3xl overflow-hidden bg-zinc-950 lg:border lg:border-zinc-800 flex flex-col">
        {/* Camera / Live Stage Layer */}
        <div className="absolute inset-0">
          {isHost && (
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              onLoadedMetadata={(e) => {
                e.currentTarget.muted = true;
                e.currentTarget.play().catch(() => {});
              }}
              className="h-full w-full object-cover scale-x-[-1] brightness-[1.16] contrast-[1.03] saturate-[1.06]"
            />
          )}
          {(!isHost || !cameraActive) && (
            <img
              src={stream.coverImage}
              alt={stream.title}
              className="h-full w-full object-cover brightness-[1.16] contrast-[1.03] saturate-[1.06] animate-video-motion"
              referrerPolicy="no-referrer"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20" />
        </div>

        {/* Top Live Header */}
        <div className="relative z-20 px-4 pt-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            {/* Creator Info + RED Pulsing LIVE badge */}
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={creator.avatar}
                alt={creator.name}
                className="h-10 w-10 rounded-full object-cover border-2 border-[#7C3AED] shrink-0"
                referrerPolicy="no-referrer"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="font-display text-sm font-bold text-white truncate">
                    {creator.name}
                  </p>
                  <VerifiedBadge followersCount={creator.followersCount} size="sm" />
                  <span className="px-2 py-0.5 rounded bg-red-600 text-[10px] font-extrabold text-white flex items-center gap-1 shrink-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                    LIVE
                  </span>
                </div>
                <p className="text-[11px] text-zinc-300 truncate">{stream.title}</p>
              </div>
            </div>

            {/* Viewers + Close/End */}
            <div className="flex items-center gap-2 shrink-0">
              <div className="px-2.5 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center gap-1.5 text-xs font-semibold tabular-nums">
                <Users className="h-3.5 w-3.5 text-zinc-300" />
                {stream.viewersCount.toLocaleString()}
              </div>
              {isHost ? (
                <button
                  type="button"
                  onClick={handleFinishLive}
                  className="min-h-[38px] px-3 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-bold text-white"
                >
                  End Live
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Leave live"
                  className="min-h-[40px] min-w-[40px] rounded-full bg-black/55 backdrop-blur-md flex items-center justify-center text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              )}
            </div>
          </div>

          {/* Diamonds & Spark 50/50 Revenue Counters + User Coin Balance */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-xs">
              <Gem className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span className="font-mono font-bold text-white tabular-nums">
                {stream.diamondsEarned.toLocaleString()}
              </span>
              <span className="text-zinc-400">Diamonds (50%)</span>
              <span className="text-zinc-600">·</span>
              <span className="font-mono font-semibold text-[#C4B5FD] tabular-nums">
                Spark {stream.sparkEarned.toLocaleString()}
              </span>
            </div>

            <button
              type="button"
              onClick={onOpenWallet}
              className="px-2.5 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-amber-400/30 flex items-center gap-1.5 text-xs font-bold text-amber-300 hover:border-amber-400 transition-colors"
            >
              <Coins className="h-3.5 w-3.5 text-amber-400" />
              <span className="font-mono tabular-nums">{currentUser.coins.toLocaleString()}</span>
            </button>
          </div>
        </div>

        {/* Big Gift Celebration Animation Overlay */}
        {giftBurst && (
          <div className="absolute inset-0 z-30 pointer-events-none flex items-center justify-center px-6">
            <div className="rounded-3xl bg-black/85 backdrop-blur-xl border-2 border-[#7C3AED] px-6 py-6 text-center shadow-2xl shadow-[#7C3AED]/40 animate-bounce">
              <div className="text-6xl mb-2">{giftBurst.emoji}</div>
              <p className="font-display text-lg font-extrabold text-white">
                {giftBurst.senderName} sent a {giftBurst.name}!
              </p>
              <p className="font-mono text-sm font-bold text-amber-400 mt-1 tabular-nums">
                -{giftBurst.totalCoins.toLocaleString()} Coins
              </p>
              <div className="mt-3 pt-2.5 border-t border-white/15 flex items-center justify-center gap-3 text-xs font-semibold tabular-nums">
                <span className="text-sky-300">
                  Creator +{giftBurst.creatorShare.toLocaleString()} Diamonds (50%)
                </span>
                <span className="text-zinc-500">·</span>
                <span className="text-[#C4B5FD]">
                  Spark +{giftBurst.sparkShare.toLocaleString()} (50%)
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Spacer */}
        <div className="flex-1" />

        {/* Floating Hearts Stream */}
        <div className="relative z-20 px-4 flex items-end justify-between gap-3 pb-3">
          {/* Live Comments Feed */}
          <div className="flex-1 max-h-48 overflow-y-auto no-scrollbar space-y-1.5 pr-2">
            {stream.comments.slice(-10).map((c) => (
              <div
                key={c.id}
                className={`inline-block max-w-full rounded-2xl px-3 py-1.5 text-xs backdrop-blur-md ${
                  c.isGift
                    ? 'bg-[#7C3AED]/70 border border-[#A78BFA]/50 text-white font-semibold'
                    : 'bg-black/50 text-zinc-100'
                }`}
              >
                <span className="font-bold text-[#C4B5FD] mr-1.5">{c.userName}</span>
                <span>{c.text}</span>
              </div>
            ))}
          </div>

          {/* Floating Hearts Anchor */}
          <div className="relative w-14 h-44 pointer-events-none shrink-0">
            {floatingHearts.map((heart) => (
              <div
                key={heart.id}
                style={{ left: `calc(50% + ${heart.offsetX}px)` }}
                className="absolute bottom-0 animate-float-heart"
              >
                <Heart
                  className="h-7 w-7"
                  style={{ color: heart.color, fill: heart.color }}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Bottom Interactive Controls */}
        <div className="relative z-20 px-3 pb-4 pt-2 flex items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!commentText.trim()) return;
              onSendComment(stream.id, commentText.trim());
              setCommentText('');
            }}
            className="flex-1 flex items-center gap-1.5"
          >
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Say something nice..."
              className="w-full min-h-[44px] rounded-full bg-black/60 backdrop-blur-md border border-white/15 px-4 text-xs text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#7C3AED]"
            />
            {commentText.trim() && (
              <button
                type="submit"
                aria-label="Send live comment"
                className="min-h-[44px] min-w-[44px] rounded-full bg-[#7C3AED] text-white flex items-center justify-center shrink-0"
              >
                <Send className="h-4 w-4" />
              </button>
            )}
          </form>

          {/* Gift Button */}
          <button
            type="button"
            onClick={() => setShowGiftSheet(true)}
            aria-label="Send gift"
            className="min-h-[44px] px-3.5 rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-xs flex items-center gap-1.5 shadow-lg shadow-[#7C3AED]/30 shrink-0"
          >
            <Gift className="h-4 w-4" />
            Gift
          </button>

          {/* FREE Floating Heart Button */}
          <button
            type="button"
            onClick={spawnFloatingHeart}
            aria-label="Send free heart"
            className="min-h-[44px] min-w-[44px] rounded-full bg-black/60 backdrop-blur-md border border-white/15 flex items-center justify-center text-rose-500 active:scale-125 transition-transform shrink-0"
          >
            <Heart className="h-5 w-5 fill-rose-500" />
          </button>
        </div>

        {/* Gift Drawer */}
        {showGiftSheet && (
          <div className="absolute inset-0 z-40 bg-black/65 backdrop-blur-sm flex items-end">
            <div className="w-full bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                    <Radio className="h-4 w-4 text-[#A78BFA]" />
                    Send Live Gift
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Every gift splits 50% Creator Diamonds · 50% SPARK
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGiftSheet(false)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="grid grid-cols-5 gap-2">
                {GIFTS.map((gift) => {
                  const canAfford = currentUser.coins >= gift.coins;
                  return (
                    <button
                      key={gift.id}
                      type="button"
                      onClick={() => handleGiftClick(gift.id)}
                      className={`p-2.5 rounded-2xl border flex flex-col items-center gap-1 transition-all ${
                        canAfford
                          ? 'bg-zinc-900 border-zinc-800 hover:border-[#7C3AED] active:scale-95'
                          : 'bg-zinc-900/40 border-zinc-800/50 opacity-50'
                      }`}
                    >
                      <span className="text-2xl">{gift.emoji}</span>
                      <span className="text-[11px] font-semibold text-white">{gift.name}</span>
                      <span className="font-mono text-[10px] font-bold text-amber-400 tabular-nums">
                        {gift.coins}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-zinc-900">
                <div className="flex items-center gap-2">
                  <Coins className="h-4 w-4 text-amber-400" />
                  <span className="text-xs text-zinc-300">
                    Balance:{' '}
                    <strong className="font-mono text-white tabular-nums">
                      {currentUser.coins.toLocaleString()} Coins
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowGiftSheet(false);
                    onOpenWallet();
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-bold"
                >
                  {currentUser.coins === 0 ? 'Buy Coins Now' : '+ Buy Coins'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
