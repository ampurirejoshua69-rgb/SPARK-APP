import React, { useState } from 'react';
import { CheckCircle2, Coins, CreditCard, Lock, Smartphone, X } from 'lucide-react';
import { COIN_PACKAGES } from '../data/seedData';
import { formatMoneyFromUgx, getCountryConfig } from '../lib/currency';
import { CoinPackage, User } from '../types';

interface WalletModalProps {
  currentUser: User;
  onClose: () => void;
  onBuyCoins: (
    pkg: CoinPackage,
    method: string,
    accountRef: string
  ) => void;
}

export const WalletModal: React.FC<WalletModalProps> = ({
  currentUser,
  onClose,
  onBuyCoins,
}) => {
  const countryCfg = getCountryConfig(currentUser.country);
  const [selectedPkg, setSelectedPkg] = useState<CoinPackage>(COIN_PACKAGES[1]);
  const [method, setMethod] = useState<string>(countryCfg.paymentMethods[0]);
  const [accountRef, setAccountRef] = useState(
    countryCfg.paymentMethods[0].toLowerCase().includes('card')
      ? '4242 •••• •••• 4242'
      : currentUser.phone || countryCfg.phonePlaceholder
  );
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isCard = method.toLowerCase().includes('card');

  const handlePay = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!accountRef.trim()) {
      setError(
        isCard
          ? 'Enter your card number.'
          : 'Enter your Mobile Money phone number.'
      );
      return;
    }

    // Connect real MoMo API here later (MTN MoMo Collections / Airtel Money / M-Pesa / Card API)
    onBuyCoins(selectedPkg, method, accountRef.trim());
    setSuccessMsg(
      `+${selectedPkg.coins.toLocaleString()} Coins added via ${method}!`
    );
    setTimeout(() => {
      setSuccessMsg(null);
    }, 3000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end lg:items-center justify-center lg:p-6">
      <div className="w-full max-w-md bg-zinc-950 border-t lg:border border-zinc-800 rounded-t-3xl lg:rounded-3xl p-5 max-h-[90dvh] overflow-y-auto space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-extrabold text-white">
              SPARK Coin Wallet ({countryCfg.country})
            </h2>
            <p className="text-xs text-zinc-400">
              Coins are ONLY for Live Gifts — BUSINESS &amp; Chat are free.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Balance Card */}
        <div className="rounded-2xl bg-gradient-to-br from-[#7C3AED] to-[#4C1D95] p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-purple-200 font-medium">Available Balance</p>
            <p className="font-mono text-3xl font-extrabold text-white mt-0.5 tabular-nums">
              {currentUser.coins.toLocaleString()} Coins
            </p>
          </div>
          <div className="h-12 w-12 rounded-2xl bg-white/15 flex items-center justify-center">
            <Coins className="h-6 w-6 text-amber-300" />
          </div>
        </div>

        {/* Coin Packages */}
        <div>
          <p className="text-xs font-semibold text-zinc-400 mb-2.5">
            Select Coin Package ({countryCfg.currency})
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            {COIN_PACKAGES.map((pkg) => {
              const active = selectedPkg.id === pkg.id;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => setSelectedPkg(pkg)}
                  className={`p-3.5 rounded-2xl border text-left transition-all ${
                    active
                      ? 'border-[#7C3AED] bg-[#7C3AED]/15'
                      : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-base font-extrabold text-white tabular-nums">
                      {pkg.coins.toLocaleString()}
                    </span>
                    <Coins className="h-4 w-4 text-amber-400" />
                  </div>
                  <p className="font-mono text-xs text-zinc-400 mt-1 tabular-nums">
                    {formatMoneyFromUgx(pkg.ugx, currentUser.country)}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Payment Method */}
        <form onSubmit={handlePay} className="space-y-4">
          <div>
            <p className="text-xs font-semibold text-zinc-400 mb-2">
              Payment Method ({countryCfg.country})
            </p>
            <div className="grid grid-cols-2 gap-2">
              {countryCfg.paymentMethods.map((m) => {
                const cardMethod = m.toLowerCase().includes('card');
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMethod(m);
                      if (cardMethod) setAccountRef('4242 •••• •••• 4242');
                      else setAccountRef(currentUser.phone || countryCfg.phonePlaceholder);
                    }}
                    className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
                      method === m
                        ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-white'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {cardMethod ? (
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
              {isCard ? 'Card Number (Demo)' : `${method} Phone Number`}
            </label>
            <input
              type="text"
              value={accountRef}
              onChange={(e) => setAccountRef(e.target.value)}
              placeholder={isCard ? '4242 •••• •••• 4242' : countryCfg.phonePlaceholder}
              className="w-full min-h-[46px] bg-zinc-900 border border-zinc-800 rounded-xl px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          {successMsg && (
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-3.5 py-2.5 text-xs text-emerald-300 flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {successMsg}
            </div>
          )}

          <button
            type="submit"
            className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2"
          >
            Pay {formatMoneyFromUgx(selectedPkg.ugx, currentUser.country)} ({selectedPkg.coins.toLocaleString()} Coins)
          </button>

          <p className="text-[11px] text-center text-zinc-500 flex items-center justify-center gap-1">
            <Lock className="h-3 w-3" />
            Demo payment · Instant coin top-up for Live Gifts only
          </p>
        </form>
      </div>
    </div>
  );
};
