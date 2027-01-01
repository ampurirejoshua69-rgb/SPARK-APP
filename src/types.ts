import type { VideoHdrInfo } from './lib/hdrColor';

export type UserRole = 'creator' | 'hirer';

export type CountryCode = string;

export type VideoCategory =
  | 'Entertainment'
  | 'Comedy'
  | 'Music'
  | 'Sports'
  | 'Technology'
  | 'Education'
  | 'Fashion'
  | 'Beauty'
  | 'Food'
  | 'Travel'
  | 'Business'
  | 'Construction'
  | 'Agriculture'
  | 'Engineering'
  | 'Professional services'
  | 'Dance';

export type LiveCategory = 'Business' | 'Chat' | 'Music' | 'Comedy' | 'Church' | 'Sports';

export type NavTab = 'home' | 'discover' | 'create' | 'chat' | 'profile';

export type FeedTab = 'for-you' | 'following' | 'live';

export interface BusinessServiceItem {
  id: string;
  title: string;
  priceLabel: string;
  description: string;
}

export interface NotificationPreferences {
  masterEnabled?: boolean;
  likes: boolean;
  comments: boolean;
  followers: boolean;
  enquiries: boolean;
  messages?: boolean;
  gifts: boolean;
  live: boolean;
  payments: boolean;
  milestones: boolean;
}

export interface PrivacySettings {
  privateAccount: boolean;
  allowMessagesFrom: 'everyone' | 'followers';
  allowComments: boolean;
  allowDownloads: boolean;
}

export interface User {
  id: string;
  name: string;
  handle: string;
  phone: string;
  email?: string;
  password?: string;
  role: UserRole;
  country: CountryCode;
  countryFlag?: string;
  avatar: string;
  bio: string;
  skills: string[];
  services?: BusinessServiceItem[];
  verifiedJobsCount?: number;
  rating: number;
  reviewsCount: number;
  followersCount: number;
  followingCount?: number;
  totalLikes?: number;
  isFollowingByMe?: boolean;
  followingIds: string[];
  savedVideoIds: string[];
  coins: number;
  earnedCoins?: number; // Receiver earnings from user_wallets.earned_coins
  totalCoinsGifted?: number;
  diamonds: number; // 50% of received gift coins
  realEarningsUgx?: number; // Real money balance from verified gifts/services
  totalGiftsReceived: number;
  online: boolean;
  lastSeen: string;
  isVerified?: boolean;
  verificationBadgeColor?: string;
  isBanned?: boolean;
  blockedUserIds?: string[];
  businessDescription?: string;
  businessLocation?: string;
  businessPhotos?: string[];
  notificationPrefs?: NotificationPreferences;
  privacySettings?: PrivacySettings;
  preferredInterests?: string[];
  appearanceTheme?: 'dark' | 'amoled' | 'purple';
  e2ePublicKey?: JsonWebKey;
}

export interface CommentItem {
  id: string;
  userId: string;
  userName: string;
  userHandle: string;
  userAvatar: string;
  followersCount?: number;
  isVerified?: boolean;
  verificationBadgeColor?: string;
  text: string;
  createdAt: string;
  createdAtIso?: string;
  parentId?: string | null;
  replyToUserId?: string | null;
  replyToUsername?: string | null;
  likesCount?: number;
  likedByMe?: boolean;
  isDeleted?: boolean;
}

export type VideoFilterId =
  | 'none'
  | 'purple'
  | 'warm'
  | 'noir'
  | 'vivid'
  | 'sunset'
  | 'cool'
  | 'vintage'
  | 'cinematic'
  | 'neon'
  | 'rose'
  | 'emerald'
  | 'fade'
  | 'dramatic'
  | 'silver'
  | 'cyber'
  | 'peach'
  | 'mocha'
  | 'hdr'
  | 'dream';

export type VideoQualityPreset = '4k' | '1080p' | '720p';

export type PrivacySetting = 'Everyone' | 'Followers' | 'Friends' | 'Only Me';

export type CropAspect = 'full' | '4:5' | '1:1' | '16:9';

export type FaceEffectId =
  | 'none'
  | 'shades'
  | 'crown'
  | 'bunny'
  | 'hearts'
  | 'neon'
  | 'sparkles'
  | 'cat'
  | 'alien';

export interface TextOverlayItem {
  id: string;
  text: string;
  color: string;
  x: number;
  y: number;
}

export interface StickerOverlayItem {
  id: string;
  emoji: string;
  x: number;
  y: number;
}

export interface MediaOverlayItem {
  id: string;
  type: 'photo' | 'video' | 'text';
  mediaUrl?: string;
  text?: string;
  textColor?: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}

