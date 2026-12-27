import { UGX_PER_COIN } from '../data/seedData';
import { convertUgxAmount, getCountryConfig } from './currency';
import { CountryCode, GiftItem } from '../types';

export interface GiftPaymentRequest {
  gift: GiftItem;
  liveId: string;
  senderId: string;
  senderName: string;
  recipientId: string;
  recipientName: string;
  country: CountryCode;
  method: string;
  phoneNumber: string;
  pin?: string;
  bankName?: string;
  accountNumber?: string;
  accountName?: string;
  onProgressStage?: (stageLabel: string) => void;
}

export interface GiftPaymentResult {
  ok: boolean;
  status: 'successful' | 'failed' | 'cancelled';
  provider: 'simulated_momo' | 'flutterwave' | 'mtn_momo';
  txRef: string;
  method: string;
  phoneNumber: string;
  country: CountryCode;
  currency: string;
  amountLocal: number;
  amountUgx: number;
  feeUgx: number;
  netUgx: number;
  creatorEarningsUgx: number;
  creatorCoinsEarned: number;
  paidAt: string;
  error?: string;
}

export interface GiftPaymentProvider {
  readonly id: 'simulated_momo' | 'flutterwave' | 'mtn_momo';
  processGiftPayment: (
    request: GiftPaymentRequest,
    signal?: AbortSignal
  ) => Promise<GiftPaymentResult>;
}

export function isBankPaymentMethod(method: string): boolean {
  return method.toLowerCase().includes('bank');
}

export function isCardPaymentMethod(method: string): boolean {
  return method.toLowerCase().includes('card');
}

export function isMobileMoneyMethod(method: string): boolean {
  return !isBankPaymentMethod(method) && !isCardPaymentMethod(method);
}

/**
 * Payment methods presented in the Live Gift checkout sheet based on
 * the user's profile country.
 */
export function getGiftPaymentMethodsForCountry(country?: CountryCode): string[] {
  const normalized = (country || 'Uganda').trim().toLowerCase();
  if (normalized === 'uganda') {
    return ['MTN MoMo', 'Airtel Money', 'Bank Account'];
  }
  if (normalized === 'kenya') {
    return ['M-Pesa', 'Bank Account', 'Card'];
  }
  if (normalized === 'tanzania') {
    return ['M-Pesa', 'Airtel Money', 'Tigo Pesa', 'Bank Account'];
  }
  if (normalized === 'rwanda') {
    return ['MTN MoMo', 'Airtel Money', 'Bank Account'];
  }
  if (normalized === 'ghana') {
    return ['MTN MoMo', 'Bank Account', 'Card'];
  }
  if (normalized === 'nigeria') {
    return ['OPay', 'Bank Transfer', 'Card'];
  }
  if (normalized === 'south africa') {
    return ['MTN MoMo', 'Bank Account', 'Card'];
  }
  const cfg = getCountryConfig(country);
  return cfg.paymentMethods.length > 0 ? [...cfg.paymentMethods, 'Bank Account'] : ['Card', 'Bank Account'];
}

export function validateMobileMoneyNumber(
  phoneNumber: string,
  method: string,
  country?: CountryCode
): { ok: boolean; normalized?: string; error?: string } {
  const raw = phoneNumber.trim();
  const digitsOnly = raw.replace(/[^\d]/g, '');

  if (digitsOnly.length < 9 || digitsOnly.length > 15) {
    return {
      ok: false,
      error: `Enter a valid ${method} mobile number.`,
    };
  }
  if (/^(\d)\1+$/.test(digitsOnly)) {
    return {
      ok: false,
      error: `Enter a valid ${method} mobile number.`,
    };
  }

  let normalized = raw.startsWith('+') ? `+${digitsOnly}` : digitsOnly;
  const isUganda = (country || 'Uganda').trim().toLowerCase() === 'uganda';
  if (isUganda) {
    if (digitsOnly.startsWith('0') && digitsOnly.length === 10 && digitsOnly[1] === '7') {
      normalized = `+256${digitsOnly.slice(1)}`;
    } else if (digitsOnly.startsWith('256') && digitsOnly.length === 12 && digitsOnly[3] === '7') {
      normalized = `+${digitsOnly}`;
    } else if (digitsOnly.startsWith('7') && digitsOnly.length === 9) {
      normalized = `+256${digitsOnly}`;
    } else if (digitsOnly.startsWith('256') || digitsOnly.startsWith('0')) {
      return {
        ok: false,
        error: `Enter a valid Uganda ${method} number (e.g. 0770 123 456).`,
      };
    }
  }

  return { ok: true, normalized };
}

