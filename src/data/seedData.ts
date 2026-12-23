import {
  AppState,
  BoostPackage,
  CashOutRecord,
  CoinPackage,
  CreatorReview,
  GiftItem,
  ReportItem,
  SoundTrack,
  User,
  VideoPost,
  LiveStream,
  ChatThread,
  NotificationItem,
  GiftTransaction,
} from '../types';

export const ADMIN_ALLOWED_EMAILS = ['ampurirejoshua69@gmail.com'] as const;

export const SPARK_LOGO = '/assets/aistudio/Screenshot_20261127-224100__1___1__22686f34.png';

export const SPARK_DOWNLOAD_LOGO =
  '/assets/aistudio/Screenshot_20261127-224100__1___1__22686f34__3__25ad44ed.png';

export const UGX_PER_COIN = 10; // 100 Coins = 1,000 UGX

export const COIN_PACKAGES: CoinPackage[] = [
  { id: 'pkg-100', coins: 100, ugx: 1000 },
  { id: 'pkg-500', coins: 500, ugx: 5000, popular: true },
  { id: 'pkg-1000', coins: 1000, ugx: 10000 },
  { id: 'pkg-5000', coins: 5000, ugx: 50000 },
];

export const BOOST_PACKAGES: BoostPackage[] = [
  { id: 'boost-1d', days: 1, label: '1 Day Boost', ugx: 5000, reachLabel: '+2,500 Est. Views' },
  { id: 'boost-3d', days: 3, label: '3 Days Boost', ugx: 12000, reachLabel: '+9,000 Est. Views' },
  { id: 'boost-7d', days: 7, label: '7 Days Boost', ugx: 25000, reachLabel: '+25,000 Est. Views' },
];

export const DEFAULT_LIVE_ROSE_GOAL = 500;

