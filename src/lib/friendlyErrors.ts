export const CONNECTION_WEAK_TOAST_MESSAGE = '';
export const CONNECTION_WEAK_EVENT = 'spark:connection-weak-toast';

const TECHNICAL_ERROR_PATTERNS: RegExp[] = [
  /failed to fetch/i,
  /network\s*error/i,
  /load failed/i,
  /networkerror/i,
  /aborterror/i,
  /typeerror/i,
  /referenceerror/i,
  /syntaxerror/i,
  /econn/i,
  /etimedout/i,
  /timed?\s*out/i,
  /supabase/i,
  /postgres/i,
  /postgrest/i,
  /\bpgrst\d*\b/i,
  /row-level security/i,
  /\brls\b/i,
  /schema cache/i,
  /relation\s+["'`]?[a-z0-9_.]+["'`]?\s+does not exist/i,
  /column\s+["'`]?[a-z0-9_.]+["'`]?\s+does not exist/i,
  /violates .* constraint/i,
  /duplicate key/i,
  /permission denied/i,
  /\bjwt\b/i,
  /unexpected token/i,
  /json/i,
  /stack/i,
  /\bat\s+\S+\s*\(/i,
  /https?:\/\//i,
  /cloudinary/i,
  /public\.(videos|profiles|status_videos|live_gifts|live_guests|live_streams|notifications|push_subscriptions|video_comments|wallets|e2e_)/i,
  /\b(status_videos|live_gifts|live_guests|video_comments|push_subscriptions|inbox_notifications|sound_favourites)\b/i,
  /\b(400|401|403|404|409|422|429|500|502|503|504)\b/,
  /storage/i,
  /rpc/i,
  /sqlite/i,
  /sql\b/i,
];

export function isTechnicalErrorMessage(raw: unknown): boolean {
  if (!raw) return false;
  const text =
    raw instanceof Error
      ? `${raw.name} ${raw.message}`
      : typeof raw === 'string'
      ? raw
      : String(raw);
  const trimmed = text.trim();
  if (!trimmed) return false;
  return TECHNICAL_ERROR_PATTERNS.some((re) => re.test(trimmed));
}

export function showNetworkStatusToast(_message: string): void {
  // Intentionally silent: never show network/connection status banners or toasts to users.
}

export function reportConnectionWeak(
  context: string,
  rawError?: unknown,
  options?: { silent?: boolean; message?: string }
): void {
  const logger = options?.silent ? console.warn : console.error;
  if (rawError !== undefined) {
    logger(`[SPARK] ${context}:`, rawError);
  } else {
    logger(`[SPARK] ${context}`);
  }
}

/**
 * Logs technical/network/database/configuration errors strictly to console
 * and returns `null` so no technical or connection toast/banner is shown.
 * Only returns short user-facing input validation hints when non-technical.
 */
export function handleSparkError(
  context: string,
  rawError: unknown,
  options?: {
    silent?: boolean;
    validationHints?: RegExp[];
    fallbackHint?: string | null;
  }
): string | null {
  console.error(`[SPARK] ${context}:`, rawError);

  const msg =
    rawError instanceof Error
      ? rawError.message
      : typeof rawError === 'string'
      ? rawError
      : '';
  const trimmed = msg.trim();

  if (
    trimmed &&
    !isTechnicalErrorMessage(trimmed) &&
    options?.validationHints?.some((re) => re.test(trimmed))
  ) {
    return trimmed;
  }

  if (trimmed && !isTechnicalErrorMessage(trimmed) && options?.validationHints === undefined) {
    const isSyncOrFetch = /could not (load|save|update|delete|send|upload|complete|enable|disable|remove|accept|invite|join)/i.test(
      trimmed
    );
    if (!isSyncOrFetch && trimmed.length <= 120) {
      return trimmed;
    }
  }

  return options?.fallbackHint ?? null;
}