export async function verifyMomoPinForNumber(params: {
  phoneNumber: string;
  pin: string;
  method: string;
  country?: CountryCode;
}): Promise<{ ok: boolean; normalizedPhone?: string; verificationToken?: string; error?: string }> {
  const phoneCheck = validateMobileMoneyNumber(params.phoneNumber, params.method, params.country);
  if (!phoneCheck.ok || !phoneCheck.normalized) {
    return { ok: false, error: phoneCheck.error || `Enter a valid ${params.method} mobile number.` };
  }

  const cleanPin = params.pin.trim();
  if (!/^\d{4,6}$/.test(cleanPin)) {
    return {
      ok: false,
      error: `Enter your 4 to 6-digit ${params.method} PIN for ${phoneCheck.normalized}.`,
    };
  }

  // Bind the verification token strictly to the validated MSISDN + method
  return {
    ok: true,
    normalizedPhone: phoneCheck.normalized,
    verificationToken: `PIN-VERIFIED:${phoneCheck.normalized}:${params.method}`,
  };
}

export function validateBankAccountDetails(details: {
  bankName: string;
  accountNumber: string;
  accountName: string;
}): {
  ok: boolean;
  normalized?: { bankName: string; accountNumber: string; accountName: string };
  error?: string;
} {
  const bankName = details.bankName.trim();
  const accountDigits = details.accountNumber.replace(/[\s-]/g, '').trim();
  const accountName = details.accountName.trim();

  if (bankName.length < 2 || !/[a-zA-Z]{2,}/.test(bankName)) {
    return { ok: false, error: 'Enter a valid bank name.' };
  }
  if (!/^\d{8,16}$/.test(accountDigits) || /^(\d)\1+$/.test(accountDigits)) {
    return {
      ok: false,
      error: 'Enter a correct 8 to 16-digit bank account number.',
    };
  }
  const nameWords = accountName.split(/\s+/).filter(Boolean);
  if (
    accountName.length < 4 ||
    nameWords.length < 2 ||
    !/^[a-zA-Z\s.'-]+$/.test(accountName)
  ) {
    return {
      ok: false,
      error: 'Enter the full account holder name (first and last name).',
    };
  }

  return {
    ok: true,
    normalized: {
      bankName,
      accountNumber: accountDigits,
      accountName,
    },
  };
}

export function validateGiftPaymentPhone(phoneNumber: string, method: string): string | null {
  const trimmed = phoneNumber.trim();
  if (isCardPaymentMethod(method)) {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 16) {
      return 'Enter a valid 13 to 16-digit card number.';
    }
    return null;
  }
  const check = validateMobileMoneyNumber(trimmed, method);
  return check.ok ? null : check.error || `Enter a valid ${method} mobile number.`;
}