export interface StoryItem {
  id: string;
  creatorId: string;
  mediaUrl: string;
  isVideoFile: boolean;
  filterId?: VideoFilterId;
  soundId?: string;
  soundName?: string;
  soundPreviewUrl?: string;
  textOverlays?: TextOverlayItem[];
  stickers?: StickerOverlayItem[];
  overlays?: MediaOverlayItem[];
  cropAspect?: CropAspect;
  playbackRate?: number;
  privacy: PrivacySetting;
  createdAt: number;
  expiresAt: number;
}

export interface SoundTrack {
  id: string;
  title: string;
  artist: string;
  duration: string;
  durationSec?: number;
  bpm: number;
  notes: number[];
  category?: string;
  useCount?: string;
  previewUrl?: string;
  coverUrl?: string;
  source?: 'spark' | 'audius' | 'itunes' | 'deezer' | 'uploaded' | 'cloudinary';
  isFullSong?: boolean;
  uploadedByUserId?: string;
}

export interface VideoPost {
  id: string;
  creatorId: string;
  country?: CountryCode;
  title: string;
  caption: string;
  hashtags: string[];
  category: VideoCategory;
  mediaUrl: string;
  fallbackMediaUrl?: string;
  coverUrl?: string;
  isVideoFile?: boolean;
  likesCount: number;
  viewsCount?: number;
  watchTimeSec?: number;
  completionsCount?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  likedByMe: boolean;
  likedByUserIds?: string[];
  sharesCount: number;
  commentCount?: number;
  comments: CommentItem[];
  createdAt: string;
  soundName: string;
  soundId?: string;
  remixType?: 'duet' | 'stitch';
  remixSourceId?: string;
  soundPreviewUrl?: string;
  soundDurationSec?: number;
  soundVolume?: number; // 0-100
  originalVolume?: number; // 0-100
  soundStartSec?: number;
  viewedByUserIds?: string[];
  filterId?: VideoFilterId;
  qualityLabel?: string;
  privacy?: PrivacySetting;
  textOverlays?: TextOverlayItem[];
  stickers?: StickerOverlayItem[];
  overlays?: MediaOverlayItem[];
  cropAspect?: CropAspect;
  playbackRate?: number;
  isBoosted?: boolean;
  boostDays?: number;
  boostType?: 'video' | 'business' | 'sponsored';
  boostPaymentRef?: string;
  isHidden?: boolean;
  repostedByIds?: string[];
  duetFromCreatorHandle?: string;
  fileSizeBytes?: number;
  cloudinaryPublicId?: string;
  durationSec?: number;
  videoWidth?: number;
  videoHeight?: number;
}

export interface PostSubmitResult {
  ok: boolean;
  error?: string;
  stage?: 'validation' | 'storage' | 'insert';
  videoId?: string;
  uploadedVideoUrl?: string;
  uploadedCoverUrl?: string;
}

export interface PostVideoPayload {
  videoId?: string;
  title: string;
  caption: string;
  hashtags: string[];
  category: VideoCategory;
  mediaUrl: string;
  sourceFile?: File;
  coverUrl?: string;
  isVideoFile: boolean;
  soundId?: string;
  soundName?: string;
  soundPreviewUrl?: string;
  soundDurationSec?: number;
  soundVolume?: number;
  originalVolume?: number;
  soundStartSec?: number;
  filterId?: VideoFilterId;
  qualityLabel?: string;
  privacy?: PrivacySetting;
  textOverlays?: TextOverlayItem[];
  stickers?: StickerOverlayItem[];
  overlays?: MediaOverlayItem[];
  cropAspect?: CropAspect;
  playbackRate?: number;
  duetFromCreatorHandle?: string;
  trimStartSec?: number;
  trimEndSec?: number;
  needsClientProcess?: boolean;
  compressDataSaver?: boolean;
  forceCompress?: boolean;
  hdrInfo?: VideoHdrInfo;
  onProgress?: (pct: number, stageLabel?: string) => void;
  preUploadedVideoUrl?: string;
  preUploadedCoverUrl?: string;
  preUploadedPublicId?: string;
  durationSec?: number;
  videoWidth?: number;
  videoHeight?: number;
  liteMode?: boolean;
}

export interface BackgroundUploadJob {
  id: string;
  videoId?: string;
  title: string;
  thumbnailUrl?: string;
  mediaUrl: string;
  isVideoFile: boolean;
  progress: number;
  stageLabel?: string;
  stage?: 'validation' | 'storage' | 'insert';
  status: 'uploading' | 'paused' | 'waiting_network' | 'complete' | 'error';
  paused?: boolean;
  errorMessage?: string;
  preUploadedVideoUrl?: string;
  preUploadedCoverUrl?: string;
  preUploadedPublicId?: string;
  durationSec?: number;
  videoWidth?: number;
  videoHeight?: number;
  savedVideo?: VideoPost;
  retryPayload: PostVideoPayload;
  uploadSessionId?: string;
  resumeFile?: File;
  compressedReady?: boolean;
  nextChunkIndex?: number;
  totalChunks?: number;
  fileSizeBytes?: number;
  createdAt?: number;
}