export const GIFTS: GiftItem[] = [
  { id: 'rose', name: 'Rose', coins: 1, emoji: '🌹', accentColor: '#FB7185' },
  { id: 'heart', name: 'Small Heart', coins: 2, emoji: '❤️', accentColor: '#F43F5E' },
  { id: 'spark-star', name: 'Spark Star', coins: 3, emoji: '⭐', accentColor: '#FACC15' },
  { id: 'thumbs-up', name: 'Thumbs Up', coins: 5, emoji: '👍', accentColor: '#60A5FA' },
  { id: 'fire', name: 'Fire', coins: 10, emoji: '🔥', accentColor: '#FB923C' },
  { id: 'clap', name: 'Clap', coins: 15, emoji: '👏', accentColor: '#FBBF24' },
  { id: 'balloon', name: 'Balloon', coins: 20, emoji: '🎈', accentColor: '#F87171' },
  { id: 'coffee', name: 'Coffee', coins: 25, emoji: '☕', accentColor: '#D97706' },
  { id: 'ice-cream', name: 'Ice Cream', coins: 30, emoji: '🍦', accentColor: '#F9A8D4' },
  { id: 'teddy-bear', name: 'Teddy Bear', coins: 50, emoji: '🧸', accentColor: '#C084FC' },
  { id: 'sunglasses', name: 'Sunglasses', coins: 60, emoji: '🕶️', accentColor: '#94A3B8' },
  { id: 'microphone', name: 'Microphone', coins: 75, emoji: '🎤', accentColor: '#A78BFA' },
  { id: 'guitar', name: 'Guitar', coins: 100, emoji: '🎸', accentColor: '#EF4444' },
  { id: 'skateboard', name: 'Skateboard', coins: 120, emoji: '🛹', accentColor: '#34D399' },
  { id: 'sneakers', name: 'Sneakers', coins: 150, emoji: '👟', accentColor: '#38BDF8' },
  { id: 'perfume', name: 'Perfume', coins: 200, emoji: '🌸', accentColor: '#F472B6' },
  { id: 'gold-chain', name: 'Gold Chain', coins: 250, emoji: '⛓️', accentColor: '#FBBF24' },
  { id: 'gold-watch', name: 'Gold Watch', coins: 300, emoji: '⌚', accentColor: '#F59E0B' },
  { id: 'luxury-bag', name: 'Luxury Bag', coins: 400, emoji: '👜', accentColor: '#FB7185' },
  { id: 'crown', name: 'Crown', coins: 500, emoji: '👑', accentColor: '#FACC15' },
  { id: 'royal-throne', name: 'Royal Throne', coins: 600, emoji: '🪑', accentColor: '#EAB308' },
  { id: 'car', name: 'Sports Car', coins: 750, emoji: '🏎️', accentColor: '#F97316' },
  { id: 'yacht', name: 'Yacht', coins: 800, emoji: '🛥️', accentColor: '#22D3EE' },
  { id: 'private-jet', name: 'Private Jet', coins: 1000, emoji: '✈️', accentColor: '#93C5FD' },
  { id: 'diamond', name: 'Diamond', coins: 1200, emoji: '💎', accentColor: '#38BDF8' },
  { id: 'treasure-chest', name: 'Treasure Chest', coins: 1500, emoji: '🧰', accentColor: '#F59E0B' },
  { id: 'lion', name: 'Golden Lion', coins: 2000, emoji: '🦁', accentColor: '#FBBF24' },
  { id: 'dragon', name: 'Dragon', coins: 2500, emoji: '🐉', accentColor: '#10B981' },
  { id: 'phoenix', name: 'Phoenix', coins: 3000, emoji: '🦅', accentColor: '#F97316' },
  { id: 'castle', name: 'Castle', coins: 4000, emoji: '🏰', accentColor: '#C084FC' },
  { id: 'island', name: 'Island', coins: 5000, emoji: '🏝️', accentColor: '#2DD4BF' },
  { id: 'rocket', name: 'Rocket', coins: 6000, emoji: '🚀', accentColor: '#60A5FA' },
  { id: 'spaceship', name: 'Spaceship', coins: 7500, emoji: '🛸', accentColor: '#818CF8' },
  { id: 'planet', name: 'Planet', coins: 8000, emoji: '🪐', accentColor: '#F59E0B' },
  { id: 'galaxy', name: 'Galaxy', coins: 10000, emoji: '🌌', accentColor: '#A855F7' },
  { id: 'golden-trophy', name: 'Golden Trophy', coins: 12000, emoji: '🏆', accentColor: '#FACC15' },
  { id: 'champion-belt', name: 'Champion Belt', coins: 15000, emoji: '🥊', accentColor: '#EF4444' },
  { id: 'magic-lamp', name: 'Magic Lamp', coins: 20000, emoji: '🪔', accentColor: '#F59E0B' },
  { id: 'crystal-ball', name: 'Crystal Ball', coins: 25000, emoji: '🔮', accentColor: '#C084FC' },
  { id: 'rainbow', name: 'Rainbow', coins: 30000, emoji: '🌈', accentColor: '#EC4899' },
  { id: 'lightning-storm', name: 'Lightning Storm', coins: 40000, emoji: '⚡', accentColor: '#FDE047' },
  { id: 'volcano', name: 'Volcano', coins: 50000, emoji: '🌋', accentColor: '#EA580C' },
  { id: 'waterfall', name: 'Waterfall', coins: 60000, emoji: '🌊', accentColor: '#0EA5E9' },
  { id: 'aurora-lights', name: 'Aurora Lights', coins: 75000, emoji: '🌌', accentColor: '#2DD4BF' },
  { id: 'shooting-stars', name: 'Shooting Stars', coins: 100000, emoji: '☄️', accentColor: '#FBBF24' },
  { id: 'royal-diamond-ring', name: 'Royal Diamond Ring', coins: 150000, emoji: '💍', accentColor: '#67E8F9' },
  { id: 'golden-dragon-king', name: 'Golden Dragon King', coins: 200000, emoji: '🐲', accentColor: '#F59E0B' },
  { id: 'universe-crown', name: 'Universe Crown', coins: 300000, emoji: '👑', accentColor: '#A855F7' },
  { id: 'spark-legend', name: 'Spark Legend', coins: 500000, emoji: '🔥', accentColor: '#F43F5E' },
  { id: 'spark-god-mode', name: 'Spark God Mode', coins: 1000000, emoji: '⚡', accentColor: '#FACC15' },
];

export const GIFTER_LEVEL_THRESHOLDS = [
  0, 50, 150, 400, 1000, 2500, 5000, 10000, 25000, 50000,
] as const;

export function getGifterLevel(totalCoinsGifted = 0): {
  level: number;
  currentMin: number;
  nextThreshold: number | null;
  progressPct: number;
  badgeColor: string;
} {
  const safeTotal = Math.max(0, Math.floor(totalCoinsGifted || 0));
  let level = 1;
  for (let i = 0; i < GIFTER_LEVEL_THRESHOLDS.length; i += 1) {
    if (safeTotal >= GIFTER_LEVEL_THRESHOLDS[i]) {
      level = i + 1;
    }
  }
  const currentMin = GIFTER_LEVEL_THRESHOLDS[level - 1] ?? 0;
  const nextThreshold = GIFTER_LEVEL_THRESHOLDS[level] ?? null;
  const progressPct =
    nextThreshold === null
      ? 100
      : Math.min(
          100,
          Math.max(0, Math.round(((safeTotal - currentMin) / (nextThreshold - currentMin)) * 100))
        );
  const badgeColor =
    level >= 8
      ? 'from-amber-400 to-rose-500'
      : level >= 5
      ? 'from-fuchsia-500 to-indigo-500'
      : level >= 3
      ? 'from-violet-500 to-cyan-500'
      : 'from-zinc-600 to-zinc-500';
  return { level, currentMin, nextThreshold, progressPct, badgeColor };
}

