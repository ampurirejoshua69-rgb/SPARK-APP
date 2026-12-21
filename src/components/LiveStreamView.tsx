import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Coins,
  CreditCard,
  Gem,
  Heart,
  Mic,
  MicOff,
  Pin,
  PinOff,
  Radio,
  Receipt,
  RefreshCw,
  Send,
  Sparkles,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  GIFTS,
  INVITABLE_LIVE_VIEWERS,
  MAX_COHOST_GUESTS,
  UGX_PER_COIN,
} from '../data/seedData';
import { formatMoneyFromUgx, getCountryFlag } from '../lib/currency';
import { sparkRealtime } from '../lib/realtime';
import { GiftId, GiftItem, LiveStream, PaymentReceipt, User } from '../types';
import {
  FlutterwavePaymentForm,
  FlutterwavePaymentResult,
} from './FlutterwavePaymentForm';
import { VerifiedBadge } from './VerifiedBadge';

interface LiveStreamViewProps {
  stream: LiveStream;
  creator: User;
  currentUser: User;
  users: User[];
  isHost: boolean;
  onClose: () => void;
  onEndLive: (liveId: string) => void;
  onSendHeart: (liveId: string) => void;
  onSendComment: (liveId: string, text: string) => void;
  onPinComment: (liveId: string, commentId: string | null) => void;
  onInviteGuest: (
    liveId: string,
    guest: { userId: string; name: string; avatar: string }
  ) => boolean;
  onToggleMuteGuest: (liveId: string, guestId: string) => void;
  onRemoveGuest: (liveId: string, guestId: string) => void;
  onSetGuestSpeaking: (liveId: string, guestId: string, speaking: boolean) => void;
  onSendGift: (liveId: string, giftId: GiftId) => boolean;
  onOpenWallet: () => void;
  paymentReceipts?: PaymentReceipt[];
  onPaymentReceiptConfirmed?: (res: FlutterwavePaymentResult) => void;
  dataSaver?: boolean;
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
  users,
  isHost,
  onClose,
  onEndLive,
  onSendHeart,
  onSendComment,
  onPinComment,
  onInviteGuest,
  onToggleMuteGuest,
  onRemoveGuest,
  onSetGuestSpeaking,
  onSendGift,
  onOpenWallet,
  paymentReceipts = [],
  onPaymentReceiptConfirmed,
  dataSaver = true,
}) => {
  const guests = stream.guests || [];
  const isRoomFull = guests.length >= MAX_COHOST_GUESTS;
  const selfGuest = guests.find((g) => g.userId === currentUser.id) || null;
  const isSelfGuest = Boolean(selfGuest);

  const [commentText, setCommentText] = useState('');
  const [floatingHearts, setFloatingHearts] = useState<FloatingHeart[]>([]);
  const [giftBurst, setGiftBurst] = useState<GiftBurst | null>(null);
  const [notEnoughCoinsInfo, setNotEnoughCoinsInfo] = useState<{
    giftName: string;
    needed: number;
  } | null>(null);
  const [giftPayMode, setGiftPayMode] = useState<'coins' | 'flutterwave'>('coins');
  const [flwGiftTarget, setFlwGiftTarget] = useState<GiftItem | null>(null);
  const [showLiveReceipts, setShowLiveReceipts] = useState(false);
  const [endedSummary, setEndedSummary] = useState<LiveStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraRetryTick, setCameraRetryTick] = useState(0);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [guestScrollAxis, setGuestScrollAxis] = useState<'vertical' | 'horizontal'>('vertical');
  const [hostSpeaking, setHostSpeaking] = useState(true);
  const [hasRemoteStream, setHasRemoteStream] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const selfGuestVideoRef = useRef<HTMLVideoElement | null>(null);
  const selfGuestStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionsRef = useRef<Record<string, RTCPeerConnection>>({});

  // Build candidate invitable users/viewers list (always 15+ unique entries)
  const invitableCandidates = useMemo(() => {
    const joinedIds = new Set(guests.map((g) => g.userId));
    const pool = [
      ...users
        .filter((u) => u.id !== stream.creatorId)
        .map((u) => ({ userId: u.id, name: u.name, avatar: u.avatar, subtitle: u.handle })),
      ...INVITABLE_LIVE_VIEWERS.map((v) => ({
        userId: v.id,
        name: v.name,
        avatar: v.avatar,
        subtitle: 'Live Viewer',
      })),
    ];
    const seen = new Set<string>();
    return pool.filter((item) => {
      if (item.userId === stream.creatorId || joinedIds.has(item.userId) || seen.has(item.userId)) {
        return false;
      }
      seen.add(item.userId);
      return true;
    });
  }, [guests, stream.creatorId, users]);

  // Host camera capture
  useEffect(() => {
    if (!isHost) return;
    let cancelled = false;
    setCameraError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraActive(false);
      setCameraError('Camera API unavailable in this browser.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: dataSaver ? 854 : 1280 },
          height: { ideal: dataSaver ? 480 : 720 },
          frameRate: { ideal: dataSaver ? 24 : 30 },
        },
        audio: true,
      })
      .catch(() =>
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode } },
          audio: false,
        })
      )
      .catch(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }))
      .then((mediaStream) => {
        if (cancelled) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = mediaStream;
        if (videoRef.current) {
          videoRef.current.srcObject = mediaStream;
          videoRef.current.defaultMuted = true;
          videoRef.current.muted = true;
          videoRef.current.playsInline = true;
          videoRef.current.play().catch(() => {});
        }
        setCameraActive(true);
        setCameraError(null);
      })
      .catch(() => {
        if (!cancelled) {
          setCameraActive(false);
          setCameraError('Camera access blocked. Allow camera permission to go live.');
        }
      });

    return () => {
      cancelled = true;
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    };
  }, [isHost, facingMode, cameraRetryTick]);

  // Re-attach host camera video when layout switches between full-screen and Co-Host top stage
  useEffect(() => {
    if (isHost && cameraActive && videoRef.current && mediaStreamRef.current) {
      if (videoRef.current.srcObject !== mediaStreamRef.current) {
        videoRef.current.srcObject = mediaStreamRef.current;
      }
      videoRef.current.muted = true;
      videoRef.current.play().catch(() => {});
    }
  }, [isHost, cameraActive, guests.length]);

  // Re-attach viewer remote WebRTC stream when layout switches between 0 and >0 guests
  useEffect(() => {
    if (!isHost && hasRemoteStream && remoteVideoRef.current && remoteStreamRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
      }
      remoteVideoRef.current.play().catch(() => {
        if (remoteVideoRef.current) {
          remoteVideoRef.current.muted = true;
          remoteVideoRef.current.play().catch(() => {});
        }
      });
    }
  }, [isHost, hasRemoteStream, guests.length]);

  // Real WebRTC Live Room Signaling (Host broadcasts camera stream to joined viewers)
  useEffect(() => {
    const rtcConfig: RTCConfiguration = {
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    };

    const cleanupPeers = () => {
      Object.values(peerConnectionsRef.current).forEach((pc) => {
        try {
          pc.close();
        } catch {
          // Ignore close errors
        }
      });
      peerConnectionsRef.current = {};
      remoteStreamRef.current = null;
      setHasRemoteStream(false);
    };

    const getOrCreatePeer = (remoteClientId: string): RTCPeerConnection => {
      const existing = peerConnectionsRef.current[remoteClientId];
      if (existing) return existing;

      const pc = new RTCPeerConnection(rtcConfig);
      peerConnectionsRef.current[remoteClientId] = pc;

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sparkRealtime.send('rtc:ice', {
            targetClientId: remoteClientId,
            candidate: ev.candidate,
          });
        }
      };

      pc.ontrack = (ev) => {
        const incoming = ev.streams?.[0] || new MediaStream([ev.track]);
        remoteStreamRef.current = incoming;
        setHasRemoteStream(true);
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = incoming;
          remoteVideoRef.current.play().catch(() => {
            if (remoteVideoRef.current) {
              remoteVideoRef.current.muted = true;
              remoteVideoRef.current.play().catch(() => {});
            }
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          delete peerConnectionsRef.current[remoteClientId];
        }
      };

      return pc;
    };

    const offPeers = sparkRealtime.on(
      'rtc:peers',
      async (data: {
        liveId: string;
        peers: { clientId: string; userId: string; name: string }[];
      }) => {
        if (data.liveId !== stream.id || !isHost) return;
        const localStream = mediaStreamRef.current;
        if (!localStream) return;

        for (const peer of data.peers) {
          if (peer.userId === currentUser.id) continue;
          if (peerConnectionsRef.current[peer.clientId]) continue;

          try {
            const pc = getOrCreatePeer(peer.clientId);
            localStream.getTracks().forEach((track) => {
              pc.addTrack(track, localStream);
            });
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            sparkRealtime.send('rtc:offer', {
              targetClientId: peer.clientId,
              sdp: offer,
            });
          } catch {
            // Ignore offer failure for disconnected peer
          }
        }
      }
    );

    const offOffer = sparkRealtime.on(
      'rtc:offer',
      async (data: {
        liveId: string;
        fromClientId: string;
        sdp: RTCSessionDescriptionInit;
      }) => {
        if (data.liveId !== stream.id || !data.fromClientId || !data.sdp) return;
        try {
          const pc = getOrCreatePeer(data.fromClientId);
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          const localGuestStream = selfGuestStreamRef.current;
          if (localGuestStream) {
            localGuestStream.getTracks().forEach((t) => pc.addTrack(t, localGuestStream));
          }
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sparkRealtime.send('rtc:answer', {
            targetClientId: data.fromClientId,
            sdp: answer,
          });
        } catch {
          // Ignore malformed offer
        }
      }
    );

    const offAnswer = sparkRealtime.on(
      'rtc:answer',
      async (data: {
        liveId: string;
        fromClientId: string;
        sdp: RTCSessionDescriptionInit;
      }) => {
        if (data.liveId !== stream.id || !data.fromClientId || !data.sdp) return;
        const pc = peerConnectionsRef.current[data.fromClientId];
        if (!pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        } catch {
          // Ignore invalid answer state
        }
      }
    );

    const offIce = sparkRealtime.on(
      'rtc:ice',
      async (data: {
        liveId: string;
        fromClientId: string;
        candidate: RTCIceCandidateInit;
      }) => {
        if (data.liveId !== stream.id || !data.fromClientId || !data.candidate) return;
        const pc = peerConnectionsRef.current[data.fromClientId];
        if (!pc) return;
        try {
          await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
        } catch {
          // Ignore stale ICE candidate
        }
      }
    );

    sparkRealtime.send('live:join-room', { liveId: stream.id });

    return () => {
      offPeers();
      offOffer();
      offAnswer();
      offIce();
      sparkRealtime.send('live:leave-room', { liveId: stream.id });
      cleanupPeers();
    };
  }, [stream.id, isHost, currentUser.id, cameraActive]);

  // Self Co-Host webcam + microphone voice activity detection
  useEffect(() => {
    if (!isSelfGuest || isHost) {
      selfGuestStreamRef.current?.getTracks().forEach((t) => t.stop());
      selfGuestStreamRef.current = null;
      return;
    }

    let cancelled = false;
    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let pollTimer: number | null = null;

    if (navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({
          video: {
            facingMode: { ideal: 'user' },
            width: { ideal: dataSaver ? 480 : 640 },
            height: { ideal: dataSaver ? 480 : 640 },
            frameRate: { ideal: dataSaver ? 20 : 30 },
          },
          audio: true,
        })
        .catch(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }))
        .then((guestStream) => {
          if (cancelled) {
            guestStream.getTracks().forEach((t) => t.stop());
            return;
          }
          selfGuestStreamRef.current = guestStream;
          if (selfGuestVideoRef.current) {
            selfGuestVideoRef.current.srcObject = guestStream;
            selfGuestVideoRef.current.muted = true;
            selfGuestVideoRef.current.play().catch(() => {});
          }

          if (guestStream.getAudioTracks().length > 0 && selfGuest) {
            try {
              const AudioContextCtor =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
              audioCtx = new AudioContextCtor();
              const source = audioCtx.createMediaStreamSource(guestStream);
              analyser = audioCtx.createAnalyser();
              analyser.fftSize = 256;
              source.connect(analyser);
              const data = new Uint8Array(analyser.frequencyBinCount);
              pollTimer = window.setInterval(() => {
                if (!analyser) return;
                analyser.getByteFrequencyData(data);
                const avg = data.reduce((sum, v) => sum + v, 0) / data.length;
                onSetGuestSpeaking(stream.id, selfGuest.id, avg > 14);
              }, 350);
            } catch {
              // Audio analyser unavailable — manual / visual speaking active
            }
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (audioCtx) audioCtx.close().catch(() => {});
      selfGuestStreamRef.current?.getTracks().forEach((t) => t.stop());
      selfGuestStreamRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSelfGuest, isHost, selfGuest?.id]);

  // Simulate realistic active speaker pulsing for community/invited guests on stage
  useEffect(() => {
    if (guests.length === 0) return;
    const timer = window.setInterval(() => {
      const unmutedGuests = guests.filter(
        (g) => !g.isMuted && g.userId !== currentUser.id
      );
      if (unmutedGuests.length === 0) {
        setHostSpeaking(true);
        return;
      }
      const chosen = unmutedGuests[Math.floor(Math.random() * unmutedGuests.length)];
      onSetGuestSpeaking(stream.id, chosen.id, !chosen.isSpeaking);
      setHostSpeaking((prev) => !prev || Math.random() > 0.35);
    }, 1800);
    return () => window.clearInterval(timer);
  }, [guests, currentUser.id, stream.id, onSetGuestSpeaking]);

  // Clear insufficient coins warning automatically once user tops up enough coins
  useEffect(() => {
    if (notEnoughCoinsInfo && currentUser.coins >= notEnoughCoinsInfo.needed) {
      setNotEnoughCoinsInfo(null);
    }
  }, [currentUser.coins, notEnoughCoinsInfo]);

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
    if (giftPayMode === 'flutterwave') {
      setNotEnoughCoinsInfo(null);
      setFlwGiftTarget(gift);
      return;
    }
    if (currentUser.coins < gift.coins) {
      setNotEnoughCoinsInfo({ giftName: gift.name, needed: gift.coins });
      return;
    }
    setNotEnoughCoinsInfo(null);
    const ok = onSendGift(stream.id, giftId);
    if (ok) {
      const half = Math.floor(gift.coins / 2);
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
    selfGuestStreamRef.current?.getTracks().forEach((t) => t.stop());
    setEndedSummary({ ...stream, isLive: false, guests: [] });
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
            <p className="text-xs text-zinc-400">
              {endedSummary.category} · {endedSummary.title}
            </p>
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
                <p className="text-xs text-zinc-400">Host Earned (50%)</p>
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

  // Host + Guests screen closed if Host ended live while viewer was watching
  if (!stream.isLive && !isHost) {
    return (
      <div className="fixed inset-0 z-50 bg-black text-white flex items-center justify-center p-5">
        <div className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 p-6 text-center space-y-4">
          <Radio className="h-9 w-9 text-[#A78BFA] mx-auto" />
          <h2 className="font-display text-xl font-extrabold text-white">
            Host Ended the Live
          </h2>
          <p className="text-xs text-zinc-400">
            {creator.name} ended &ldquo;{stream.title}&rdquo; for everyone.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[46px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-sm font-bold"
          >
            Back to SPARK
          </button>
        </div>
      </div>
    );
  }

  const viewerLabel = `${stream.viewersCount.toLocaleString()} ${
    stream.viewersCount === 1 ? 'viewer' : 'viewers'
  }`;

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex items-center justify-center">
      <div className="relative h-full w-full lg:max-w-[460px] lg:h-[calc(100dvh-28px)] lg:rounded-3xl overflow-hidden bg-zinc-950 lg:border lg:border-zinc-800 flex flex-col">
        {/* Background Host Stage when 0 Guests (Co-Host stage takes top slot when guests > 0) */}
        {guests.length === 0 && (
          <div className="absolute inset-0">
            {isHost ? (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                onLoadedMetadata={(e) => {
                  e.currentTarget.muted = true;
                  e.currentTarget.play().catch(() => {});
                }}
                className={`h-full w-full object-cover ${
                  facingMode === 'user' ? 'scale-x-[-1]' : ''
                }`}
              />
            ) : hasRemoteStream ? (
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="h-full w-full object-cover"
              />
            ) : (
              <img
                src={stream.coverImage}
                alt={stream.title}
                className="h-full w-full object-cover animate-video-motion"
                referrerPolicy="no-referrer"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/45 pointer-events-none" />

            {isHost && cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-black/75 z-10 space-y-3">
                <Camera className="h-9 w-9 text-[#A78BFA]" />
                <p className="text-sm font-bold text-white">Live Camera Paused</p>
                <p className="text-xs text-zinc-300 max-w-xs">{cameraError}</p>
                <button
                  type="button"
                  onClick={() => setCameraRetryTick((n) => n + 1)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold"
                >
                  Retry Camera
                </button>
              </div>
            )}
          </div>
        )}

        {/* Top Live Header */}
        <div className="relative z-20 px-3.5 pt-3 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            {/* Creator Info + RED Pulsing LIVE badge */}
            <div className="flex items-center gap-2 min-w-0">
              <img
                src={creator.avatar}
                alt={creator.name}
                className="h-9 w-9 rounded-full object-cover border-2 border-[#7C3AED] shrink-0"
                referrerPolicy="no-referrer"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="font-display text-sm font-bold text-white truncate">
                    {creator.name}
                  </p>
                  <VerifiedBadge
                    followersCount={creator.followersCount}
                    isVerified={creator.isVerified}
                    size="sm"
                  />
                  <span className="px-1.5 py-0.5 rounded bg-red-600 text-[10px] font-extrabold text-white flex items-center gap-1 shrink-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                    LIVE
                  </span>
                </div>
                <p className="text-[11px] text-zinc-300 truncate">
                  {stream.category} · {stream.title}
                </p>
              </div>
            </div>

            {/* Viewers + Flip + End/Close */}
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="px-2 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/15 flex items-center gap-1 text-[11px] font-semibold tabular-nums whitespace-nowrap">
                <Users className="h-3 w-3 text-zinc-300" />
                {viewerLabel}
              </div>
              {isHost && (
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))
                  }
                  aria-label="Flip live camera"
                  className="min-h-[34px] min-w-[34px] rounded-full bg-black/65 backdrop-blur-md border border-white/15 flex items-center justify-center text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              )}
              {isHost ? (
                <button
                  type="button"
                  onClick={handleFinishLive}
                  className="min-h-[34px] px-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-bold text-white whitespace-nowrap"
                >
                  End Live
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Leave live"
                  className="min-h-[36px] min-w-[36px] rounded-full bg-black/65 backdrop-blur-md flex items-center justify-center text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* 50/50 Revenue + Co-Host Action Strip + User Coin Balance */}
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/15 text-[11px]">
              <Gem className="h-3 w-3 text-sky-400 shrink-0" />
              <span className="font-mono font-bold text-white tabular-nums">
                {stream.diamondsEarned.toLocaleString()}
              </span>
              <span className="text-zinc-300">Host</span>
              <span className="text-zinc-500">·</span>
              <span className="font-mono font-semibold text-[#C4B5FD] tabular-nums">
                SPARK {stream.sparkEarned.toLocaleString()}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Host Co-Host Invite Button / Guest Join or Leave Button */}
              {isHost ? (
                <button
                  type="button"
                  onClick={() => setShowInviteModal(true)}
                  className={`min-h-[32px] px-2.5 rounded-full text-[11px] font-bold flex items-center gap-1 border whitespace-nowrap transition-colors ${
                    isRoomFull
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                      : 'bg-[#7C3AED] border-[#A78BFA]/60 text-white hover:bg-[#6D28D9]'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>
                    {isRoomFull
                      ? 'Room is Full - 15/15'
                      : `Co-Host (${guests.length}/${MAX_COHOST_GUESTS})`}
                  </span>
                </button>
              ) : isSelfGuest ? (
                <button
                  type="button"
                  onClick={() => onRemoveGuest(stream.id, selfGuest!.id)}
                  className="min-h-[32px] px-2.5 rounded-full bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                >
                  <UserMinus className="h-3.5 w-3.5" />
                  Leave Co-Host
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isRoomFull}
                  onClick={() =>
                    onInviteGuest(stream.id, {
                      userId: currentUser.id,
                      name: currentUser.name,
                      avatar: currentUser.avatar,
                    })
                  }
                  className={`min-h-[32px] px-2.5 rounded-full text-[11px] font-bold flex items-center gap-1 border whitespace-nowrap transition-colors ${
                    isRoomFull
                      ? 'bg-zinc-900 border-amber-500/40 text-amber-300 cursor-not-allowed'
                      : 'bg-[#7C3AED] border-[#A78BFA]/50 text-white hover:bg-[#6D28D9]'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>
                    {isRoomFull
                      ? 'Room is Full - 15/15'
                      : `Join Co-Host (${guests.length}/${MAX_COHOST_GUESTS})`}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowLiveReceipts(true)}
                className="min-h-[32px] px-2.5 rounded-full bg-black/65 backdrop-blur-md border border-emerald-400/35 flex items-center gap-1 text-[11px] font-bold text-emerald-300 hover:border-emerald-400 transition-colors shrink-0"
                title="Creator real balance & gift receipts"
              >
                <Receipt className="h-3 w-3 text-emerald-400" />
                <span className="font-mono tabular-nums">
                  {formatMoneyFromUgx(creator.realEarningsUgx || 0, currentUser.country)}
                </span>
              </button>

              <button
                type="button"
                onClick={onOpenWallet}
                className="min-h-[32px] px-2.5 rounded-full bg-black/65 backdrop-blur-md border border-amber-400/35 flex items-center gap-1 text-[11px] font-bold text-amber-300 hover:border-amber-400 transition-colors shrink-0"
              >
                <Coins className="h-3 w-3 text-amber-400" />
                <span className="font-mono tabular-nums">{currentUser.coins.toLocaleString()}</span>
              </button>
            </div>
          </div>

          {/* Pinned Chat Message Card */}
          {stream.pinnedComment && (
            <div className="rounded-xl bg-[#7C3AED]/85 backdrop-blur-md border border-[#C4B5FD]/40 px-3 py-1.5 flex items-start justify-between gap-2 shadow-lg">
              <div className="flex items-start gap-1.5 min-w-0">
                <Pin className="h-3.5 w-3.5 text-amber-300 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[10px] font-bold text-amber-200 uppercase tracking-wide">
                    Pinned by Host
                  </p>
                  <p className="text-xs text-white break-words">
                    <span className="font-bold mr-1">{stream.pinnedComment.userName}:</span>
                    {stream.pinnedComment.text}
                  </p>
                </div>
              </div>
              {isHost && (
                <button
                  type="button"
                  onClick={() => onPinComment(stream.id, null)}
                  className="px-2 py-1 rounded-lg bg-black/35 text-[10px] font-bold text-white shrink-0 flex items-center gap-1"
                >
                  <PinOff className="h-3 w-3" />
                  Unpin
                </button>
              )}
            </div>
          )}
        </div>

        {/* 16-PERSON MULTI-COHOST STAGE: BIG HOST AT TOP + 4-COLUMN SCROLLABLE GUEST GRID BELOW */}
        {guests.length > 0 ? (
          <div className="relative z-10 flex-1 min-h-0 flex flex-col px-3 pt-2 gap-2">
            {/* BIG HOST MAIN SPEAKER AT TOP */}
            <div
              className={`relative h-[34%] min-h-[140px] w-full rounded-2xl overflow-hidden bg-zinc-900 shrink-0 transition-all ${
                hostSpeaking
                  ? 'border-2 border-[#7C3AED] shadow-lg shadow-[#7C3AED]/30'
                  : 'border border-zinc-800'
              }`}
            >
              {isHost ? (
                <video
                  ref={videoRef}
                  autoPlay
                  muted
                  playsInline
                  onLoadedMetadata={(e) => {
                    e.currentTarget.muted = true;
                    e.currentTarget.play().catch(() => {});
                  }}
                  className={`h-full w-full object-cover ${
                    facingMode === 'user' ? 'scale-x-[-1]' : ''
                  }`}
                />
              ) : hasRemoteStream ? (
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  className="h-full w-full object-cover"
                />
              ) : (
                <img
                  src={stream.coverImage}
                  alt={creator.name}
                  className="h-full w-full object-cover"
                  referrerPolicy="no-referrer"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/25 pointer-events-none" />

              <div className="absolute top-2 left-2.5 right-2.5 flex items-center justify-between gap-2">
                <span className="px-2 py-0.5 rounded-md bg-[#7C3AED] text-[10px] font-extrabold text-white">
                  MAIN HOST · {1 + guests.length}/16 ON STAGE
                </span>
                {isHost && cameraError && (
                  <button
                    type="button"
                    onClick={() => setCameraRetryTick((n) => n + 1)}
                    className="px-2 py-0.5 rounded-md bg-black/75 text-[10px] font-bold text-[#C4B5FD] border border-white/15"
                  >
                    Retry Cam
                  </button>
                )}
              </div>

              <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between">
                <span className="text-xs font-extrabold text-white drop-shadow flex items-center gap-1.5">
                  <Mic className="h-3.5 w-3.5 text-[#A78BFA]" />
                  {creator.name}
                </span>
                {isHost && !isRoomFull && (
                  <button
                    type="button"
                    onClick={() => setShowInviteModal(true)}
                    className="px-2.5 py-1 rounded-lg bg-black/70 border border-white/20 text-[10px] font-bold text-white flex items-center gap-1"
                  >
                    <UserPlus className="h-3 w-3 text-[#A78BFA]" />
                    Invite ({guests.length}/{MAX_COHOST_GUESTS})
                  </button>
                )}
              </div>
            </div>

            {/* Guest Bar Info + Up/Down vs Left/Right Scroll Switch */}
            <div className="flex items-center justify-between gap-2 px-0.5 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <p className="text-[11px] font-bold text-zinc-200 whitespace-nowrap">
                  Guests ({guests.length}/{MAX_COHOST_GUESTS})
                </p>
                {isRoomFull && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-[10px] font-extrabold text-amber-200 whitespace-nowrap">
                    Room is Full - 15/15
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {isSelfGuest && (
                  <button
                    type="button"
                    onClick={() => onToggleMuteGuest(stream.id, selfGuest!.id)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 ${
                      selfGuest?.isMuted
                        ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                        : 'bg-[#7C3AED] text-white'
                    }`}
                  >
                    {selfGuest?.isMuted ? (
                      <>
                        <MicOff className="h-3 w-3" />
                        Muted
                      </>
                    ) : (
                      <>
                        <Mic className="h-3 w-3" />
                        Mic On
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setGuestScrollAxis((a) => (a === 'vertical' ? 'horizontal' : 'vertical'))
                  }
                  className="px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[10px] font-semibold text-zinc-300 hover:text-white whitespace-nowrap"
                >
                  {guestScrollAxis === 'vertical' ? 'Scroll Left/Right' : '4-Col Grid'}
                </button>
              </div>
            </div>

            {/* 15 SMALL GUEST SQUARES GRID (4 COLUMNS, SCROLLABLE UP/DOWN OR LEFT/RIGHT) */}
            <div
              className={
                guestScrollAxis === 'vertical'
                  ? 'grid grid-cols-4 gap-1.5 max-h-[168px] overflow-y-auto pr-0.5 shrink-0'
                  : 'grid grid-flow-col grid-rows-2 auto-cols-[23.5%] gap-1.5 overflow-x-auto pb-1 shrink-0'
              }
            >
              {guests.map((guest) => {
                const isSelf = guest.userId === currentUser.id;
                const speakingActive = guest.isSpeaking && !guest.isMuted;
                return (
                  <div
                    key={guest.id}
                    onClick={() => {
                      if (!guest.isMuted) {
                        onSetGuestSpeaking(stream.id, guest.id, !guest.isSpeaking);
                      }
                    }}
                    className={`aspect-square relative rounded-xl overflow-hidden bg-zinc-900 cursor-pointer transition-all ${
                      speakingActive
                        ? 'border-2 border-[#7C3AED] ring-2 ring-[#A78BFA]/70 shadow-[0_0_12px_rgba(124,58,237,0.7)]'
                        : 'border border-zinc-800'
                    }`}
                  >
                    {isSelf && !isHost ? (
                      <video
                        ref={selfGuestVideoRef}
                        autoPlay
                        muted
                        playsInline
                        className="h-full w-full object-cover scale-x-[-1]"
                      />
                    ) : (
                      <img
                        src={guest.avatar}
                        alt={guest.name}
                        className="h-full w-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/30 pointer-events-none" />

                    {/* Top Controls for Host (Mute & Remove) or Mute Status */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute top-1 left-1 right-1 flex items-center justify-between gap-1"
                    >
                      {isHost ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onToggleMuteGuest(stream.id, guest.id)}
                            aria-label={guest.isMuted ? `Unmute ${guest.name}` : `Mute ${guest.name}`}
                            className={`h-5 w-5 rounded-full flex items-center justify-center ${
                              guest.isMuted
                                ? 'bg-red-600 text-white'
                                : speakingActive
                                ? 'bg-[#7C3AED] text-white'
                                : 'bg-black/70 text-zinc-200'
                            }`}
                          >
                            {guest.isMuted ? (
                              <MicOff className="h-2.5 w-2.5" />
                            ) : (
                              <Mic className="h-2.5 w-2.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveGuest(stream.id, guest.id)}
                            aria-label={`Remove ${guest.name}`}
                            className="h-5 w-5 rounded-full bg-black/75 hover:bg-red-600 text-white flex items-center justify-center"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </>
                      ) : (
                        <span
                          className={`h-4 px-1 rounded-full flex items-center justify-center ${
                            guest.isMuted
                              ? 'bg-red-600 text-white'
                              : speakingActive
                              ? 'bg-[#7C3AED] text-white'
                              : 'bg-black/65 text-zinc-300'
                          }`}
                        >
                          {guest.isMuted ? (
                            <MicOff className="h-2.5 w-2.5" />
                          ) : (
                            <Mic className="h-2.5 w-2.5" />
                          )}
                        </span>
                      )}
                    </div>

                    {/* Guest Name Bottom Overlay */}
                    <div className="absolute bottom-1 left-1 right-1 flex items-center justify-between gap-1 pointer-events-none">
                      <span className="text-[9px] font-bold text-white truncate drop-shadow">
                        {isSelf ? 'You' : guest.name}
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* Quick Invite Tile inside Grid if Host has space (<15) */}
              {isHost && !isRoomFull && (
                <button
                  type="button"
                  onClick={() => setShowInviteModal(true)}
                  className="aspect-square rounded-xl border border-dashed border-[#A78BFA]/60 bg-[#7C3AED]/15 hover:bg-[#7C3AED]/25 flex flex-col items-center justify-center gap-0.5 text-white transition-colors"
                >
                  <UserPlus className="h-4 w-4 text-[#C4B5FD]" />
                  <span className="text-[9px] font-bold text-[#C4B5FD]">
                    +{MAX_COHOST_GUESTS - guests.length} Left
                  </span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1" />
        )}

        {/* Big Gift Celebration Animation Overlay */}
        {giftBurst && (
          <div className="absolute inset-0 z-30 pointer-events-none flex items-center justify-center px-6">
            <div className="rounded-3xl bg-black/85 backdrop-blur-xl border-2 border-[#7C3AED] px-6 py-6 text-center shadow-2xl shadow-[#7C3AED]/50 animate-bounce max-w-xs w-full">
              <div className="text-7xl mb-2">{giftBurst.emoji}</div>
              <p className="font-display text-xl font-extrabold text-white">
                {giftBurst.senderName} sent a {giftBurst.name}!
              </p>
              <p className="font-mono text-sm font-bold text-amber-400 mt-1 tabular-nums">
                {giftBurst.totalCoins.toLocaleString()} Coins
              </p>
              <div className="mt-3 pt-2.5 border-t border-white/15 flex items-center justify-center gap-3 text-xs font-semibold tabular-nums">
                <span className="text-sky-300">
                  Host +{giftBurst.creatorShare.toLocaleString()} (50%)
                </span>
                <span className="text-zinc-500">·</span>
                <span className="text-[#C4B5FD]">
                  SPARK +{giftBurst.sparkShare.toLocaleString()} (50%)
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Live Chat Messages & Floating Hearts */}
        <div className="relative z-20 px-3.5 flex items-end justify-between gap-2 pb-2 shrink-0">
          <div
            className={`flex-1 overflow-y-auto no-scrollbar space-y-1 pr-1 ${
              guests.length > 0 ? 'max-h-24' : 'max-h-40'
            }`}
          >
            {stream.comments.length === 0 ? (
              <div className="inline-block rounded-2xl px-3 py-1.5 text-[11px] bg-black/45 text-zinc-300 backdrop-blur-md">
                Welcome to Live Chat! Say hello or send a gift below.
              </div>
            ) : (
              stream.comments.slice(-14).map((c) => {
                const isPinned = stream.pinnedComment?.id === c.id;
                return (
                  <div key={c.id} className="flex items-center gap-1.5 max-w-full">
                    <div
                      className={`inline-block max-w-full rounded-2xl px-2.5 py-1 text-xs backdrop-blur-md ${
                        c.isGift
                          ? 'bg-[#7C3AED]/75 border border-[#A78BFA]/50 text-white font-semibold'
                          : isPinned
                          ? 'bg-[#7C3AED]/55 border border-amber-300/40 text-white'
                          : 'bg-black/55 text-zinc-100'
                      }`}
                    >
                      <span className="font-bold text-[#C4B5FD] mr-1.5">{c.userName}</span>
                      <span>{c.text}</span>
                    </div>
                    {isHost && (
                      <button
                        type="button"
                        onClick={() =>
                          onPinComment(stream.id, isPinned ? null : c.id)
                        }
                        aria-label={isPinned ? 'Unpin message' : 'Pin message'}
                        className={`min-h-[26px] px-2 rounded-full text-[10px] font-bold flex items-center gap-1 shrink-0 transition-colors ${
                          isPinned
                            ? 'bg-amber-400 text-black'
                            : 'bg-black/60 text-zinc-200 hover:bg-[#7C3AED] border border-white/15'
                        }`}
                      >
                        <Pin className="h-2.5 w-2.5" />
                        {isPinned ? 'Pinned' : 'Pin'}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Floating Hearts Anchor */}
          <div className="relative w-10 h-24 pointer-events-none shrink-0">
            {floatingHearts.map((heart) => (
              <div
                key={heart.id}
                style={{ left: `calc(50% + ${heart.offsetX}px)` }}
                className="absolute bottom-0 animate-float-heart"
              >
                <Heart
                  className="h-6 w-6"
                  style={{ color: heart.color, fill: heart.color }}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Not Enough Coins Alert Banner + Open Wallet Button */}
        {notEnoughCoinsInfo && (
          <div className="relative z-20 mx-3 mb-1.5 rounded-2xl bg-amber-500/20 border border-amber-400/50 backdrop-blur-md px-3 py-2 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-amber-200">
                Not enough Coins. Buy Coins
              </p>
              <p className="text-[11px] text-zinc-200">
                {notEnoughCoinsInfo.giftName} needs {notEnoughCoinsInfo.needed.toLocaleString()} Coins (You have {currentUser.coins.toLocaleString()}).
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onOpenWallet}
                className="min-h-[34px] px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-extrabold whitespace-nowrap"
              >
                Buy Coins
              </button>
              <button
                type="button"
                onClick={() => setNotEnoughCoinsInfo(null)}
                aria-label="Dismiss"
                className="h-7 w-7 rounded-lg bg-black/40 flex items-center justify-center text-zinc-300 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Bottom Live Gift Bar (Coins OR Real Money Flutterwave MoMo / Card) */}
        <div className="relative z-20 px-3 pt-1 pb-1.5 shrink-0 space-y-1.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="inline-flex rounded-full bg-black/70 border border-white/15 p-0.5">
              <button
                type="button"
                onClick={() => setGiftPayMode('coins')}
                className={`px-2.5 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 transition-colors ${
                  giftPayMode === 'coins' ? 'bg-[#8000FF] text-white' : 'text-zinc-300'
                }`}
              >
                <Coins className="h-3 w-3 text-amber-300" />
                Coins
              </button>
              <button
                type="button"
                onClick={() => setGiftPayMode('flutterwave')}
                className={`px-2.5 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 transition-colors ${
                  giftPayMode === 'flutterwave' ? 'bg-emerald-600 text-white' : 'text-zinc-300'
                }`}
              >
                <CreditCard className="h-3 w-3" />
                Real Money ({getCountryFlag(currentUser.country)})
              </button>
            </div>
            <span className="text-[10px] text-zinc-300 font-medium">
              {giftPayMode === 'flutterwave'
                ? 'Tap a gift to pay via MoMo / Card'
                : 'Tap to send from Coin wallet'}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1.5 bg-black/65 backdrop-blur-md border border-white/15 rounded-2xl p-1.5">
            {GIFTS.map((gift) => {
              const canAfford =
                giftPayMode === 'flutterwave' || currentUser.coins >= gift.coins;
              return (
                <button
                  key={gift.id}
                  type="button"
                  onClick={() => handleGiftClick(gift.id)}
                  className={`py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 border ${
                    canAfford
                      ? giftPayMode === 'flutterwave'
                        ? 'bg-emerald-950/60 border-emerald-500/35 hover:border-emerald-400'
                        : 'bg-zinc-900/90 border-white/10 hover:border-[#8000FF]'
                      : 'bg-zinc-900/40 border-transparent opacity-75 hover:opacity-100'
                  }`}
                >
                  <span className="text-lg leading-none">{gift.emoji}</span>
                  <span className="text-[10px] font-bold text-white leading-tight truncate max-w-full">
                    {gift.name}
                  </span>
                  <span className="font-mono text-[9px] font-extrabold text-amber-400 tabular-nums leading-none">
                    {giftPayMode === 'flutterwave'
                      ? formatMoneyFromUgx(gift.coins * UGX_PER_COIN, currentUser.country)
                      : `${gift.coins} Coins`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Bottom Chat Input + Heart Row */}
        <div className="relative z-20 px-3 pb-3 pt-0.5 flex items-center gap-2 shrink-0">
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
              placeholder={isHost ? 'Chat with viewers...' : 'Say something nice...'}
              className="w-full min-h-[40px] rounded-full bg-black/65 backdrop-blur-md border border-white/15 px-4 text-xs text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#7C3AED]"
            />
            {commentText.trim() && (
              <button
                type="submit"
                aria-label="Send live comment"
                className="min-h-[40px] min-w-[40px] rounded-full bg-[#7C3AED] text-white flex items-center justify-center shrink-0"
              >
                <Send className="h-4 w-4" />
              </button>
            )}
          </form>

          {/* FREE Floating Heart Button */}
          <button
            type="button"
            onClick={spawnFloatingHeart}
            aria-label="Send free heart"
            className="min-h-[40px] min-w-[40px] rounded-full bg-black/65 backdrop-blur-md border border-white/15 flex items-center justify-center text-rose-500 active:scale-125 transition-transform shrink-0"
          >
            <Heart className="h-5 w-5 fill-rose-500" />
          </button>
        </div>

        {/* Co-Host Invite & Guest Management Modal (Max 15 Guests = 16 Total) */}
        {showInviteModal && isHost && (
          <div className="absolute inset-0 z-40 bg-black/80 backdrop-blur-sm flex items-end">
            <div className="w-full max-h-[85dvh] bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-5 flex flex-col gap-4 overflow-hidden">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <div>
                  <h3 className="font-display text-base font-extrabold text-white flex items-center gap-2">
                    <Users className="h-4 w-4 text-[#A78BFA]" />
                    Co-Host Stage ({guests.length}/{MAX_COHOST_GUESTS})
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Host + up to 15 Guests = 16 people total on screen
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInviteModal(false)}
                  aria-label="Close co-host manager"
                  className="min-h-[40px] min-w-[40px] rounded-full bg-zinc-900 flex items-center justify-center text-zinc-300 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {isRoomFull && (
                <div className="rounded-2xl bg-amber-500/15 border border-amber-400/50 px-4 py-3 flex items-center justify-between gap-2 shrink-0">
                  <div>
                    <p className="text-xs font-extrabold text-amber-200">
                      Room is Full - 15/15
                    </p>
                    <p className="text-[11px] text-zinc-300">
                      Remove a Guest below to free up a Co-Host slot.
                    </p>
                  </div>
                </div>
              )}

              <div className="flex-1 overflow-y-auto space-y-4 pr-1">
                {/* Active Guests on Stage (Host Mute & Remove controls) */}
                {guests.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-zinc-300">
                      On Stage ({guests.length}/{MAX_COHOST_GUESTS})
                    </p>
                    <div className="space-y-2">
                      {guests.map((guest) => (
                        <div
                          key={guest.id}
                          className="rounded-2xl bg-zinc-900/90 border border-zinc-800 p-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <img
                              src={guest.avatar}
                              alt={guest.name}
                              className={`h-9 w-9 rounded-full object-cover shrink-0 ${
                                guest.isSpeaking && !guest.isMuted
                                  ? 'border-2 border-[#7C3AED]'
                                  : 'border border-zinc-700'
                              }`}
                              referrerPolicy="no-referrer"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">
                                {guest.name}
                              </p>
                              <p className="text-[11px] text-zinc-400">
                                {guest.isMuted
                                  ? 'Muted by Host'
                                  : guest.isSpeaking
                                  ? 'Speaking now'
                                  : 'Mic On'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onToggleMuteGuest(stream.id, guest.id)}
                              className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-bold flex items-center gap-1 ${
                                guest.isMuted
                                  ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                                  : 'bg-zinc-800 text-white hover:bg-zinc-700'
                              }`}
                            >
                              {guest.isMuted ? (
                                <>
                                  <MicOff className="h-3 w-3" />
                                  Unmute
                                </>
                              ) : (
                                <>
                                  <Mic className="h-3 w-3" />
                                  Mute
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveGuest(stream.id, guest.id)}
                              className="min-h-[34px] px-2.5 rounded-xl bg-red-600/20 hover:bg-red-600 text-red-200 hover:text-white border border-red-500/30 text-[11px] font-bold flex items-center gap-1 transition-colors"
                            >
                              <UserMinus className="h-3 w-3" />
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Invite More Guests (Up to 15) */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-zinc-300">
                    Invite Guests to Co-Host ({MAX_COHOST_GUESTS - guests.length} slots open)
                  </p>
                  {invitableCandidates.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-4 text-center">
                      All available viewers are already on stage.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {invitableCandidates.map((cand) => (
                        <div
                          key={cand.userId}
                          className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <img
                              src={cand.avatar}
                              alt={cand.name}
                              className="h-9 w-9 rounded-full object-cover shrink-0"
                              referrerPolicy="no-referrer"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">
                                {cand.name}
                              </p>
                              <p className="text-[11px] text-zinc-400 truncate">
                                {cand.subtitle}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isRoomFull}
                            onClick={() =>
                              onInviteGuest(stream.id, {
                                userId: cand.userId,
                                name: cand.name,
                                avatar: cand.avatar,
                              })
                            }
                            className={`min-h-[36px] px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors ${
                              isRoomFull
                                ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                                : 'bg-[#7C3AED] hover:bg-[#6D28D9] text-white'
                            }`}
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                            Invite
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
        {/* Real-Money Flutterwave Live Gift Checkout Modal */}
        {flwGiftTarget && (
          <div className="absolute inset-0 z-40 bg-black/85 backdrop-blur-sm flex items-end">
            <div className="w-full max-h-[88dvh] bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-5 overflow-y-auto space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="text-3xl">{flwGiftTarget.emoji}</span>
                  <div>
                    <h3 className="font-display text-base font-extrabold text-white">
                      Send {flwGiftTarget.name} to {creator.name}
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Real-money Live Gift ({getCountryFlag(currentUser.country)}{' '}
                      {currentUser.country})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFlwGiftTarget(null)}
                  aria-label="Close gift payment"
                  className="h-9 w-9 rounded-full bg-zinc-900 flex items-center justify-center text-zinc-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <FlutterwavePaymentForm
                key={flwGiftTarget.id}
                purpose="gift"
                country={currentUser.country}
                amountUgx={flwGiftTarget.coins * UGX_PER_COIN}
                targetLabel={`${flwGiftTarget.emoji} ${flwGiftTarget.name} Live Gift`}
                targetId={stream.id}
                giftId={flwGiftTarget.id}
                accentColor="purple"
                onResult={(res) => {
                  onPaymentReceiptConfirmed?.(res);
                  if (res.ok && flwGiftTarget) {
                    const half = Math.floor(flwGiftTarget.coins / 2);
                    setGiftBurst({
                      id: Date.now(),
                      emoji: flwGiftTarget.emoji,
                      name: flwGiftTarget.name,
                      totalCoins: flwGiftTarget.coins,
                      creatorShare: half,
                      sparkShare: flwGiftTarget.coins - half,
                      senderName: currentUser.name,
                    });
                    setTimeout(() => setGiftBurst(null), 3200);
                  }
                }}
                onCancel={() => setFlwGiftTarget(null)}
              />
            </div>
          </div>
        )}

        {/* Creator Real Balance & Live Gift Transactions Sheet */}
        {showLiveReceipts && (
          <div className="absolute inset-0 z-40 bg-black/85 backdrop-blur-sm flex items-end">
            <div className="w-full max-h-[82dvh] bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-5 flex flex-col gap-3 overflow-hidden">
              <div className="flex items-center justify-between shrink-0">
                <div>
                  <h3 className="font-display text-base font-extrabold text-white">
                    {creator.name}&apos;s Real Gift Earnings
                  </h3>
                  <p className="text-xs text-emerald-400 font-mono font-bold">
                    Real Balance: {formatMoneyFromUgx(creator.realEarningsUgx || 0, currentUser.country)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLiveReceipts(false)}
                  aria-label="Close receipts"
                  className="h-9 w-9 rounded-full bg-zinc-900 flex items-center justify-center text-zinc-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto space-y-2">
                {paymentReceipts.filter((r) => r.targetId === stream.id && r.purpose === 'gift').length === 0 ? (
                  <p className="text-xs text-zinc-400 text-center py-6">
                    No real-money gifts recorded in this live yet.
                  </p>
                ) : (
                  paymentReceipts
                    .filter((r) => r.targetId === stream.id && r.purpose === 'gift')
                    .map((rcpt) => (
                      <div
                        key={rcpt.id}
                        className="rounded-xl bg-zinc-900 border border-zinc-800 p-3 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-white truncate">
                            {rcpt.payerName} · {rcpt.targetLabel}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {rcpt.method} · {rcpt.status} · {rcpt.txRef}
                          </p>
                        </div>
                        <span className="font-mono font-bold text-emerald-400 shrink-0">
                          {rcpt.amountLocal.toLocaleString()} {rcpt.currency}
                        </span>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
