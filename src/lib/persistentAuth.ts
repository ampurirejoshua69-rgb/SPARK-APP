import { Preferences } from '@capacitor/preferences';
import type { Session, SupportedStorage } from '@supabase/supabase-js';
import type { User } from '../types';

export const HAS_SIGNED_UP_KEY = 'hasSignedUp';
export const PERSISTENT_USER_ID_KEY = 'spark_persistent_user_id';
export const PERSISTENT_REFRESH_TOKEN_KEY = 'spark_persistent_refresh_token';
export const PERSISTENT_ACCESS_TOKEN_KEY = 'spark_persistent_access_token';
export const PERSISTENT_SESSION_JSON_KEY = 'spark_persistent_supabase_session_v1';
export const PERSISTENT_CACHED_USER_KEY = 'spark_cached_user_session_v1';
const LEGACY_HAS_COMPLETED_AUTH_KEY = 'spark_has_completed_auth_v1';
const LEGACY_AUTH_TOKEN_KEY = 'spark_auth_token';

export interface PersistentAuthSnapshot {
  hasSignedUp: boolean;
  userId: string | null;
  refreshToken: string | null;
  accessToken: string | null;
  cachedUser: User | null;
  supabaseSessionJson: string | null;
  supabaseStorageKey: string | null;
}

function readLocal(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore WebView storage quota errors
  }
}

function removeLocal(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage removal errors
  }
}

async function readPref(key: string): Promise<string | null> {
  try {
    const { value } = await Preferences.get({ key });
    return value ?? null;
  } catch {
    return readLocal(key);
  }
}

async function writePref(key: string, value: string): Promise<void> {
  writeLocal(key, value);
  try {
    await Preferences.set({ key, value });
  } catch {
    // Ignore native storage errors cleanly (localStorage already written)
  }
}

async function removePref(key: string): Promise<void> {
  removeLocal(key);
  try {
    await Preferences.remove({ key });
  } catch {
    // Ignore native storage removal errors
  }
}

function findLegacySupabaseAuthEntry(): { key: string; value: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && /^sb-.+-auth-token$/i.test(k)) {
        const val = window.localStorage.getItem(k);
        if (val && (val.includes('refresh_token') || val.includes('access_token'))) {
          return { key: k, value: val };
        }
      }
    }
  } catch {
    // Ignore localStorage scan issues
  }
  return null;
}

function parseSupabaseSessionTokens(rawJson: string | null): {
  userId: string | null;
  refreshToken: string | null;
  accessToken: string | null;
} {
  if (!rawJson) {
    return { userId: null, refreshToken: null, accessToken: null };
  }
  try {
    const parsed = JSON.parse(rawJson) as {
      access_token?: string;
      refresh_token?: string;
      user?: { id?: string };
      currentSession?: {
        access_token?: string;
        refresh_token?: string;
        user?: { id?: string };
      };
    };
    const sess = parsed?.currentSession || parsed;
    const uid =
      typeof sess?.user?.id === 'string' && sess.user.id.trim() ? sess.user.id.trim() : null;
    const rt =
      typeof sess?.refresh_token === 'string' && sess.refresh_token.trim()
        ? sess.refresh_token.trim()
        : null;
    const at =
      typeof sess?.access_token === 'string' && sess.access_token.trim()
        ? sess.access_token.trim()
        : null;
    return { userId: uid, refreshToken: rt, accessToken: at };
  } catch {
    return { userId: null, refreshToken: null, accessToken: null };
  }
}