export const CATEGORIES = [
  'Entertainment',
  'Comedy',
  'Music',
  'Sports',
  'Technology',
  'Education',
  'Fashion',
  'Beauty',
  'Food',
  'Travel',
  'Business',
  'Construction',
  'Agriculture',
  'Engineering',
  'Professional services',
] as const;

export const MUSIC_SOUND_CATEGORIES = [
  'Trending sounds',
  'Afrobeats',
  'Amapiano',
  'Gospel',
  'Hip Hop',
  'Comedy sounds',
  'Uganda sounds',
] as const;

export const POPULAR_SKILLS = [
  'Music Production',
  'Afrobeats Choreography',
  'Wardrobe Styling',
  'Event MC',
  'Bridal Makeup',
  'Commercial Video',
  'Civil Engineering',
  'Graphic Design',
  'Software Development',
  'Agribusiness Consulting',
] as const;

export const TRENDING_TOPICS = [
  { id: 'top-ug', title: 'Kampala Streetwear & Design', category: 'Fashion', postsLabel: '420 clips' },
  { id: 'top-afro', title: 'Afrobeats Studio Sessions', category: 'Music', postsLabel: '890 clips' },
  { id: 'top-biz', title: 'Hire Local Freelancers', category: 'Business', postsLabel: '315 clips' },
  { id: 'top-tech', title: 'East Africa Tech Builders', category: 'Technology', postsLabel: '205 clips' },
  { id: 'top-agri', title: 'Smart Farming Uganda', category: 'Agriculture', postsLabel: '160 clips' },
] as const;

export const LIVE_CATEGORIES = [
  'Business',
  'Chat',
  'Music',
  'Comedy',
  'Church',
  'Sports',
] as const;

export const MAX_COHOST_GUESTS = 15; // Host (1) + Guests (15) = 16 people total

export const INVITABLE_LIVE_VIEWERS = [
  { id: 'viewer-sarah', name: 'Sarah N.', avatar: '/src/assets/images/creator_beauty_glam_1796742346912.jpg' },
  { id: 'viewer-david', name: 'David O.', avatar: '/src/assets/images/creator_music_studio_1796742346053.jpg' },
  { id: 'viewer-grace', name: 'Grace M.', avatar: '/src/assets/images/creator_fashion_kampala_1796742346048.jpg' },
  { id: 'viewer-brian', name: 'Brian K.', avatar: '/src/assets/images/creator_comedy_podcast_1796742346357.jpg' },
  { id: 'viewer-ruth', name: 'Ruth A.', avatar: '/src/assets/images/creator_dance_stage_1796742345627.jpg' },
  { id: 'viewer-ivan', name: 'Ivan S.', avatar: '/src/assets/images/creator_music_studio_1796742346053.jpg' },
  { id: 'viewer-faith', name: 'Faith L.', avatar: '/src/assets/images/creator_beauty_glam_1796742346912.jpg' },
  { id: 'viewer-joel', name: 'Joel T.', avatar: '/src/assets/images/creator_comedy_podcast_1796742346357.jpg' },
  { id: 'viewer-brenda', name: 'Brenda W.', avatar: '/src/assets/images/creator_fashion_kampala_1796742346048.jpg' },
  { id: 'viewer-kelvin', name: 'Kelvin P.', avatar: '/src/assets/images/creator_dance_stage_1796742345627.jpg' },
  { id: 'viewer-esther', name: 'Esther K.', avatar: '/src/assets/images/creator_beauty_glam_1796742346912.jpg' },
  { id: 'viewer-musa', name: 'Musa R.', avatar: '/src/assets/images/creator_music_studio_1796742346053.jpg' },
  { id: 'viewer-diana', name: 'Diana B.', avatar: '/src/assets/images/creator_fashion_kampala_1796742346048.jpg' },
  { id: 'viewer-peter', name: 'Peter C.', avatar: '/src/assets/images/creator_comedy_podcast_1796742346357.jpg' },
  { id: 'viewer-gloria', name: 'Gloria T.', avatar: '/src/assets/images/creator_dance_stage_1796742345627.jpg' },
] as const;

