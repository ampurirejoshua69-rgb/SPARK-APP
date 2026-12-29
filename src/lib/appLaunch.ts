import type { User } from '../types';
import { getInstalledAppVersion, getWebAppVersion } from './nativePlatform';

const INSTALLED_VERSION_KEY = 'spark_installed_version_v1';
const HAS_COMPLETED_AUTH_KEY = 'spark_has_completed_auth_v1';
const PENDING_UPDATE_LOGIN_KEY = 'spark_pending_update_login_v1';
const CACHED_USER_KEY = 'spark_cached_user_session_v1';

export type LaunchAuthDecision = {
  /** Version string from native App.getInfo() or bundled web version */
  currentVersion: string;
  /** True when the app was updated from a previously recorded version and user must log in once */
  requiresLoginAfterUpdate: boolean;
  /** Which tab AuthScreen should default to if auth UI is shown */
  defaultAuthMode: 'signup' | 'login';
};

export function readCachedSessionUser(): User | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CACHED_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as User;
    if (!parsed || typeof parsed.id !== 'string' || !parsed.id || parsed.id === 'user-demo') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeCachedSessionUser(user: User | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!user || !user.id || user.id === 'user-demo') {
      window.localStorage.removeItem(CACHED_USER_KEY);
      return;
    }
    const safeUser: User = {
      ...user,
      coins: 0,
      earnedCoins: 0,
      totalCoinsGifted: 0,
    };
    window.localStorage.setItem(CACHED_USER_KEY, JSON.stringify(safeUser));
  } catch {
    // Ignore storage errors
  }
}

export function clearCachedSessionUser(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CACHED_USER_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function hasCompletedAuthBefore(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(HAS_COMPLETED_AUTH_KEY) === '1';
  } catch {
    return false;
  }
}

export function isPendingUpdateLogin(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.localStorage.getItem(PENDING_UPDATE_LOGIN_KEY));
  } catch {
    return false;
  }
}

/**
 * Synchronously checks whether there is a pending update login flag or prior auth history,
 * useful for choosing the initial AuthScreen mode without flashing.
 */
export function getInitialAuthModeSync(): 'signup' | 'login' {
  if (isPendingUpdateLogin() || hasCompletedAuthBefore()) {
    return 'login';
  }
  return 'signup';
}

/**
 * Evaluates launch auth policy:
 * - First install (never signed up before): default AuthScreen to Sign Up.
 * - Normal reopen (same installed version): keep session and open straight into the app.
 * - App updated (stored version exists and differs from current version, or pending update login):
 *   require Log In once for the new version.
 */
export async function evaluateLaunchAuthState(): Promise<LaunchAuthDecision> {
  const currentVersion = await getInstalledAppVersion().catch(() => getWebAppVersion());
  if (typeof window === 'undefined') {
    return {
      currentVersion,
      requiresLoginAfterUpdate: false,
      defaultAuthMode: 'signup',
    };
  }

  let storedVersion: string | null = null;
  let hasAuthed = false;
  let pendingUpdate = false;
  try {
    storedVersion = window.localStorage.getItem(INSTALLED_VERSION_KEY);
    hasAuthed = window.localStorage.getItem(HAS_COMPLETED_AUTH_KEY) === '1';
    pendingUpdate = Boolean(window.localStorage.getItem(PENDING_UPDATE_LOGIN_KEY));
  } catch {
    // Ignore storage errors
  }

  // If the user previously opened an older version and has already completed auth,
  // an app version change (e.g. Play Store update) triggers one-time Log In.
  const versionChanged = Boolean(storedVersion && storedVersion !== currentVersion && hasAuthed);
  if (pendingUpdate || versionChanged) {
    try {
      window.localStorage.setItem(PENDING_UPDATE_LOGIN_KEY, currentVersion);
    } catch {
      // Ignore storage errors
    }
    return {
      currentVersion,
      requiresLoginAfterUpdate: true,
      defaultAuthMode: 'login',
    };
  }

  return {
    currentVersion,
    requiresLoginAfterUpdate: false,
    defaultAuthMode: hasAuthed ? 'login' : 'signup',
  };
}

/**
 * Call whenever a user has a verified session on the current installed version.
 * Clears any pending post-update login prompt and records the version so subsequent
 * reopens jump straight into the app.
 */
export function markAppAuthCompleted(version: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HAS_COMPLETED_AUTH_KEY, '1');
    if (version) {
      window.localStorage.setItem(INSTALLED_VERSION_KEY, version);
    }
    window.localStorage.removeItem(PENDING_UPDATE_LOGIN_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Records the current version on a fresh app install without marking auth as completed,
 * so first-time users see Sign Up and future updates can still be detected accurately.
 */
export function recordInstalledVersionIfUnset(version: string): void {
  if (typeof window === 'undefined' || !version) return;
  try {
    if (!window.localStorage.getItem(INSTALLED_VERSION_KEY)) {
      window.localStorage.setItem(INSTALLED_VERSION_KEY, version);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Checks whether a persisted Supabase Auth session exists in localStorage without
 * waiting for a network request (handles offline / instant cold reopen).
 */
export function hasStoredSupabaseSessionToken(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && /^sb-.+-auth-token$/i.test(key)) {
        const val = window.localStorage.getItem(key);
        if (val && val.includes('refresh_token')) {
          return true;
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
  return false;
}