function normalizeCachedUser(raw: Partial<User> & { id: string }): User {
  const cleanName = (typeof raw.name === 'string' && raw.name.trim() ? raw.name : 'SPARK User').trim();
  const handleBase =
    cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 14) || 'sparkuser';
  const cleanHandle =
    typeof raw.handle === 'string' && raw.handle.trim() ? raw.handle.trim() : `@${handleBase}`;
  return {
    ...raw,
    id: raw.id,
    name: cleanName,
    handle: cleanHandle,
    phone: typeof raw.phone === 'string' ? raw.phone : '',
    role: raw.role === 'hirer' ? 'hirer' : 'creator',
    country: typeof raw.country === 'string' && raw.country ? raw.country : 'Uganda',
    avatar: typeof raw.avatar === 'string' ? raw.avatar : '',
    bio: typeof raw.bio === 'string' ? raw.bio : '',
    skills: Array.isArray(raw.skills) ? raw.skills.filter((s): s is string => typeof s === 'string') : [],
    rating: typeof raw.rating === 'number' && Number.isFinite(raw.rating) ? raw.rating : 0,
    reviewsCount:
      typeof raw.reviewsCount === 'number' && Number.isFinite(raw.reviewsCount) ? raw.reviewsCount : 0,
    followersCount:
      typeof raw.followersCount === 'number' && Number.isFinite(raw.followersCount)
        ? raw.followersCount
        : 0,
    followingIds: Array.isArray(raw.followingIds)
      ? raw.followingIds.filter((id): id is string => typeof id === 'string')
      : [],
    savedVideoIds: Array.isArray(raw.savedVideoIds)
      ? raw.savedVideoIds.filter((id): id is string => typeof id === 'string')
      : [],
    blockedUserIds: Array.isArray(raw.blockedUserIds)
      ? raw.blockedUserIds.filter((id): id is string => typeof id === 'string')
      : [],
    coins: typeof raw.coins === 'number' && Number.isFinite(raw.coins) ? raw.coins : 0,
    earnedCoins:
      typeof raw.earnedCoins === 'number' && Number.isFinite(raw.earnedCoins) ? raw.earnedCoins : 0,
    totalCoinsGifted:
      typeof raw.totalCoinsGifted === 'number' && Number.isFinite(raw.totalCoinsGifted)
        ? raw.totalCoinsGifted
        : 0,
    diamonds: typeof raw.diamonds === 'number' && Number.isFinite(raw.diamonds) ? raw.diamonds : 0,
    totalGiftsReceived:
      typeof raw.totalGiftsReceived === 'number' && Number.isFinite(raw.totalGiftsReceived)
        ? raw.totalGiftsReceived
        : 0,
    online: Boolean(raw.online ?? true),
    lastSeen: typeof raw.lastSeen === 'string' && raw.lastSeen ? raw.lastSeen : 'Online',
    isVerified: Boolean(raw.isVerified),
    isBanned: Boolean(raw.isBanned),
  };
}

export function parseCachedUserJson(raw: string | null): User | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<User> | null;
    if (!parsed || typeof parsed.id !== 'string' || !parsed.id || parsed.id === 'user-demo') {
      return null;
    }
    return normalizeCachedUser({ ...parsed, id: parsed.id });
  } catch {
    return null;
  }
}

export function buildFallbackPersistentUser(userId: string, nameHint?: string, phoneHint?: string): User {
  const cleanName = (nameHint || 'SPARK User').trim() || 'SPARK User';
  const handleBase =
    cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 14) || 'sparkuser';
  return {
    id: userId,
    name: cleanName,
    handle: `@${handleBase}`,
    phone: phoneHint || '',
    role: 'creator',
    country: 'Uganda',
    avatar: '',
    bio: '',
    skills: [],
    rating: 0,
    reviewsCount: 0,
    isVerified: false,
    online: true,
    lastSeen: 'Online',
    coins: 0,
    earnedCoins: 0,
    totalCoinsGifted: 0,
    diamonds: 0,
    totalGiftsReceived: 0,
    followersCount: 0,
    followingIds: [],
    savedVideoIds: [],
    blockedUserIds: [],
  };
}

/**
 * Synchronous read from localStorage L1 cache so first frame launches straight into
 * the feed (or splash/feed skeleton) when hasSignedUp === true, without flashing AuthScreen.
 */
export function readPersistentAuthSnapshotSync(): PersistentAuthSnapshot {
  const cachedUser = parseCachedUserJson(readLocal(PERSISTENT_CACHED_USER_KEY));
  const legacySb = findLegacySupabaseAuthEntry();
  const rawSession = readLocal(PERSISTENT_SESSION_JSON_KEY) || legacySb?.value || null;
  const parsedTokens = parseSupabaseSessionTokens(rawSession);
  const storedUserId = readLocal(PERSISTENT_USER_ID_KEY);
  const userId = storedUserId || parsedTokens.userId || cachedUser?.id || null;
  const refreshToken = readLocal(PERSISTENT_REFRESH_TOKEN_KEY) || parsedTokens.refreshToken || null;
  const accessToken = readLocal(PERSISTENT_ACCESS_TOKEN_KEY) || parsedTokens.accessToken || null;
  const hasSignedUp =
    readLocal(HAS_SIGNED_UP_KEY) === 'true' ||
    readLocal(LEGACY_HAS_COMPLETED_AUTH_KEY) === '1' ||
    Boolean(userId && (refreshToken || cachedUser || readLocal(LEGACY_AUTH_TOKEN_KEY)));

  return {
    hasSignedUp,
    userId,
    refreshToken,
    accessToken,
    cachedUser,
    supabaseSessionJson: rawSession,
    supabaseStorageKey: legacySb?.key || null,
  };
}

export function isHasSignedUpSync(): boolean {
  return readPersistentAuthSnapshotSync().hasSignedUp;
}