export const SHARE_FRIENDS: { id: string; name: string; handle: string; avatar: string }[] = [
  {
    id: 'friend-mwebembezi',
    name: 'Mwebembezi',
    handle: '@mwebembezi.ug',
    avatar: '/src/assets/images/creator_music_studio_1796742346053.jpg',
  },
  {
    id: 'friend-ptgs2006',
    name: 'PTGS2006',
    handle: '@ptgs2006',
    avatar: '/src/assets/images/creator_comedy_podcast_1796742346357.jpg',
  },
  {
    id: 'friend-haberts',
    name: 'Haberts Aine',
    handle: '@haberts.aine',
    avatar: '/src/assets/images/creator_dance_stage_1796742345627.jpg',
  },
  {
    id: 'friend-owarugura',
    name: 'owa Rugura',
    handle: '@owarugura',
    avatar: '/src/assets/images/creator_fashion_kampala_1796742346048.jpg',
  },
  {
    id: 'friend-emmathetr',
    name: 'emmathetr ossard2',
    handle: '@emmathetr.ossard2',
    avatar: '/src/assets/images/creator_beauty_glam_1796742346912.jpg',
  },
  {
    id: 'friend-djlyat',
    name: 'DJ lyat',
    handle: '@djlyat',
    avatar: '/src/assets/images/creator_music_studio_1796742346053.jpg',
  },
];

export const TRENDING_HASHTAGS = [
  '#AfrobeatsUG',
  '#KampalaCreators',
  '#SparkLive',
  '#BUSINESS',
  '#DanceChallenge',
  '#StudioSession',
  '#BridalGlam',
  '#ComedyNight',
];

export const TRENDING_SOUNDS: SoundTrack[] = [
  {
    id: 'snd-midnight-violet',
    title: 'Midnight Violet Riddim',
    artist: 'Kato Beats (Royalty-Free)',
    duration: '3:00',
    durationSec: 180,
    isFullSong: true,
    bpm: 108,
    notes: [261.63, 311.13, 392.0, 466.16, 392.0, 311.13],
    category: 'Afrobeats',
    useCount: '18.4K uses',
  },
  {
    id: 'snd-kampala-bounce',
    title: 'Kampala Bounce',
    artist: 'Zara & Kato (Royalty-Free)',
    duration: '3:00',
    durationSec: 180,
    isFullSong: true,
    bpm: 116,
    notes: [293.66, 349.23, 440.0, 523.25, 440.0, 349.23],
    category: 'Uganda sounds',
    useCount: '24.1K uses',
  },
  {
    id: 'snd-amapiano-log',
    title: 'Kampala Log Drum Groove',
    artist: 'DJ Mwebembezi (Royalty-Free)',
    duration: '3:00',
    durationSec: 180,
    isFullSong: true,
    bpm: 113,
    notes: [196.0, 233.08, 293.66, 349.23, 293.66],
    category: 'Amapiano',
    useCount: '15.2K uses',
  },
  {
    id: 'snd-gospel-choir',
    title: 'Morning Praise Keys',
    artist: 'Grace Worship Lab (Royalty-Free)',
    duration: '3:00',
    durationSec: 180,
    isFullSong: true,
    bpm: 84,
    notes: [261.63, 329.63, 392.0, 523.25, 392.0],
    category: 'Gospel',
    useCount: '9.8K uses',
  },
  {
    id: 'snd-hiphop-808',
    title: 'Kololo 808 Cypher',
    artist: 'Tendo Audio (Royalty-Free)',
    duration: '3:00',
    durationSec: 180,
    isFullSong: true,
    bpm: 94,
    notes: [174.61, 207.65, 261.63, 233.08, 174.61],
    category: 'Hip Hop',
    useCount: '11.6K uses',
  },
  {
    id: 'snd-comedy-boing',
    title: 'Skit Punchline Pop',
    artist: 'Milo FX (Royalty-Free)',
    duration: '1:30',
    durationSec: 90,
    isFullSong: true,
    bpm: 132,
    notes: [392.0, 523.25, 659.25, 440.0, 587.33],
    category: 'Comedy sounds',
    useCount: '31.0K uses',
  },
  {
    id: 'snd-velvet-keys',
    title: 'Velvet Morning Lo-Fi',
    artist: 'Studio Keys (Royalty-Free)',
    duration: '3:00',
    durationSec: 180,
    isFullSong: true,
    bpm: 88,
    notes: [220.0, 261.63, 329.63, 392.0, 329.63],
    category: 'Afrobeats',
    useCount: '7.4K uses',
  },
  {
    id: 'snd-uganda-kadongo',
    title: 'Pearl Acoustic Strings',
    artist: 'Entebbe Folk Collective (Royalty-Free)',
    duration: '3:00',
    durationSec: 180,
    isFullSong: true,
    bpm: 102,
    notes: [246.94, 293.66, 369.99, 440.0, 369.99],
    category: 'Uganda sounds',
    useCount: '13.9K uses',
  },
  {
    id: 'snd-sunset-acoustic',
    title: 'Clean Cut Acoustic',
    artist: 'Nadia Studio (Royalty-Free)',
    duration: '3:00',
    durationSec: 180,
    isFullSong: true,
    bpm: 96,
    notes: [246.94, 293.66, 369.99, 440.0, 369.99],
    category: 'Gospel',
    useCount: '6.2K uses',
  },
  {
    id: 'snd-amapiano-sunset',
    title: 'Violet Piano Bassline',
    artist: 'Ssemakula Beats (Royalty-Free)',
    duration: '3:00',
    durationSec: 180,
    isFullSong: true,
    bpm: 112,
    notes: [220.0, 261.63, 311.13, 392.0, 311.13],
    category: 'Amapiano',
    useCount: '10.3K uses',
  },
];