export interface ChatAttachment {
  id: string;
  type: 'image' | 'video';
  url: string;
  name: string;
}

export interface EncryptedChatAttachment {
  id: string;
  type: 'image' | 'video';
  name: string;
  ciphertext: string;
  iv: string;
}

export interface EncryptedChatEnvelope {
  ciphertext: string;
  iv: string;
  senderPublicKey: JsonWebKey;
  recipientPublicKey?: JsonWebKey | null;
  keyMode: 'ecdh' | 'sender-only';
  encryptedAttachments?: EncryptedChatAttachment[];
}

export type BookingQuoteStatus = 'Pending' | 'Accepted' | 'Declined' | 'Completed';

export interface BookingQuote {
  id: string;
  title: string;
  amountUgx: number;
  amountLocal: number;
  currency: string;
  eventDate: string;
  location: string;
  deliverables: string;
  status: BookingQuoteStatus;
}

export interface MessageReaction {
  id: string;
  messageId: string;
  threadId: string;
  userId: string;
  emoji: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  recipientId?: string;
  text: string;
  attachments?: ChatAttachment[];
  bookingQuote?: BookingQuote;
  timestamp: string;
  isHireStarter?: boolean;
  isEncrypted?: boolean;
  encryptedEnvelope?: EncryptedChatEnvelope;
  isEdited?: boolean;
  editedAt?: string;
  deletedForEveryone?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  reactions?: MessageReaction[];
  status: 'sent' | 'delivered' | 'read';
}

export interface ChatThread {
  id: string;
  participantId: string;
  participantIds?: string[];
  lastMessage: string;
  lastMessageTime: string;
  unreadCount: number;
  isBusinessChat?: boolean;
  messages: ChatMessage[];
}

export type GiftId =
  | 'rose'
  | 'heart'
  | 'spark-star'
  | 'thumbs-up'
  | 'fire'
  | 'clap'
  | 'balloon'
  | 'coffee'
  | 'ice-cream'
  | 'teddy-bear'
  | 'sunglasses'
  | 'microphone'
  | 'guitar'
  | 'skateboard'
  | 'sneakers'
  | 'perfume'
  | 'gold-chain'
  | 'gold-watch'
  | 'luxury-bag'
  | 'crown'
  | 'royal-throne'
  | 'car'
  | 'yacht'
  | 'private-jet'
  | 'diamond'
  | 'treasure-chest'
  | 'lion'
  | 'dragon'
  | 'phoenix'
  | 'castle'
  | 'island'
  | 'rocket'
  | 'spaceship'
  | 'planet'
  | 'galaxy'
  | 'golden-trophy'
  | 'champion-belt'
  | 'magic-lamp'
  | 'crystal-ball'
  | 'rainbow'
  | 'lightning-storm'
  | 'volcano'
  | 'waterfall'
  | 'aurora-lights'
  | 'shooting-stars'
  | 'royal-diamond-ring'
  | 'golden-dragon-king'
  | 'universe-crown'
  | 'spark-legend'
  | 'spark-god-mode';

export interface GiftItem {
  id: GiftId;
  name: string;
  coins: number;
  emoji: string;
  accentColor: string;
}

export interface GiftTransaction {
  id: string;
  liveId: string;
  liveTitle: string;
  senderId: string;
  senderName: string;
  creatorId: string;
  creatorName: string;
  giftId: GiftId;
  giftName: string;
  giftEmoji: string;
  totalCoins: number;
  creatorDiamonds: number; // 50%
  sparkCoins: number; // 50%
  ugxTotal: number;
  ugxCreator: number; // 50%
  ugxSpark: number; // 50%
  createdAt: string;
}

export interface LiveComment {
  id: string;
  userId?: string;
  userName: string;
  userAvatar?: string;
  followersCount?: number;
  isVerified?: boolean;
  role?: 'host' | 'guest' | 'viewer';
  text: string;
  isGift?: boolean;
  isSystem?: boolean;
}

export type LiveGuestMode = 'voice' | 'video';
export type LiveGuestStatus = 'invited' | 'requested' | 'joined';

export interface LiveGuest {
  id: string;
  liveId?: string;
  hostId?: string;
  userId: string;
  name: string;
  avatar: string;
  mode: LiveGuestMode;
  status: LiveGuestStatus;
  isMuted: boolean;
  isSpeaking: boolean;
  joinedAt: number;
}

export interface StatusVideoItem {
  id: string;
  userId: string;
  videoUrl: string;
  caption?: string;
  durationSec: number;
  likesCount: number;
  likedByMe: boolean;
  createdAt: string;
  expiresAt: number;
}