/**
 * Asynchronous read from native Capacitor Preferences (Android SharedPreferences)
 * merged with localStorage. Also automatically promotes any existing signed-in user's
 * legacy localStorage session into Capacitor Preferences so APK updates never log them out.
 */
export async function readPersistentAuthSnapshotAsync(): Promise<PersistentAuthSnapshot> {
  const sync = readPersistentAuthSnapshotSync();

  const [
    prefHasSignedUp,
    prefLegacyDone,
    prefUserId,
    prefRefreshToken,
    prefAccessToken,
    prefCachedUserJson,
    prefSessionJson,
    prefSbKey,
  ] = await Promise.all([
    readPref(HAS_SIGNED_UP_KEY),
    readPref(LEGACY_HAS_COMPLETED_AUTH_KEY),
    readPref(PERSISTENT_USER_ID_KEY),
    readPref(PERSISTENT_REFRESH_TOKEN_KEY),
    readPref(PERSISTENT_ACCESS_TOKEN_KEY),
    readPref(PERSISTENT_CACHED_USER_KEY),
    readPref(PERSISTENT_SESSION_JSON_KEY),
    readPref('spark_persistent_supabase_storage_key'),
  ]);

  const cachedUser = parseCachedUserJson(prefCachedUserJson) || sync.cachedUser;
  const supabaseSessionJson = prefSessionJson || sync.supabaseSessionJson;
  const parsedTokens = parseSupabaseSessionTokens(supabaseSessionJson);
  const supabaseStorageKey = prefSbKey || sync.supabaseStorageKey;
  const userId = prefUserId || sync.userId || parsedTokens.userId || cachedUser?.id || null;
  const refreshToken = prefRefreshToken || sync.refreshToken || parsedTokens.refreshToken || null;
  const accessToken = prefAccessToken || sync.accessToken || parsedTokens.accessToken || null;

  const hasSignedUp =
    prefHasSignedUp === 'true' ||
    prefLegacyDone === '1' ||
    sync.hasSignedUp ||
    Boolean(userId && (refreshToken || cachedUser));

  // Hydrate localStorage if Capacitor Preferences had values missing from WebView storage
  if (hasSignedUp) {
    await writePref(HAS_SIGNED_UP_KEY, 'true');
    await writePref(LEGACY_HAS_COMPLETED_AUTH_KEY, '1');
    if (userId) await writePref(PERSISTENT_USER_ID_KEY, userId);
    if (refreshToken) await writePref(PERSISTENT_REFRESH_TOKEN_KEY, refreshToken);
    if (accessToken) await writePref(PERSISTENT_ACCESS_TOKEN_KEY, accessToken);
    if (cachedUser) {
      await writePref(
        PERSISTENT_CACHED_USER_KEY,
        JSON.stringify({
          ...cachedUser,
          coins: 0,
          earnedCoins: 0,
          totalCoinsGifted: 0,
        })
      );
    }
    if (supabaseSessionJson) {
      await writePref(PERSISTENT_SESSION_JSON_KEY, supabaseSessionJson);
      if (supabaseStorageKey) {
        await writePref(supabaseStorageKey, supabaseSessionJson);
        await writePref('spark_persistent_supabase_storage_key', supabaseStorageKey);
      }
    }
  }

  return {
    hasSignedUp,
    userId,
    refreshToken,
    accessToken,
    cachedUser,
    supabaseSessionJson,
    supabaseStorageKey,
  };
}

export async function persistPermanentSession(params: {
  hasSignedUp?: boolean;
  userId?: string | null;
  refreshToken?: string | null;
  accessToken?: string | null;
  user?: User | null;
  session?: Session | null;
}): Promise<void> {
  const uid =
    (params.userId || params.session?.user?.id || params.user?.id || '').trim() || null;
  const rt = (params.refreshToken || params.session?.refresh_token || '').trim() || null;
  const at = (params.accessToken || params.session?.access_token || '').trim() || null;
  const shouldMarkSignedUp = params.hasSignedUp !== false && Boolean(uid || rt || params.user);

  const tasks: Promise<void>[] = [];
  if (shouldMarkSignedUp) {
    tasks.push(writePref(HAS_SIGNED_UP_KEY, 'true'));
    tasks.push(writePref(LEGACY_HAS_COMPLETED_AUTH_KEY, '1'));
  }
  if (uid) {
    tasks.push(writePref(PERSISTENT_USER_ID_KEY, uid));
  }
  if (rt) {
    tasks.push(writePref(PERSISTENT_REFRESH_TOKEN_KEY, rt));
  }
  if (at) {
    tasks.push(writePref(PERSISTENT_ACCESS_TOKEN_KEY, at));
  }
  if (params.user && params.user.id && params.user.id !== 'user-demo') {
    const safeUser: User = {
      ...params.user,
      coins: 0,
      earnedCoins: 0,
      totalCoinsGifted: 0,
    };
    tasks.push(writePref(PERSISTENT_CACHED_USER_KEY, JSON.stringify(safeUser)));
  }
  if (params.session) {
    const serialized = JSON.stringify(params.session);
    tasks.push(writePref(PERSISTENT_SESSION_JSON_KEY, serialized));
    const legacy = findLegacySupabaseAuthEntry();
    if (legacy?.key) {
      tasks.push(writePref(legacy.key, serialized));
      tasks.push(writePref('spark_persistent_supabase_storage_key', legacy.key));
    }
  }
  await Promise.all(tasks);
}