const SEED_USERS: User[] = [
  {
    id: 'creator-zara',
    name: 'Zara K.',
    handle: '@zara.moves',
    phone: '+256771234567',
    role: 'creator',
    country: 'Uganda',
    avatar: '/src/assets/images/creator_dance_stage_1796742345627.jpg',
    bio: 'Lead Afrobeats choreographer & stage dancer in Kampala. Available for music videos, weddings & brand campaigns.',
    skills: ['Afrobeats Choreography', 'Music Video Dance', 'Event Performance'],
    rating: 5.0,
    reviewsCount: 1,
    verifiedJobsCount: 1,
    followersCount: 18400,
    followingIds: [],
    savedVideoIds: [],
    coins: 600,
    diamonds: 4250,
    realEarningsUgx: 0,
    totalGiftsReceived: 28,
    online: true,
    lastSeen: 'Online',
    isVerified: true,
    services: [
      { id: 'srv-zara-1', title: 'Music Video Choreography', priceLabel: 'From 500,000 UGX', description: 'Custom choreography + 4 studio dancers.' },
      { id: 'srv-zara-2', title: 'Wedding Reception Dance Crew', priceLabel: 'From 400,000 UGX', description: 'High-energy entrance performance.' },
    ],
    businessDescription:
      'Zara Dance Crew & Choreography Agency.\n\nProfessional Afrobeats dancers for music videos, TV commercials, weddings, corporate events, and live stage tours. Rehearsal studio available with full lighting and wardrobe coordination.',
    businessLocation: 'Bukoto Street · Kampala, Uganda',
    businessPhotos: [
      '/src/assets/images/creator_dance_stage_1796742345627.jpg',
      '/src/assets/images/creator_fashion_kampala_1796742346048.jpg',
    ],
  },
  {
    id: 'creator-kato',
    name: 'Kato Beats',
    handle: '@katobeats',
    phone: '+256702345678',
    role: 'creator',
    country: 'Uganda',
    avatar: '/src/assets/images/creator_music_studio_1796742346053.jpg',
    bio: 'Afropop producer, vocalist & sound designer. Hit me up for custom jingles, studio sessions, and live vocals.',
    skills: ['Music Production', 'Vocal Recording', 'Commercial Jingles'],
    rating: 5.0,
    reviewsCount: 1,
    verifiedJobsCount: 1,
    followersCount: 12900,
    followingIds: [],
    savedVideoIds: [],
    coins: 320,
    diamonds: 3100,
    realEarningsUgx: 0,
    totalGiftsReceived: 19,
    online: true,
    lastSeen: 'Online',
    isVerified: true,
    services: [
      { id: 'srv-kato-1', title: '30s Commercial Brand Jingle', priceLabel: 'From 300,000 UGX', description: 'Original beat + vocals + mastering in 48 hours.' },
      { id: 'srv-kato-2', title: 'Studio Vocal Session', priceLabel: 'From 150,000 UGX', description: 'Full tracking and vocal mix in Ntinda.' },
    ],
    businessDescription:
      'Kato Beats Recording & Audio House.\n\nFull mixing, mastering, custom brand jingles, Afropop instrumentals, podcast audio engineering, and live vocal tracking. Fast 48-hour turnaround for commercial campaigns.',
    businessLocation: 'Ntinda Complex · Kampala, Uganda',
    businessPhotos: [
      '/src/assets/images/creator_music_studio_1796742346053.jpg',
    ],
  },
  {
    id: 'creator-nadia',
    name: 'Nadia Couture',
    handle: '@nadiacouture',
    phone: '+256783456789',
    role: 'creator',
    country: 'Uganda',
    avatar: '/src/assets/images/creator_fashion_kampala_1796742346048.jpg',
    bio: 'Fashion entrepreneur & wardrobe stylist crafting modern East African streetwear for shoots and launches.',
    skills: ['Wardrobe Styling', 'Brand Apparel', 'Lookbook Direction'],
    rating: 0,
    reviewsCount: 0,
    verifiedJobsCount: 0,
    followersCount: 22600,
    followingIds: [],
    savedVideoIds: [],
    coins: 900,
    diamonds: 2400,
    realEarningsUgx: 0,
    totalGiftsReceived: 15,
    online: false,
    lastSeen: 'Last seen 12m ago',
    isVerified: true,
    services: [
      { id: 'srv-nadia-1', title: 'Lookbook Wardrobe Styling', priceLabel: 'From 280,000 UGX', description: 'Complete styling for shoots & campaigns.' },
    ],
    businessDescription:
      'Nadia Couture Atelier & Styling.\n\nCustom tailored East African streetwear, bridal reception outfits, brand uniforms, and full lookbook wardrobe styling. Walk-ins and custom fittings by appointment.',
    businessLocation: 'Kampala Boulevard · Kampala, Uganda',
    businessPhotos: [
      '/src/assets/images/creator_fashion_kampala_1796742346048.jpg',
    ],
  },
  {
    id: 'creator-milo',
    name: 'Milo Laughs',
    handle: '@milolaughs',
    phone: '+256754567890',
    role: 'creator',
    country: 'Kenya',
    avatar: '/src/assets/images/creator_comedy_podcast_1796742346357.jpg',
    bio: 'Stand-up comic, corporate MC & viral skit creator. Book me for your product launch or comedy night.',
    skills: ['Event MC', 'Comedy Skits', 'Product Launch Hosting'],
    rating: 0,
    reviewsCount: 0,
    verifiedJobsCount: 0,
    followersCount: 31200,
    followingIds: [],
    savedVideoIds: [],
    coins: 450,
    diamonds: 1850,
    realEarningsUgx: 0,
    totalGiftsReceived: 21,
    online: true,
    lastSeen: 'Online',
    isVerified: true,
    services: [
      { id: 'srv-milo-1', title: 'Corporate Event MC & Comedy', priceLabel: 'From 18,000 KSH', description: 'Live hosting across Nairobi, Kampala & Kigali.' },
    ],
    businessDescription:
      'Milo Laughs Entertainment & MC Services.\n\nCorporate event hosting, brand comedy skits, product launch activations, and live stand-up bookings across Kenya, Uganda, and Rwanda.',
    businessLocation: 'Westlands · Nairobi, Kenya',
    businessPhotos: [
      '/src/assets/images/creator_comedy_podcast_1796742346357.jpg',
    ],
  },
  {
    id: 'creator-amina',
    name: 'Amina Glam',
    handle: '@aminaglam',
    phone: '+256775678901',
    role: 'creator',
    country: 'Tanzania',
    avatar: '/src/assets/images/creator_beauty_glam_1796742346912.jpg',
    bio: 'Editorial & bridal makeup artist. Clean glow, editorial campaigns, and on-set glam for video shoots.',
    skills: ['Bridal Makeup', 'Editorial Glam', 'On-Set Beauty'],
    rating: 0,
    reviewsCount: 0,
    verifiedJobsCount: 0,
    followersCount: 27800,
    followingIds: [],
    savedVideoIds: [],
    coins: 200,
    diamonds: 2950,
    realEarningsUgx: 0,
    totalGiftsReceived: 32,
    online: false,
    lastSeen: 'Last seen today at 14:20',
    isVerified: true,
    services: [
      { id: 'srv-amina-1', title: 'Editorial & Bridal Glam', priceLabel: 'From 250,000 TZS', description: 'Camera-ready skin prep and full glam.' },
    ],
    businessDescription:
      'Amina Glam Beauty Studio.\n\nBridal glam packages, editorial photoshoot makeup, skincare prep, and on-set beauty direction for film and music video productions.',
    businessLocation: 'Masaki · Dar es Salaam, Tanzania',
    businessPhotos: [
      '/src/assets/images/creator_beauty_glam_1796742346912.jpg',
    ],
  },
];

