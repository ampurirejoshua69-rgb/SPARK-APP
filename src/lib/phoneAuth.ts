export const SYNTHETIC_PHONE_EMAIL_DOMAIN = 'phone.spark.app';

export const UGANDA_PHONE_ERROR =
  'Enter a valid Ugandan phone number (07XXXXXXXX, 2567XXXXXXXX, or +2567XXXXXXXX).';

export const PASSWORD_MIN_LENGTH = 6;
export const FORGOT_PASSWORD_SMS_NOTICE =
  'Password reset by SMS coming soon. Contact SPARK support.';

export function isSyntheticPhoneEmail(email?: string | null): boolean {
  if (!email || typeof email !== 'string') return false;
  return /^\d+@phone\.spark\.app$/i.test(email.trim());
}

export function stripSyntheticPhoneEmail(email?: string | null): string | undefined {
  if (!email || typeof email !== 'string') return undefined;
  const trimmed = email.trim();
  if (!trimmed || isSyntheticPhoneEmail(trimmed)) return undefined;
  return trimmed;
}

export function syntheticEmailToPhone(email?: string | null): string | null {
  if (!isSyntheticPhoneEmail(email)) return null;
  const digits = String(email).trim().split('@')[0].replace(/\D/g, '');
  return digits ? `+${digits}` : null;
}

export function phoneToSyntheticEmail(normalizedPhone: string): string {
  const digits = normalizedPhone.replace(/\D/g, '');
  return `${digits}@${SYNTHETIC_PHONE_EMAIL_DOMAIN}`;
}

export function normalizeUgandaPhone(
  rawInput: string
): { ok: true; phone: string; syntheticEmail: string } | { ok: false; error: string } {
  const compact = String(rawInput || '')
    .trim()
    .replace(/[\s\-().]+/g, '');

  if (!compact) {
    return { ok: false, error: 'Enter your phone number.' };
  }

  let normalized = '';
  if (/^07\d{8}$/.test(compact)) {
    normalized = `+256${compact.slice(1)}`;
  } else if (/^2567\d{8}$/.test(compact)) {
    normalized = `+${compact}`;
  } else if (/^\+2567\d{8}$/.test(compact)) {
    normalized = compact;
  } else {
    return { ok: false, error: UGANDA_PHONE_ERROR };
  }

  return {
    ok: true,
    phone: normalized,
    syntheticEmail: phoneToSyntheticEmail(normalized),
  };
}

export type ResolvedAuthIdentifier =
  | {
      ok: true;
      kind: 'phone';
      authEmail: string;
      phone: string;
    }
  | {
      ok: true;
      kind: 'email';
      authEmail: string;
    }
  | {
      ok: false;
      error: string;
    };

export function resolveLoginIdentifier(rawInput: string): ResolvedAuthIdentifier {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter your phone number or email address.' };
  }

  if (trimmed.includes('@')) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) || isSyntheticPhoneEmail(trimmed)) {
      return { ok: false, error: 'Enter a valid email address.' };
    }
    return {
      ok: true,
      kind: 'email',
      authEmail: trimmed.toLowerCase(),
    };
  }

  const phoneRes = normalizeUgandaPhone(trimmed);
  if (!phoneRes.ok) {
    return { ok: false, error: phoneRes.error };
  }
  return {
    ok: true,
    kind: 'phone',
    authEmail: phoneRes.syntheticEmail,
    phone: phoneRes.phone,
  };
}

export function mapSupabaseAuthErrorMessage(
  rawError: unknown,
  context: {
    mode: 'login' | 'signup';
    identifierKind: 'phone' | 'email';
  }
): string {
  const errObj = rawError as {
    message?: string | null;
    code?: string | null;
    status?: number | null;
  } | null;

  const rawMsg =
    rawError instanceof Error
      ? rawError.message
      : typeof errObj?.message === 'string'
      ? errObj.message
      : typeof rawError === 'string'
      ? rawError
      : '';
  const msg = rawMsg.trim();
  const code = String(errObj?.code || '').trim().toLowerCase();
  const status = typeof errObj?.status === 'number' ? errObj.status : undefined;

  const isOffline =
    typeof navigator !== 'undefined' && navigator.onLine === false;

  if (
    isOffline ||
    /failed to fetch|networkerror|fetch failed|load failed|err_network|timeout|timed out/i.test(
      msg
    )
  ) {
    return 'Network error: unable to reach SPARK servers. Check your internet connection and try again.';
  }

  if (
    code === 'user_already_exists' ||
    code === 'email_exists' ||
    /user already registered|already been registered|already exists/i.test(msg) ||
    (status === 422 && /exist|register/i.test(msg))
  ) {
    return context.identifierKind === 'phone'
      ? 'An account with this phone number already exists. Please log in instead.'
      : 'An account with this email already exists. Please log in instead.';
  }

  if (
    code === 'weak_password' ||
    /password should be at least|password is too weak|weak password|at least \d+ characters/i.test(
      msg
    )
  ) {
    return `Password is too weak. Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }

  if (
    code === 'user_not_found' ||
    /user not found|no user found|account not found/i.test(msg)
  ) {
    return context.identifierKind === 'phone'
      ? 'Account not found for this phone number. Check your number or sign up.'
      : 'Account not found for this email address. Check your email or sign up.';
  }

  if (
    code === 'invalid_credentials' ||
    /invalid login credentials|wrong password|invalid password/i.test(msg)
  ) {
    return context.identifierKind === 'phone'
      ? 'Wrong password or account not found for this phone number. Check your details and try again.'
      : 'Wrong password or account not found for this email. Check your details and try again.';
  }

  if (
    code === 'email_not_confirmed' ||
    /email not confirmed/i.test(msg)
  ) {
    return context.identifierKind === 'phone'
      ? 'Account confirmation is enabled on the server. Disable email confirmation in Supabase Auth settings for phone login.'
      : 'Please confirm your email address before logging in.';
  }

  if (
    status === 429 ||
    code === 'over_request_rate_limit' ||
    /rate limit|too many requests|for security purposes/i.test(msg)
  ) {
    return 'Too many attempts. Please wait a moment and try again.';
  }

  if (msg) {
    return msg;
  }

  return context.mode === 'signup'
    ? 'Could not create your SPARK account. Please try again.'
    : 'Could not log in to SPARK. Please try again.';
}
