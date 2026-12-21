export type UserRole = 'creator' | 'hirer';

export type CountryCode =
  | 'Uganda'
  | 'Kenya'
  | 'Tanzania'
  | 'Rwanda'
  | 'Nigeria'
  | 'Ghana'
  | 'South Africa'
  | 'UK'
  | 'USA';

export type VideoCategory = 'Music' | 'Dance' | 'Comedy' | 'Beauty' | 'Business';

export type NavTab = 'home' | 'discover' | 'create' | 'chat' | 'profile';

export type FeedTab = 'for-you' | 'following' | 'live';

export interface User {
  id: string;
  name: string;
  handle: string;
  phone: string;
  password?: string;
  role: UserRole;
  country: CountryCode;
  avatar: string;
  bio: string;
  skills: string[];
  rating: number;
  reviewsCount: number;
  followersCount: number;
  followingIds: string[];
  savedVideoIds: string[];
  coins: number;
  diamonds: number; // 50% of received gift coins
  totalGiftsReceived: number;
  online: boolean;
  lastSeen: string;
  isVerified?: boolean;
  businessDescription?: string;
  businessLocation?: string;
  businessPhotos?: string[];
}

export interface CommentItem {
  id: string;
  userId: string;
  userName: string;
  userHandle: string;
  userAvatar: string;
  text: string;
  createdAt: string;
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

export type PrivacySetting = 'Everyone' | 'Friends' | 'Only Me';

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
  bpm: number;
  notes: number[];
}

export interface VideoPost {
  id: string;
  creatorId: string;
  title: string;
  caption: string;
  hashtags: string[];
  category: VideoCategory;
  mediaUrl: string;
  isVideoFile?: boolean;
  likesCount: number;
  likedByMe: boolean;
  sharesCount: number;
  comments: CommentItem[];
  createdAt: string;
  soundName: string;
  soundId?: string;
  remixType?: 'duet' | 'stitch';
  remixSourceId?: string;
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
}

export interface ChatAttachment {
  id: string;
  type: 'image' | 'video';
  url: string;
  name: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  attachments?: ChatAttachment[];
  timestamp: string;
  isHireStarter?: boolean;
  status: 'sent' | 'delivered' | 'read';
}

export interface ChatThread {
  id: string;
  participantId: string;
  lastMessage: string;
  lastMessageTime: string;
  unreadCount: number;
  messages: ChatMessage[];
}

export type GiftId = 'rose' | 'star' | 'fire' | 'crown' | 'diamond';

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
  userName: string;
  text: string;
  isGift?: boolean;
}

export interface LiveStream {
  id: string;
  creatorId: string;
  title: string;
  category: VideoCategory;
  coverImage: string;
  isLive: boolean;
  viewersCount: number;
  peakViewers: number;
  heartsCount: number;
  diamondsEarned: number; // Creator 50% share
  sparkEarned: number; // Spark 50% share
  giftsCount: number;
  startedAt: number;
  comments: LiveComment[];
}

export type NotificationType =
  | 'like'
  | 'follower'
  | 'message'
  | 'gift'
  | 'live'
  | 'payment';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  time: string;
  read: boolean;
  targetUserId?: string;
  targetLiveId?: string;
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

export type CashOutStatus = 'Pending' | 'Successful';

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

export interface AppState {
  currentUserId: string | null;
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
}