const SEED_VIDEOS: VideoPost[] = [
  {
    id: 'vid-1',
    creatorId: 'creator-zara',
    title: 'Purple Energy Afrobeats Routine',
    caption: 'New 8-count Kampala studio routine ready for your next music video or brand campaign.',
    hashtags: ['#AfrobeatsUG', '#DanceChallenge', '#KampalaCreators'],
    category: 'Dance',
    mediaUrl: '/src/assets/images/creator_dance_stage_1796742345627.jpg',
    likesCount: 4820,
    likedByMe: false,
    sharesCount: 312,
    soundName: 'Midnight Violet Riddim · Kato Beats',
    soundId: 'snd-midnight-violet',
    createdAt: '2h ago',
    comments: [
      {
        id: 'c-1',
        userId: 'creator-kato',
        userName: 'Kato Beats',
        userHandle: '@katobeats',
        userAvatar: '/src/assets/images/creator_music_studio_1796742346053.jpg',
        text: 'The footwork on that beat drop is unreal.',
        createdAt: '1h ago',
      },
      {
        id: 'c-2',
        userId: 'creator-amina',
        userName: 'Amina Glam',
        userHandle: '@aminaglam',
        userAvatar: '/src/assets/images/creator_beauty_glam_1796742346912.jpg',
        text: 'Need your crew for our beauty launch next month!',
        createdAt: '42m ago',
      },
    ],
  },
  {
    id: 'vid-2',
    creatorId: 'creator-kato',
    title: 'Late Night Vocal Session',
    caption: 'Tracking harmonies for a new fintech commercial jingle. Swipe or tap BUSINESS if your brand needs a signature sound.',
    hashtags: ['#StudioSession', '#AfrobeatsUG', '#BUSINESS'],
    category: 'Music',
    mediaUrl: '/src/assets/images/creator_music_studio_1796742346053.jpg',
    likesCount: 3290,
    likedByMe: true,
    sharesCount: 194,
    soundName: 'Kampala Bounce · Zara & Kato',
    soundId: 'snd-kampala-bounce',
    createdAt: '4h ago',
    comments: [
      {
        id: 'c-3',
        userId: 'creator-zara',
        userHandle: '@zara.moves',
        userName: 'Zara K.',
        userAvatar: '/src/assets/images/creator_dance_stage_1796742345627.jpg',
        text: 'Send me the stems, choreo loading!',
        createdAt: '3h ago',
      },
    ],
  },
  {
    id: 'vid-3',
    creatorId: 'creator-nadia',
    title: 'Violet Tailored Streetwear Drop',
    caption: 'Behind the scenes building custom capsule uniforms and lookbook styling for creative teams.',
    hashtags: ['#KampalaCreators', '#BUSINESS', '#SparkLive'],
    category: 'Business',
    mediaUrl: '/src/assets/images/creator_fashion_kampala_1796742346048.jpg',
    likesCount: 2740,
    likedByMe: false,
    sharesCount: 168,
    soundName: 'Clean Cut Acoustic · Nadia Studio',
    soundId: 'snd-sunset-acoustic',
    createdAt: '6h ago',
    comments: [
      {
        id: 'c-4',
        userId: 'creator-milo',
        userName: 'Milo Laughs',
        userHandle: '@milolaughs',
        userAvatar: '/src/assets/images/creator_comedy_podcast_1796742346357.jpg',
        text: 'That purple sleeve trim is clean.',
        createdAt: '5h ago',
      },
    ],
  },
  {
    id: 'vid-4',
    creatorId: 'creator-milo',
    title: 'When the Client Says "Make It Viral"',
    caption: 'Every creative director knows this exact phone call. Booking weekend corporate gigs & comedy nights now.',
    hashtags: ['#ComedyNight', '#KampalaCreators', '#BUSINESS'],
    category: 'Comedy',
    mediaUrl: '/src/assets/images/creator_comedy_podcast_1796742346357.jpg',
    likesCount: 6150,
    likedByMe: false,
    sharesCount: 540,
    soundName: 'Milo Live Podcast Mic',
    createdAt: '9h ago',
    comments: [],
  },
  {
    id: 'vid-5',
    creatorId: 'creator-amina',
    title: '5-Minute Glass Skin Ring Light Prep',
    caption: 'Soft lavender shimmer & camera-ready finish for shoots. Ask availability directly in chat.',
    hashtags: ['#BridalGlam', '#KampalaCreators', '#SparkLive'],
    category: 'Beauty',
    mediaUrl: '/src/assets/images/creator_beauty_glam_1796742346912.jpg',
    likesCount: 5410,
    likedByMe: false,
    sharesCount: 410,
    soundName: 'Velvet Morning Lo-Fi · Studio Keys',
    soundId: 'snd-velvet-keys',
    createdAt: '12h ago',
    comments: [],
  },
];