/**
 * Clears permanent session ONLY when the user explicitly requests resetting/deleting their account.
 * Never called on weak network, expired tokens, app restarts, or app updates.
 */
export async function clearPermanentSessionExplicitly(): Promise<void> {
  const legacy = findLegacySupabaseAuthEntry();
  await Promise.all([
    removePref(HAS_SIGNED_UP_KEY),
    removePref(LEGACY_HAS_COMPLETED_AUTH_KEY),
    removePref(PERSISTENT_USER_ID_KEY),
    removePref(PERSISTENT_REFRESH_TOKEN_KEY),
    removePref(PERSISTENT_ACCESS_TOKEN_KEY),
    removePref(PERSISTENT_SESSION_JSON_KEY),
    removePref(PERSISTENT_CACHED_USER_KEY),
    removePref('spark_persistent_supabase_storage_key'),
    ...(legacy?.key ? [removePref(legacy.key)] : []),
  ]);
}

/**
 * Dual-layer Supabase Auth storage adapter:
 * - Reads synchronously/quickly from localStorage, falling back to Capacitor Preferences
 *   (Android SharedPreferences) if WebView storage was evicted across restarts/updates.
 * - Mirrors every Supabase auth token write into Capacitor Preferences + extracts
 *   hasSignedUp, userId, and refreshToken automatically.
 */
export const supabasePersistentStorage: SupportedStorage = {
  getItem: async (key: string): Promise<string | null> => {
    const localVal = readLocal(key);
    if (localVal) {
      const parsed = parseSupabaseSessionTokens(localVal);
      if (parsed.userId || parsed.refreshToken) {
        void writePref(key, localVal);
        void writePref('spark_persistent_supabase_storage_key', key);
        void writePref(PERSISTENT_SESSION_JSON_KEY, localVal);
        void writePref(HAS_SIGNED_UP_KEY, 'true');
        void writePref(LEGACY_HAS_COMPLETED_AUTH_KEY, '1');
        if (parsed.userId) void writePref(PERSISTENT_USER_ID_KEY, parsed.userId);
        if (parsed.refreshToken) void writePref(PERSISTENT_REFRESH_TOKEN_KEY, parsed.refreshToken);
        if (parsed.accessToken) void writePref(PERSISTENT_ACCESS_TOKEN_KEY, parsed.accessToken);
      }
      return localVal;
    }

    const prefVal = (await readPref(key)) || (await readPref(PERSISTENT_SESSION_JSON_KEY));
    if (prefVal) {
      writeLocal(key, prefVal);
      return prefVal;
    }
    return null;
  },

  setItem: async (key: string, value: string): Promise<void> => {
    writeLocal(key, value);
    const parsed = parseSupabaseSessionTokens(value);
    const tasks: Promise<void>[] = [writePref(key, value)];
    if (parsed.userId || parsed.refreshToken) {
      tasks.push(writePref('spark_persistent_supabase_storage_key', key));
      tasks.push(writePref(PERSISTENT_SESSION_JSON_KEY, value));
      tasks.push(writePref(HAS_SIGNED_UP_KEY, 'true'));
      tasks.push(writePref(LEGACY_HAS_COMPLETED_AUTH_KEY, '1'));
      if (parsed.userId) tasks.push(writePref(PERSISTENT_USER_ID_KEY, parsed.userId));
      if (parsed.refreshToken) tasks.push(writePref(PERSISTENT_REFRESH_TOKEN_KEY, parsed.refreshToken));
      if (parsed.accessToken) tasks.push(writePref(PERSISTENT_ACCESS_TOKEN_KEY, parsed.accessToken));
    }
    await Promise.all(tasks);
  },

  removeItem: async (key: string): Promise<void> => {
    // Only remove ephemeral PKCE / lock keys immediately; keep permanent user snapshot unless explicitly deleted.
    removeLocal(key);
    if (!/^sb-.+-auth-token$/i.test(key)) {
      await removePref(key);
    }
  },
};
