import React, { useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Lock,
  Rocket,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { BOOST_PACKAGES } from '../data/seedData';
import { formatMoneyFromUgx, getCountryConfig } from '../lib/currency';
import { BoostPackage, User, VideoPost } from '../types';

interface BoostModalProps {
  video: VideoPost;
  currentUser: User;
  onClose: () => void;
  onActivateBoost: (
    videoId: string,
    pkg: BoostPackage,
    method: string,
    accountRef: string
  ) => void;
}

const BOOST_PAYMENT_METHODS = [
  'MTN MoMo',
  'Airtel Money',
  'M-Pesa',
  'ATM Card / Bank Card',
] as const;

export const BoostModal: React.FC<BoostModalProps> = ({
  video,
  currentUser,
  onClose,
  onActivateBoost,
}) => {
  const countryCfg = getCountryConfig(currentUser.country);
  const defaultMethod =
    BOOST_PAYMENT_METHODS.find((m) => countryCfg.paymentMethods.includes(m)) ||
    'MTN MoMo';

  const [selectedPkg, setSelectedPkg] = useState<BoostPackage>(BOOST_PACKAGES[0]);
  const [method, setMethod] = useState<string>(defaultMethod);
  const [accountRef, setAccountRef] = useState<string>(
    defaultMethod === 'ATM Card / Bank Card'
      ? '4242 •••• •••• 4242'
      : currentUser.phone || countryCfg.phonePlaceholder
  );
  const [boostActive, setBoostActive] = useState<boolean>(!!video.isBoosted);
  const [error, setError] = useState<string | null>(null);

  const isCard = method.toLowerCase().includes('card');

  const handlePay = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!accountRef.trim()) {
      setError(
        isCard
          ? 'Please enter your ATM / Bank Card number.'
          : 'Please enter your mobile money phone number.'
      );
      return;
    }

    // Connect real MoMo and Card payment API here later
    onActivateBoost(video.id, selectedPkg, method, accountRef.trim());
    setBoostActive(true);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end lg:items-center justify-center lg:p-6">
      <div className="w-full max-w-md bg-zinc-950 border-t lg:border border-zinc-800 rounded-t-3xl lg:rounded-3xl p-5 max-h-[90dvh] overflow-y-auto space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-11 w-11 rounded-2xl bg-[#7C3AED]/20 border border-[#7C3AED]/40 flex items-center justify-center shrink-0">
              <Rocket className="h-5 w-5 text-[#A78BFA]" />
            </div>
            <div>
              <h2 className="font-display text-base font-extrabold text-white leading-snug">
                Boost This Video to For You Page
              </h2>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                Pay to make your video go to For You Page and get more views, likes and followers
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close boost screen"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {boostActive ? (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-5 text-center space-y-3">
            <div className="h-12 w-12 rounded-2xl bg-emerald-500/20 flex items-center justify-center mx-auto">
              <CheckCircle2 className="h-7 w-7 text-emerald-400" />
            </div>
            <div>
              <p className="font-display text-lg font-extrabold text-white">
                Boost Active
              </p>
              <p className="text-xs text-zinc-300 mt-1">
                Your video is now promoted to the For You page ({selectedPkg.label}) and carries the Boosted label.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[46px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-sm"
            >
              Done
            </button>
          </div>
        ) : (
          <>
            {/* Boost Packages */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-zinc-400">
                Choose Boost Package ({countryCfg.currency})
              </p>
              <div className="space-y-2">
                {BOOST_PACKAGES.map((pkg) => {
                  const active = selectedPkg.id === pkg.id;
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => setSelectedPkg(pkg)}
                      className={`w-full p-3.5 rounded-2xl border flex items-center justify-between text-left transition-all ${
                        active
                          ? 'border-[#7C3AED] bg-[#7C3AED]/15'
                          : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-bold text-white flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-[#A78BFA]" />
                          {pkg.label}
                        </p>
                        <p className="text-xs text-zinc-400 mt-0.5">{pkg.reachLabel}</p>
                      </div>
                      <span className="font-mono text-sm font-extrabold text-white tabular-nums">
                        {formatMoneyFromUgx(pkg.ugx, currentUser.country)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Payment Methods */}
            <form onSubmit={handlePay} className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-zinc-400 mb-2">
                  Select Payment Method
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {BOOST_PAYMENT_METHODS.map((m) => {
                    const active = method === m;
                    const cardOption = m.toLowerCase().includes('card');
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setMethod(m);
                          if (cardOption) {
                            setAccountRef('4242 •••• •••• 4242');
                          } else {
                            setAccountRef(currentUser.phone || countryCfg.phonePlaceholder);
                          }
                        }}
                        className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
                          active
                            ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-white'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {cardOption ? (
                          <CreditCard className="h-4 w-4 shrink-0" />
                        ) : (
                          <Smartphone className="h-4 w-4 shrink-0" />
                        )}
                        <span className="truncate">{m}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  {isCard ? 'ATM / Bank Card Number' : `${method} Phone Number`}
                </label>
                <input
                  type="text"
                  value={accountRef}
                  onChange={(e) => setAccountRef(e.target.value)}
                  placeholder={
                    isCard ? '4242 •••• •••• 4242' : countryCfg.phonePlaceholder
                  }
                  className="w-full min-h-[46px] bg-zinc-900 border border-zinc-800 rounded-xl px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                />
              </div>

              {error && (
                <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2 text-xs text-red-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <Rocket className="h-4 w-4" />
                Pay {formatMoneyFromUgx(selectedPkg.ugx, currentUser.country)} · Activate Boost
              </button>

              <p className="text-[11px] text-center text-zinc-500 flex items-center justify-center gap-1">
                <Lock className="h-3 w-3" />
                Promotes your video directly to the For You page
              </p>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