const SEED_LIVES: LiveStream[] = [
  {
    id: 'live-kato',
    creatorId: 'creator-kato',
    title: 'Making Beats Live · Song Requests',
    category: 'Music',
    coverImage: '/src/assets/images/creator_music_studio_1796742346053.jpg',
    isLive: true,
    viewersCount: 342,
    peakViewers: 410,
    heartsCount: 1840,
    diamondsEarned: 1250,
    sparkEarned: 1250,
    giftsCount: 14,
    startedAt: Date.now() - 1000 * 60 * 18,
    comments: [
      { id: 'lc-1', userName: 'Zara K.', text: 'Drop the bassline!' },
      { id: 'lc-2', userName: 'Milo Laughs', text: 'This hook is fire 🔥' },
      { id: 'lc-3', userName: 'Sarah N.', text: 'Sent a Car! 🚗', isGift: true },
    ],
  },
  {
    id: 'live-zara',
    creatorId: 'creator-zara',
    title: 'Afrobeats Dance Rehearsal Q&A',
    category: 'Chat',
    coverImage: '/src/assets/images/creator_dance_stage_1796742345627.jpg',
    isLive: true,
    viewersCount: 218,
    peakViewers: 265,
    heartsCount: 980,
    diamondsEarned: 800,
    sparkEarned: 800,
    giftsCount: 9,
    startedAt: Date.now() - 1000 * 60 * 9,
    comments: [
      { id: 'lc-4', userName: 'Amina Glam', text: 'Teach the chorus step next!' },
      { id: 'lc-5', userName: 'David O.', text: 'Kampala energy! 💜' },
    ],
  },
];

