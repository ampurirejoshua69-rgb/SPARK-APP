import React, { useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  CreditCard,
  Loader2,
  Lock,
  Receipt,
  ShieldCheck,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { formatMoneyFromUgx, getCountryConfig, getCountryFlag } from '../lib/currency';
import { reportConnectionWeak } from '../lib/friendlyErrors';
import {
  isBankPaymentMethod,
  isCardPaymentMethod,
  validateBankAccountDetails,
  validateMobileMoneyNumber,
  verifyMomoPinForNumber,
} from '../lib/giftPaymentService';
import { api } from '../lib/realtime';
import {
  CountryCode,
  GiftId,
  LiveStream,
  PaymentReceipt,
  User,
  VideoPost,
} from '../types';

export interface FlutterwavePaymentResult {
  ok: boolean;
  status: 'successful' | 'failed' | 'cancelled';
  receipt: PaymentReceipt;
  user?: User;
  live?: LiveStream;
  video?: VideoPost;
}

interface FlutterwavePaymentFormProps {
  purpose: 'coins' | 'gift' | 'boost';
  country: CountryCode;
  amountUgx: number;
  targetLabel: string;
  targetId?: string;
  packageId?: string;
  giftId?: GiftId;
  boostType?: 'video' | 'business' | 'sponsored';
  accentColor?: 'purple' | 'orange';
  onResult: (res: FlutterwavePaymentResult) => void;
  onCancel?: () => void;
}

interface InitiatedSummary {
  txRef: string;
  purpose: 'coins' | 'gift' | 'boost';
  targetLabel: string;
  method: string;
  country: CountryCode;
  currency: string;
  amountLocal: number;
  ugxAmount: number;
  feeUgx: number;
  netUgx: number;
}

const formatCardNumber = (val: string) => {
  const digits = val.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
};

const formatExpiry = (val: string) => {
  const digits = val.replace(/\D/g, '').slice(0, 4);
  if (digits.length >= 3) {
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  return digits;
};

export const FlutterwavePaymentForm: React.FC<FlutterwavePaymentFormProps> = ({
  purpose,
  country,
  amountUgx,
  targetLabel,
  targetId,
  packageId,
  giftId,
  boostType = 'video',
  accentColor = 'purple',
  onResult,
  onCancel,
}) => {
  const countryCfg = getCountryConfig(country);
  const flag = getCountryFlag(country);
  const availableMethods = countryCfg.paymentMethods.some((m) =>
    m.toLowerCase().includes('bank')
  )
    ? countryCfg.paymentMethods
    : [...countryCfg.paymentMethods, 'Bank Account'];

  const [method, setMethod] = useState<string>(availableMethods[0]);
  // Blank inputs as requested: user enters phone/card & MoMo PIN directly
  const [momoPhone, setMomoPhone] = useState('');
  const [momoStep, setMomoStep] = useState<'phone' | 'pin'>('phone');
  const [verifiedMomoPhone, setVerifiedMomoPhone] = useState('');
  const [momoPin, setMomoPin] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountName, setBankAccountName] = useState('');
  const [cardName, setCardName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');

  const [step, setStep] = useState<'form' | 'confirm' | 'receipt'>('form');
  const [initiated, setInitiated] = useState<InitiatedSummary | null>(null);
  const [finalReceipt, setFinalReceipt] = useState<PaymentReceipt | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isCard = isCardPaymentMethod(method);
  const isBank = isBankPaymentMethod(method);
  const isMoMo = !isCard && !isBank;

  const btnPrimaryClass =
    accentColor === 'orange'
      ? 'bg-[#FF8A00] hover:bg-orange-500 text-black font-extrabold'
      : 'bg-[#8000FF] hover:bg-[#6D28D9] text-white font-bold';

  const activeBorderClass =
    accentColor === 'orange'
      ? 'border-[#FF8A00] bg-[#FF8A00]/15 text-white'
      : 'border-[#8000FF] bg-[#8000FF]/15 text-white';

  const handleContinueMomoPhone = () => {
    const check = validateMobileMoneyNumber(momoPhone, method, country);
    if (!check.ok || !check.normalized) {
      setErrorMsg(check.error || `Enter a valid ${method} mobile number.`);
      return;
    }
    setVerifiedMomoPhone(check.normalized);
    setMomoPin('');
    setErrorMsg(null);
    setMomoStep('pin');
  };

  const handleInitiate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);

    if (isMoMo && momoStep === 'phone') {
      handleContinueMomoPhone();
      return;
    }

    let phoneOrCard = '';
    if (isCard) {
      const digits = cardNumber.replace(/\s+/g, '');
      if (!cardName.trim()) {
        setErrorMsg('Enter cardholder name.');
        return;
      }
      if (digits.length < 13 || digits.length > 16) {
        setErrorMsg('Enter a valid 13–16 digit card number.');
        return;
      }
      const [mmStr, yyStr] = cardExpiry.split('/');
      const mm = Number(mmStr);
      if (!mmStr || !yyStr || yyStr.length < 2 || mm < 1 || mm > 12) {
        setErrorMsg('Enter valid card expiry (MM/YY).');
        return;
      }
      if (cardCvv.replace(/\D/g, '').length < 3) {
        setErrorMsg('Enter valid 3 or 4-digit CVV.');
        return;
      }
      phoneOrCard = digits;
    } else if (isBank) {
      const bankCheck = validateBankAccountDetails({
        bankName,
        accountNumber: bankAccountNumber,
        accountName: bankAccountName,
      });
      if (!bankCheck.ok || !bankCheck.normalized) {
        setErrorMsg(bankCheck.error || 'Enter valid bank account details.');
        return;
      }
      phoneOrCard = `${bankCheck.normalized.bankName} · ${bankCheck.normalized.accountNumber} · ${bankCheck.normalized.accountName}`;
    } else {
      const numberCheck = validateMobileMoneyNumber(momoPhone, method, country);
      if (!numberCheck.ok || !numberCheck.normalized || numberCheck.normalized !== verifiedMomoPhone) {
        setMomoStep('phone');
        setVerifiedMomoPhone('');
        setMomoPin('');
        setErrorMsg(numberCheck.error || 'Re-verify your mobile number before entering PIN.');
        return;
      }
      const pinCheck = await verifyMomoPinForNumber({
        phoneNumber: verifiedMomoPhone,
        pin: momoPin,
        method,
        country,
      });
      if (!pinCheck.ok || !pinCheck.normalizedPhone) {
        setErrorMsg(pinCheck.error || `Enter your ${method} PIN for ${verifiedMomoPhone}.`);
        return;
      }
      phoneOrCard = pinCheck.normalizedPhone;
    }

    setBusy(true);
    setBusyLabel(
      isMoMo
        ? `Verifying PIN for ${phoneOrCard}...`
        : isBank
        ? 'Verifying bank account...'
        : 'Confirming secure payment...'
    );
    try {
      const res = await api.post<{
        requiresConfirm: boolean;
        txRef: string;
        summary: Omit<InitiatedSummary, 'txRef'>;
      }>('/api/payments/flutterwave/initiate', {
        purpose,
        country,
        method,
        phoneOrCard,
        pin: isCard || isBank ? undefined : momoPin.trim(),
        targetId,
        packageId,
        giftId,
        boostType,
      });

      // Immediately wipe PIN from memory once verified
      setMomoPin('');
      setCardCvv('');
      setInitiated({ txRef: res.txRef, ...res.summary });
      setStep('confirm');
    } catch (err) {
      reportConnectionWeak('Payment initiation', err);
    } finally {
      setBusy(false);
      setBusyLabel(null);
    }
  };

  const handleConfirmOutcome = async (outcome: 'confirm' | 'cancel' | 'fail') => {
    if (!initiated || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.post<{
        ok: boolean;
        status: 'successful' | 'failed' | 'cancelled';
        receipt: PaymentReceipt;
        user?: User;
        live?: LiveStream;
        video?: VideoPost;
        message?: string;
      }>('/api/payments/flutterwave/confirm', {
        txRef: initiated.txRef,
        outcome,
      });

      setFinalReceipt(res.receipt);
      setStep('receipt');
      onResult({
        ok: Boolean(res.ok),
        status: res.status,
        receipt: res.receipt,
        user: res.user,
        live: res.live,
        video: res.video,
      });
    } catch (err) {
      reportConnectionWeak('Payment confirmation', err);
    } finally {
      setBusy(false);
    }
  };

  if (step === 'receipt' && finalReceipt) {
    const isOk = finalReceipt.status === 'successful';
    const isCancelled = finalReceipt.status === 'cancelled';
    return (
      <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-3.5">
        <div className="flex items-center gap-3">
          <div
            className={`h-11 w-11 rounded-2xl flex items-center justify-center shrink-0 ${
              isOk
                ? 'bg-emerald-500/20 text-emerald-400'
                : isCancelled
                ? 'bg-zinc-800 text-zinc-300'
                : 'bg-red-500/20 text-red-400'
            }`}
          >
            {isOk ? (
              <CheckCircle2 className="h-6 w-6" />
            ) : isCancelled ? (
              <XCircle className="h-6 w-6" />
            ) : (
              <AlertCircle className="h-6 w-6" />
            )}
          </div>
          <div>
            <p className="text-sm font-extrabold text-white capitalize">
              Payment {finalReceipt.status}
            </p>
            <p className="text-[11px] text-zinc-400">
              {isOk
                ? 'Verified via secure checkout'
                : isCancelled
                ? 'Cancelled before charging'
                : 'Transaction declined. Please try again.'}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-zinc-400">Receipt Ref</span>
            <span className="font-mono text-[11px] text-white truncate max-w-[200px]">
              {finalReceipt.txRef}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Item</span>
            <span className="font-semibold text-white">{finalReceipt.targetLabel || finalReceipt.purpose}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Method</span>
            <span className="text-zinc-200">{finalReceipt.method} ({flag} {finalReceipt.country})</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Amount</span>
            <span className="font-mono font-bold text-white tabular-nums">
              {finalReceipt.amountLocal.toLocaleString()} {finalReceipt.currency}
            </span>
          </div>
          {isOk && (
            <div className="flex items-center justify-between pt-1 border-t border-zinc-800">
              <span className="text-zinc-400">Status</span>
              <span className="font-mono font-bold text-emerald-400 tabular-nums">
                Confirmed · {formatMoneyFromUgx(finalReceipt.netUgx, country)}
              </span>
            </div>
          )}
        </div>

        <div className="flex gap-2">
          {!isOk && (
            <button
              type="button"
              onClick={() => {
                setFinalReceipt(null);
                setInitiated(null);
                setStep('form');
              }}
              className={`flex-1 min-h-[44px] rounded-xl text-xs ${btnPrimaryClass}`}
            >
              Try Again
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 min-h-[44px] rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-white"
            >
              Done
            </button>
          )}
        </div>
      </div>
    );
  }

  if (step === 'confirm' && initiated) {
    return (
      <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
          </div>
          <div>
            <p className="text-sm font-extrabold text-white">Confirm Secure Payment</p>
            <p className="text-[11px] text-zinc-400">
              Review your payment details before authorizing
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3.5 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Purpose</span>
            <span className="font-semibold text-white">{initiated.targetLabel}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Payment Method</span>
            <span className="text-zinc-200">{initiated.method}</span>
          </div>
          <div className="flex items-center justify-between pt-1.5 border-t border-zinc-800">
            <span className="text-zinc-300 font-semibold">Total Amount</span>
            <span className="font-mono font-bold text-emerald-400 tabular-nums">
              {initiated.amountLocal.toLocaleString()} {initiated.currency}
            </span>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 px-3 py-2 text-xs text-zinc-200">
            {errorMsg}
          </div>
        )}

        <div className="space-y-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleConfirmOutcome('confirm')}
            className={`w-full min-h-[48px] rounded-xl text-sm flex items-center justify-center gap-2 transition-colors ${btnPrimaryClass}`}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />}
            Confirm Secure Payment
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleConfirmOutcome('cancel')}
            className="w-full min-h-[40px] rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleInitiate} className="space-y-4">
      {/* Country Payment Methods */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-semibold text-zinc-300">
            {flag} Payment Methods for {countryCfg.country} ({countryCfg.currency})
          </p>
          <span className="font-mono text-xs font-bold text-white tabular-nums">
            {formatMoneyFromUgx(amountUgx, country)}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {availableMethods.map((m) => {
            const active = method === m;
            const mCard = m.toLowerCase().includes('card');
            const mBank = m.toLowerCase().includes('bank');
            return (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMethod(m);
                  setErrorMsg(null);
                  setMomoStep('phone');
                  setVerifiedMomoPhone('');
                  setMomoPin('');
                }}
                className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
                  active
                    ? activeBorderClass
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                }`}
              >
                {mCard ? (
                  <CreditCard className="h-4 w-4 shrink-0 text-[#A78BFA]" />
                ) : mBank ? (
                  <Building2 className="h-4 w-4 shrink-0 text-[#A78BFA]" />
                ) : (
                  <Smartphone className="h-4 w-4 shrink-0 text-[#A78BFA]" />
                )}
                <span className="truncate">{m}</span>
              </button>
            );
          })}
        </div>
      </div>

      {isCard ? (
        <div className="space-y-3 rounded-2xl bg-zinc-900/60 border border-zinc-800 p-3.5">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1">
              Cardholder Name
            </label>
            <input
              type="text"
              value={cardName}
              onChange={(e) => setCardName(e.target.value)}
              placeholder="Full Name on Card"
              className="w-full min-h-[42px] bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1">
              Card Number (Visa / Mastercard / Verve)
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={cardNumber}
              onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
              placeholder="0000 0000 0000 0000"
              className="w-full min-h-[42px] bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1">
                Expiry Date
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={cardExpiry}
                onChange={(e) => setCardExpiry(formatExpiry(e.target.value))}
                placeholder="MM/YY"
                maxLength={5}
                className="w-full min-h-[42px] bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1">
                CVV
              </label>
              <input
                type="password"
                inputMode="numeric"
                value={cardCvv}
                onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="123"
                maxLength={4}
                className="w-full min-h-[42px] bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
              />
            </div>
          </div>
        </div>
      ) : isBank ? (
        <div className="space-y-2 rounded-2xl bg-zinc-900/60 border border-zinc-800 p-3.5">
          <label className="block text-xs font-medium text-zinc-300">
            Bank Account Details (Bank · Account No. · Account Name)
          </label>
          <div className="grid grid-cols-[1fr_1.25fr_1.25fr] gap-1.5">
            <input
              type="text"
              value={bankName}
              onChange={(e) => {
                setBankName(e.target.value);
                setErrorMsg(null);
              }}
              placeholder="Bank Name"
              aria-label="Bank Name"
              className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
            />
            <input
              type="text"
              inputMode="numeric"
              value={bankAccountNumber}
              onChange={(e) => {
                setBankAccountNumber(e.target.value.replace(/[^\d\s-]/g, '').slice(0, 20));
                setErrorMsg(null);
              }}
              placeholder="Account No."
              aria-label="Account Number"
              className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
            />
            <input
              type="text"
              value={bankAccountName}
              onChange={(e) => {
                setBankAccountName(e.target.value);
                setErrorMsg(null);
              }}
              placeholder="Account Name"
              aria-label="Account Name"
              className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-3 rounded-2xl bg-zinc-900/60 border border-zinc-800 p-3.5">
          {momoStep === 'phone' ? (
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1">
                {method} Phone Number
              </label>
              <input
                type="tel"
                value={momoPhone}
                onChange={(e) => {
                  setMomoPhone(e.target.value);
                  setVerifiedMomoPhone('');
                  setMomoPin('');
                  setErrorMsg(null);
                }}
                placeholder={countryCfg.phonePlaceholder}
                className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[10px] text-zinc-400">Connected {method} Number</p>
                    <p className="text-xs font-mono font-bold text-white truncate">
                      {verifiedMomoPhone}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMomoStep('phone');
                    setVerifiedMomoPhone('');
                    setMomoPin('');
                    setErrorMsg(null);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-semibold text-zinc-200 shrink-0"
                >
                  Change
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Enter {method} PIN for {verifiedMomoPhone}
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="off"
                  value={momoPin}
                  onChange={(e) => {
                    setMomoPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setErrorMsg(null);
                  }}
                  placeholder="Enter your 4–6 digit PIN"
                  className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 text-sm font-mono tracking-widest text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 px-3.5 py-2.5 text-xs font-medium text-zinc-200 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-amber-300 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={busy}
        className={`w-full min-h-[48px] rounded-xl text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 ${btnPrimaryClass}`}
      >
        {busy ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{busyLabel || 'Confirming secure payment...'}</span>
          </>
        ) : isMoMo && momoStep === 'phone' ? (
          <>Continue</>
        ) : (
          <>
            Pay · {formatMoneyFromUgx(amountUgx, country)}
          </>
        )}
      </button>

      <p className="text-[10px] text-center text-zinc-500 flex items-center justify-center gap-1">
        <Lock className="h-3 w-3 shrink-0" />
        256-bit Encrypted Checkout · PIN is never stored
      </p>
    </form>
  );
};