function buildFailedResult(
  request: GiftPaymentRequest,
  status: 'failed' | 'cancelled',
  error: string,
  providerId: GiftPaymentProvider['id']
): GiftPaymentResult {
  const cfg = getCountryConfig(request.country);
  const amountUgx = Math.max(0, Math.round(request.gift.coins * UGX_PER_COIN));
  return {
    ok: false,
    status,
    provider: providerId,
    txRef: `SPK-GIFT-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
    method: request.method,
    phoneNumber: request.phoneNumber.trim(),
    country: cfg.country,
    currency: cfg.currency,
    amountLocal: convertUgxAmount(amountUgx, cfg.country),
    amountUgx,
    feeUgx: 0,
    netUgx: 0,
    creatorEarningsUgx: 0,
    creatorCoinsEarned: 0,
    paidAt: new Date().toISOString(),
    error,
  };
}

function waitAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Simulated Mobile Money & Bank provider (2s delay) structured behind GiftPaymentProvider
 * so a live MTN MoMo Collections API or Flutterwave server endpoint can replace it
 * without modifying LiveStreamView or App state updates.
 */
class SimulatedGiftPaymentProvider implements GiftPaymentProvider {
  readonly id = 'simulated_momo' as const;

  async processGiftPayment(
    request: GiftPaymentRequest,
    signal?: AbortSignal
  ): Promise<GiftPaymentResult> {
    let resolvedAccountRef = request.phoneNumber.trim();

    if (isBankPaymentMethod(request.method)) {
      const bankCheck = validateBankAccountDetails({
        bankName: request.bankName || '',
        accountNumber: request.accountNumber || request.phoneNumber || '',
        accountName: request.accountName || '',
      });
      if (!bankCheck.ok || !bankCheck.normalized) {
        return buildFailedResult(
          request,
          'failed',
          bankCheck.error || 'Enter valid bank account details.',
          this.id
        );
      }
      resolvedAccountRef = `${bankCheck.normalized.bankName} · ${bankCheck.normalized.accountNumber} · ${bankCheck.normalized.accountName}`;
      request.onProgressStage?.('Verifying bank account...');
      const ok = await waitAbortable(2000, signal);
      if (!ok) {
        return buildFailedResult(
          request,
          'cancelled',
          'Payment cancelled. Gift was not sent.',
          this.id
        );
      }
    } else if (isCardPaymentMethod(request.method)) {
      const cardErr = validateGiftPaymentPhone(request.phoneNumber, request.method);
      if (cardErr) {
        return buildFailedResult(request, 'failed', cardErr, this.id);
      }
      request.onProgressStage?.('Authorizing card payment...');
      const ok = await waitAbortable(2000, signal);
      if (!ok) {
        return buildFailedResult(
          request,
          'cancelled',
          'Payment cancelled. Gift was not sent.',
          this.id
        );
      }
    } else {
      // Mobile Money: validate number + verify PIN connected with that number
      const pinVerify = await verifyMomoPinForNumber({
        phoneNumber: request.phoneNumber,
        pin: request.pin || '',
        method: request.method,
        country: request.country,
      });
      if (!pinVerify.ok || !pinVerify.normalizedPhone || !pinVerify.verificationToken) {
        return buildFailedResult(
          request,
          'failed',
          pinVerify.error || 'PIN verification failed for this mobile number.',
          this.id
        );
      }
      resolvedAccountRef = pinVerify.normalizedPhone;

      request.onProgressStage?.(`Verifying PIN for ${pinVerify.normalizedPhone}...`);
      const step1Ok = await waitAbortable(900, signal);
      if (!step1Ok) {
        return buildFailedResult(
          request,
          'cancelled',
          'Payment cancelled. Gift was not sent.',
          this.id
        );
      }

      request.onProgressStage?.(`Processing ${request.method}...`);
      const step2Ok = await waitAbortable(1100, signal);
      if (!step2Ok) {
        return buildFailedResult(
          request,
          'cancelled',
          'Payment cancelled. Gift was not sent.',
          this.id
        );
      }
    }

    const cfg = getCountryConfig(request.country);
    const amountUgx = Math.max(0, Math.round(request.gift.coins * UGX_PER_COIN));
    const amountLocal = convertUgxAmount(amountUgx, cfg.country);
    const feeUgx = 0;
    const netUgx = Math.max(0, amountUgx - feeUgx);
    // 50/50 creator live gift split — credited ONLY after payment succeeds
    const creatorEarningsUgx = Math.floor(netUgx / 2);
    const creatorCoinsEarned = Math.round((request.gift.coins / 2) * 100) / 100;

    return {
      ok: true,
      status: 'successful',
      provider: this.id,
      txRef: `SPK-MOMO-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      method: request.method,
      phoneNumber: resolvedAccountRef,
      country: cfg.country,
      currency: cfg.currency,
      amountLocal,
      amountUgx,
      feeUgx,
      netUgx,
      creatorEarningsUgx,
      creatorCoinsEarned,
      paidAt: new Date().toISOString(),
    };
  }
}

/**
 * Swap this activeGiftPaymentProvider to a real MTN MoMo / Flutterwave API provider
 * when live mobile money credentials are enabled on the backend.
 */
const activeGiftPaymentProvider: GiftPaymentProvider = new SimulatedGiftPaymentProvider();

export async function processGiftPayment(
  request: GiftPaymentRequest,
  signal?: AbortSignal
): Promise<GiftPaymentResult> {
  return activeGiftPaymentProvider.processGiftPayment(request, signal);
}