const SEED_CHATS: ChatThread[] = [];

const SEED_GIFT_TRANSACTIONS: GiftTransaction[] = [
  {
    id: 'gt-2',
    liveId: 'live-zara',
    liveTitle: 'Afrobeats Dance Rehearsal Q&A',
    senderId: 'creator-milo',
    senderName: 'Milo Laughs',
    creatorId: 'creator-zara',
    creatorName: 'Zara K.',
    giftId: 'car',
    giftName: 'Car',
    giftEmoji: '🚗',
    totalCoins: 500,
    creatorDiamonds: 250,
    sparkCoins: 250,
    ugxTotal: 5000,
    ugxCreator: 2500,
    ugxSpark: 2500,
    createdAt: '9m ago',
  },
];

const SEED_NOTIFICATIONS: NotificationItem[] = [];

const SEED_REVIEWS: CreatorReview[] = [
  {
    id: 'rev-2',
    creatorId: 'creator-kato',
    reviewerId: 'creator-nadia',
    reviewerName: 'Nadia Couture',
    reviewerAvatar: '/src/assets/images/creator_fashion_kampala_1796742346048.jpg',
    rating: 5,
    comment: 'Delivered a crisp 30-second commercial jingle ahead of schedule.',
    createdAt: '4d ago',
  },
];

const SEED_CASHOUTS: CashOutRecord[] = [
  {
    id: 'co-seed-1',
    userId: 'creator-zara',
    ugx: 15000,
    amountLocal: 15000,
    currency: 'UGX',
    method: 'MTN MoMo',
    accountNumber: '+256771234567',
    status: 'Pending',
    date: 'Today · 10:25',
  },
  {
    id: 'co-seed-2',
    userId: 'creator-kato',
    ugx: 10000,
    amountLocal: 10000,
    currency: 'UGX',
    method: 'Airtel Money',
    accountNumber: '+256702345678',
    status: 'Pending',
    date: 'Today · 09:40',
  },
];

const SEED_REPORTS: ReportItem[] = [
  {
    id: 'rep-seed-1',
    targetType: 'video',
    targetId: 'vid-4',
    targetTitle: 'When the Client Says "Make It Viral"',
    targetUserId: 'creator-milo',
    targetUserName: 'Milo Laughs',
    reporterId: 'creator-nadia',
    reporterName: 'Nadia Couture',
    reason: 'Reposted clip needs copyright review',
    createdAt: '25m ago',
  },
  {
    id: 'rep-seed-2',
    targetType: 'user',
    targetId: 'creator-amina',
    targetTitle: 'Amina Glam (@aminaglam)',
    targetUserId: 'creator-amina',
    targetUserName: 'Amina Glam',
    reporterId: 'creator-kato',
    reporterName: 'Kato Beats',
    reason: 'Suspected duplicate promotional booking message',
    createdAt: '1h ago',
  },
];

export const INITIAL_APP_STATE: AppState = {
  currentUserId: null, // Requires real Supabase Auth login
  adminEmail: null,
  dataSaver: false,
  tapToPlayVideos: false,
  users: SEED_USERS,
  videos: SEED_VIDEOS,
  stories: [],
  chats: SEED_CHATS,
  liveStreams: SEED_LIVES,
  giftTransactions: SEED_GIFT_TRANSACTIONS,
  coinPurchases: [
    {
      id: 'cp-2',
      userId: 'creator-milo',
      coins: 1000,
      ugx: 10000,
      method: 'M-Pesa',
      accountRef: '+254712345678',
      createdAt: '45m ago',
    },
  ],
  cashOuts: SEED_CASHOUTS,
  notifications: SEED_NOTIFICATIONS,
  reviews: SEED_REVIEWS,
  reports: SEED_REPORTS,
  enquiries: [],
  paymentReceipts: [],
  analyticsEvents: [],
};
