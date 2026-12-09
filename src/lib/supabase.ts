import { AppState, CountryCode, User, UserRole } from '../types';
import { DEMO_STARTER_VIDEO, INITIAL_APP_STATE } from '../data/seedData';

const STORAGE_KEY = 'spark_app_state_v1';

// Connect real Supabase here later:
// import { createClient } from '@supabase/supabase-js';
// export const supabase = createClient(
//   import.meta.env.VITE_SUPABASE_URL,
//   import.meta.env.VITE_SUPABASE_ANON_KEY
// );

export function loadAppState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_APP_STATE;
    const parsed = JSON.parse(raw) as AppState;
    if (!parsed || !Array.isArray(parsed.users) || !Array.isArray(parsed.videos)) {
      return INITIAL_APP_STATE;
    }
    const normalizedUsers = parsed.users.map((u) => {
      const seedMatch = INITIAL_APP_STATE.users.find((su) => su.id === u.id);
      return {
        ...u,
        country: u.country || 'Uganda',
        savedVideoIds: Array.isArray(u.savedVideoIds) ? u.savedVideoIds : [],
        businessDescription:
          u.businessDescription ?? seedMatch?.businessDescription ?? '',
        businessLocation:
          u.businessLocation ?? seedMatch?.businessLocation ?? '',
        businessPhotos: Array.isArray(u.businessPhotos)
          ? u.businessPhotos.slice(0, 10)
          : seedMatch?.businessPhotos ?? [],
      };
    });
    const hasDemoVideo = parsed.videos.some((v) => v.creatorId === 'user-demo');
    const normalizedVideos = hasDemoVideo
      ? parsed.videos
      : [...parsed.videos, DEMO_STARTER_VIDEO];

    const now = Date.now();
    const activeStories = Array.isArray(parsed.stories)
      ? parsed.stories.filter((s) => s.expiresAt > now)
      : [];

    return {
      ...parsed,
      users: normalizedUsers,
      videos: normalizedVideos,
      stories: activeStories,
      cashOuts: Array.isArray(parsed.cashOuts) ? parsed.cashOuts : [],
      reviews: Array.isArray(parsed.reviews) ? parsed.reviews : INITIAL_APP_STATE.reviews,
    };
  } catch {
    return INITIAL_APP_STATE;
  }
}

export function saveAppState(state: AppState): void {
  try {
    // Note: Filter out temporary blob: URLs on reload or persist safely
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearAppState(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

// Connect real Supabase Auth & 'users' table insert here later:
// await supabase.from('users').insert({ name, phone, role, country })
export function registerUserInDb(
  state: AppState,
  payload: {
    name: string;
    phone: string;
    password: string;
    role: UserRole;
    country: CountryCode;
  }
): { nextState: AppState; user: User; error?: string } {
  const normalizedPhone = payload.phone.trim();
  const existing = state.users.find((u) => u.phone === normalizedPhone);
  if (existing) {
    return { nextState: state, user: existing, error: 'Phone number is already registered. Please log in.' };
  }

  const slug = payload.name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 14) || 'sparkuser';

  const newUser: User = {
    id: `user-${Date.now()}`,
    name: payload.name.trim(),
    handle: `@${slug}`,
    phone: normalizedPhone,
    password: payload.password,
    role: payload.role,
    country: payload.country,
    avatar:
      payload.role === 'creator'
        ? '/src/assets/images/creator_dance_stage_1796742345627.jpg'
        : '/src/assets/images/creator_fashion_kampala_1796742346048.jpg',
    bio:
      payload.role === 'creator'
        ? 'New creator on SPARK. Available for bookings and collaborations!'
        : 'Looking to discover and do BUSINESS with talented creators on SPARK.',
    skills: payload.role === 'creator' ? ['Video Content', 'Collaborations'] : ['Talent Scouting'],
    rating: 5.0,
    reviewsCount: 0,
    followersCount: 1,
    followingIds: ['creator-zara'],
    savedVideoIds: [],
    coins: 100, // Starter welcome coins for live gifting
    diamonds: 0,
    totalGiftsReceived: 0,
    online: true,
    lastSeen: 'Online',
    isVerified: false,
    businessDescription: '',
    businessLocation: payload.country,
    businessPhotos: [],
  };

  const nextState: AppState = {
    ...state,
    currentUserId: newUser.id,
    users: [newUser, ...state.users],
  };
  saveAppState(nextState);
  return { nextState, user: newUser };
}

// Connect real Supabase Auth login query here later:
// await supabase.from('users').select('*').eq('phone', phone).single()
export function loginUserInDb(
  state: AppState,
  phone: string,
  password: string
): { nextState: AppState; user?: User; error?: string } {
  const normalizedPhone = phone.trim();
  const found = state.users.find((u) => u.phone === normalizedPhone);
  if (!found) {
    return { nextState: state, error: 'Account not found for that phone number. Try Demo Login or Sign Up.' };
  }
  if (found.password && found.password !== password) {
    return { nextState: state, error: 'Incorrect password. Please try again.' };
  }
  const nextState: AppState = {
    ...state,
    currentUserId: found.id,
  };
  saveAppState(nextState);
  return { nextState, user: found };
}