export interface LiveStream {
  id: string;
  creatorId: string;
  creatorName?: string;
  creatorAvatar?: string;
  title: string;
  category: LiveCategory | VideoCategory;
  coverImage: string;
  videoUrl?: string;
  isLive: boolean;
  viewersCount: number;
  peakViewers: number;
  heartsCount: number;
  diamondsEarned: number; // Creator 50% share
  sparkEarned: number; // Spark 50% share
  giftsCount: number;
  roseGoalCount?: number;
  roseGoalTarget?: number;
  startedAt: number;
  comments: LiveComment[];
  pinnedComment?: LiveComment | null;
  guests?: LiveGuest[];
}

export type NotificationType =
  | 'like'
  | 'comment'
  | 'reply'
  | 'follow'
  | 'follower'
  | 'message'
  | 'new_post'
  | 'repost'
  | 'enquiry'
  | 'gift'
  | 'live'
  | 'payment'
  | 'milestone';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  time: string;
  read: boolean;
  recipientUserId?: string;
  actorId?: string;
  actorName?: string;
  actorAvatar?: string;
  entityType?: 'video' | 'chat' | 'profile' | 'live' | 'gift' | 'enquiry' | string;
  entityId?: string;
  createdAt?: string;
  targetUserId?: string;
  targetThreadId?: string;
  targetLiveId?: string;
  targetVideoId?: string;
  targetEnquiryId?: string;
  senderName?: string;
  senderAvatar?: string;
}

export interface CoinPackage {
  id: string;
  coins: number;
  ugx: number;
  popular?: boolean;
}

export interface BoostPackage {
  id: string;
  days: number;
  label: string;
  ugx: number;
  reachLabel: string;
}

export interface CoinPurchase {
  id: string;
  userId: string;
  coins: number;
  ugx: number;
  method: string;
  accountRef: string;
  createdAt: string;
}

export type CashOutStatus = 'Pending' | 'Successful' | 'Rejected';

export interface CashOutRecord {
  id: string;
  userId: string;
  ugx: number;
  amountLocal: number;
  currency: string;
  method: string;
  accountNumber: string;
  status: CashOutStatus;
  date: string;
}

export interface ReportItem {
  id: string;
  targetType: 'video' | 'user';
  targetId: string;
  targetTitle: string;
  targetUserId?: string;
  targetUserName?: string;
  reporterId: string;
  reporterName: string;
  reason: string;
  createdAt: string;
}

export interface CreatorReview {
  id: string;
  creatorId: string;
  reviewerId: string;
  reviewerName: string;
  reviewerAvatar: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface EnquiryAttachment {
  id: string;
  name: string;
  type: 'image' | 'video' | 'file';
  url: string;
}

export interface EnquiryReply {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt: string;
}

export interface BusinessEnquiry {
  id: string;
  creatorId: string;
  senderId: string;
  senderName: string;
  senderHandle: string;
  senderAvatar: string;
  whatWanted: string;
  whenNeeded: string;
  requirements: string;
  attachments: EnquiryAttachment[];
  status: 'pending' | 'replied' | 'completed';
  replies: EnquiryReply[];
  createdAt: string;
}

export interface PaymentReceipt {
  id: string;
  txRef: string;
  payerId: string;
  payerName: string;
  recipientId?: string;
  recipientName?: string;
  purpose: 'coins' | 'gift' | 'boost';
  targetId?: string;
  targetLabel?: string;
  method: string;
  country: CountryCode;
  currency: string;
  amountLocal: number;
  ugxAmount: number;
  feeUgx: number;
  netUgx: number;
  status: 'successful' | 'failed' | 'cancelled';
  provider: 'flutterwave' | 'simulated_momo' | 'mtn_momo';
  createdAt: string;
}

export interface AnalyticsEvent {
  id: string;
  eventType:
    | 'session'
    | 'watch'
    | 'completion'
    | 'upload_success'
    | 'upload_fail'
    | 'playback_success'
    | 'playback_fail'
    | 'business_visit'
    | 'crash';
  userId?: string;
  targetId?: string;
  durationSec?: number;
  createdAt: number;
}

export interface AppState {
  currentUserId: string | null;
  adminEmail?: string | null;
  dataSaver?: boolean;
  tapToPlayVideos?: boolean;
  users: User[];
  videos: VideoPost[];
  stories: StoryItem[];
  chats: ChatThread[];
  liveStreams: LiveStream[];
  giftTransactions: GiftTransaction[];
  coinPurchases: CoinPurchase[];
  cashOuts: CashOutRecord[];
  notifications: NotificationItem[];
  reviews: CreatorReview[];
  reports: ReportItem[];
  enquiries?: BusinessEnquiry[];
  paymentReceipts?: PaymentReceipt[];
  analyticsEvents?: AnalyticsEvent[];
  uploadedSounds?: SoundTrack[];
}
