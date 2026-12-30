import type { User } from '../types';
import { getInstalledAppVersion, getWebAppVersion } from './nativePlatform';
import {
  clearPermanentSessionExplicitly,
  isHasSignedUpSync,
  persistPermanentSession,
  readPersistentAuthSnapshotAsync,
  readPersistentAuthSnapshotSync,
} from './persistentAuth';

const INSTALLED_VERSION_KEY = 'spark_installed_version_v1';

export type LaunchAuthDecision = {
  /** Version string from native App.getInfo() or bundled web version */
  currentVersion: string;
  /** Persistent flag surviving app close, phone restart, and updates */
  hasSignedUp: boolean;
  /** Restored permanent user ID if signed up on this device */
  userId: string | null;
  /** Stored refresh token for background silent token renewal */
  refreshToken: string | null;
  /** Cached user profile for instant feed launch */
  cachedUser: User | null;
  /** Kept for compatibility; TikTok-style auth never logs out on update */
  requiresLoginAfterUpdate: false;
  /** First install & reinstalled/cleared-data launches always start on Sign Up */
  defaultAuthMode: 'signup';
};

export function readCachedSessionUser(): User | null {
  return readPersistentAuthSnapshotSync().cachedUser;
}

export function writeCachedSessionUser(user: User | null): void {
  if (!user || !user.id || user.id === 'user-demo') return;
  void persistPermanentSession({
    hasSignedUp: true,
    userId: user.id,
    user,
  });
}

export function clearCachedSessionUser(): void {
  // Never wipe permanent device session on transient refresh/network issues.
  // Only explicit reset/account-deletion clears Capacitor Preferences.
  void clearPermanentSessionExplicitly();
}

export function hasCompletedAuthBefore(): boolean {
  return isHasSignedUpSync();
}

export function isPendingUpdateLogin(): boolean {
  return false;
}

/**
 * First install always displays Sign Up only.
 */
export function getInitialAuthModeSync(): 'signup' {
  return 'signup';
}

/**
 * Evaluates TikTok-style launch auth policy:
 * - Reads persistent storage from Capacitor Preferences (Android SharedPreferences) + localStorage.
 * - Existing signed-in users & updated app versions NEVER get logged out.
 * - Only fresh install, uninstall+reinstall, or Android Settings "Clear Data" shows Sign Up.
 */
export async function evaluateLaunchAuthState(): Promise<LaunchAuthDecision> {
  const [currentVersion, snapshot] = await Promise.all([
    getInstalledAppVersion().catch(() => getWebAppVersion()),
    readPersistentAuthSnapshotAsync(),
  ]);

  if (typeof window !== 'undefined' && currentVersion) {
    try {
      window.localStorage.setItem(INSTALLED_VERSION_KEY, currentVersion);
    } catch {
      // Ignore storage errors
    }
  }

  return {
    currentVersion,
    hasSignedUp: snapshot.hasSignedUp,
    userId: snapshot.userId,
    refreshToken: snapshot.refreshToken,
    cachedUser: snapshot.cachedUser,
    requiresLoginAfterUpdate: false,
    defaultAuthMode: 'signup',
  };
}

export function markAppAuthCompleted(version: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem('hasSignedUp', 'true');
    window.localStorage.setItem('spark_has_completed_auth_v1', '1');
    if (version) {
      window.localStorage.setItem(INSTALLED_VERSION_KEY, version);
    }
  } catch {
    // Ignore storage errors
  }
}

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

export function hasStoredSupabaseSessionToken(): boolean {
  const snap = readPersistentAuthSnapshotSync();
  return Boolean(snap.refreshToken || snap.supabaseSessionJson);
}
