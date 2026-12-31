import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Receipt,
  RefreshCw,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { COIN_PACKAGES, getGifterLevel } from '../data/seedData';
import { formatMoneyFromUgx, getCountryConfig, getCountryFlag } from '../lib/currency';
import { CoinPackage, PaymentReceipt, User } from '../types';
import { FlutterwavePaymentResult } from './FlutterwavePaymentForm';

interface WalletModalProps {
  currentUser: User;
  walletLoading?: boolean;
  walletError?: string | null;
  onRefreshWallet?: () => Promise<void> | void;
  paymentReceipts?: PaymentReceipt[];
  onClose: () => void;
  onBuyCoins?: (
    pkg: CoinPackage,
    method: string,
    accountRef: string
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onPaymentReceiptConfirmed?: (res: FlutterwavePaymentResult) => void;
}

export const WalletModal: React.FC<WalletModalProps> = ({
  currentUser,
  walletLoading = false,
  walletError = null,
  onRefreshWallet,
  paymentReceipts = [],
  onClose,
}) => {
  const onRefreshWalletRef = useRef(onRefreshWallet);
  onRefreshWalletRef.current = onRefreshWallet;

  useEffect(() => {
    void onRefreshWalletRef.current?.();
  }, []);
  const countryCfg = getCountryConfig(currentUser.country);
  const flag = getCountryFlag(currentUser.country);
  const [tab, setTab] = useState<'buy' | 'history'>('buy');
  const [selectedPkg, setSelectedPkg] = useState<CoinPackage | null>(COIN_PACKAGES[1] || null);
  const gifterInfo = getGifterLevel(currentUser.totalCoinsGifted || 0);

  const myReceipts = paymentReceipts.filter(
    (r) => r.payerId === currentUser.id || r.recipientId === currentUser.id
  );
  const realBalanceUgx = currentUser.realEarningsUgx || 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end lg:items-center justify-center lg:p-6">
      <div className="w-full max-w-md bg-zinc-950 border-t lg:border border-zinc-800 rounded-t-3xl lg:rounded-3xl p-5 max-h-[90dvh] overflow-y-auto space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-extrabold text-white">
              SPARK Wallet ({flag} {countryCfg.country})
            </h2>
            <p className="text-xs text-zinc-400">
              Coins are ONLY for Live Gifts — BUSINESS &amp; Chat are free.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wallet"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Balance Cards */}

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl bg-gradient-to-br from-[#8000FF] to-[#4C1D95] p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1">
              <p className="text-[11px] text-purple-200 font-medium">Coin Balance</p>
              <div className="flex items-center gap-1.5">
                {onRefreshWallet && (
                  <button
                    type="button"
                    onClick={() => void onRefreshWallet()}
                    aria-label="Refresh coin balance"
                    className="text-purple-200 hover:text-white"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${walletLoading ? 'animate-spin' : ''}`} />
                  </button>
                )}
                <Coins className="h-4 w-4 text-amber-300" />
              </div>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-1.5">
              <p className="font-mono text-2xl font-extrabold text-white tabular-nums">
                {walletLoading
                  ? '...'
                  : `${(walletError ? 0 : (currentUser.coins ?? 0)).toLocaleString()} Coins`}
              </p>
              {walletError && !walletLoading && onRefreshWallet && (
                <button
                  type="button"
                  onClick={() => void onRefreshWallet()}
                  className="px-2 py-0.5 rounded-md bg-white/20 hover:bg-white/30 text-[10px] font-bold text-white shrink-0"
                >
                  Retry
                </button>
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-zinc-400 font-medium">Earnings (Received)</p>
              <Wallet className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="font-mono text-xl font-extrabold text-emerald-400 mt-1.5 tabular-nums truncate">
              {walletLoading
                ? '...'
                : `${(walletError ? 0 : (currentUser.earnedCoins ?? 0)).toLocaleString()} Coins`}
            </p>
            <p className="font-mono text-[10px] text-zinc-400 tabular-nums">
              {formatMoneyFromUgx(realBalanceUgx, currentUser.country)}
            </p>
          </div>
        </div>

        {/* Gifter Level Progress Card */}
        <div className="rounded-2xl bg-zinc-900/90 border border-zinc-800 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-0.5 rounded-full bg-gradient-to-r ${gifterInfo.badgeColor} text-xs font-extrabold text-white`}
              >
                Lv.{gifterInfo.level}
              </span>
              <span className="text-xs font-bold text-white">Gifter Level</span>
            </div>
            <span className="font-mono text-[11px] text-zinc-300 tabular-nums">
              {(currentUser.totalCoinsGifted || 0).toLocaleString()}
              {gifterInfo.nextThreshold
                ? ` / ${gifterInfo.nextThreshold.toLocaleString()} coins`
                : ' coins (MAX)'}
            </span>
          </div>
          <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
            <div
              className={`h-full rounded-full bg-gradient-to-r ${gifterInfo.badgeColor} transition-all duration-300`}
              style={{ width: `${gifterInfo.progressPct}%` }}
            />
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800">
          <button
            type="button"
            onClick={() => setTab('buy')}
            className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
              tab === 'buy' ? 'bg-[#8000FF] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Recharge
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
              tab === 'history' ? 'bg-[#8000FF] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Receipt className="h-3.5 w-3.5" />
            Receipts ({myReceipts.length})
          </button>
        </div>

        {tab === 'buy' ? (
          <div className="space-y-4">
            {/* Coin Packages */}
            <div>
              <p className="text-xs font-semibold text-zinc-400 mb-2">
                Select Coin Package ({countryCfg.currency})
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                {COIN_PACKAGES.map((pkg) => {
                  const active = selectedPkg?.id === pkg.id;
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => setSelectedPkg(pkg)}
                      className={`p-3 rounded-2xl border text-left transition-all ${
                        active
                          ? 'border-[#8000FF] bg-[#8000FF]/15'
                          : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-base font-extrabold text-white tabular-nums">
                          {pkg.coins.toLocaleString()}
                        </span>
                        <Coins className="h-4 w-4 text-amber-400" />
                      </div>
                      <p className="font-mono text-xs text-zinc-300 mt-1 tabular-nums">
                        {formatMoneyFromUgx(pkg.ugx, currentUser.country)}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 p-4 text-center space-y-1.5">
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
                Coming Soon
              </span>
              <p className="text-sm font-bold text-white">
                {selectedPkg
                  ? `${selectedPkg.coins.toLocaleString()} Spark Coins · ${formatMoneyFromUgx(
                      selectedPkg.ugx,
                      currentUser.country
                    )}`
                  : 'Coin Recharge'}
              </p>
              <p className="text-xs text-zinc-300">
                Your coin balance and Earnings are synced automatically.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {myReceipts.length === 0 ? (
              <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-8 text-center space-y-1.5">
                <Receipt className="h-7 w-7 text-zinc-500 mx-auto" />
                <p className="text-sm font-semibold text-white">No real transactions yet</p>
                <p className="text-xs text-zinc-400">
                  Your payment receipts for Coins, Live Gifts, and Boosts will appear here.
                </p>
              </div>
            ) : (
              myReceipts.map((rcpt) => {
                const isIncoming = rcpt.recipientId === currentUser.id && rcpt.payerId !== currentUser.id;
                return (
                  <div
                    key={rcpt.id}
                    className="rounded-2xl bg-zinc-900/75 border border-zinc-800 p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white flex items-center gap-1.5 truncate">
                        {rcpt.status === 'successful' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                        )}
                        {rcpt.targetLabel || rcpt.purpose}
                      </span>
                      <span
                        className={`font-mono text-xs font-extrabold tabular-nums shrink-0 ${
                          rcpt.status === 'successful'
                            ? isIncoming
                              ? 'text-emerald-400'
                              : 'text-white'
                            : 'text-zinc-500'
                        }`}
                      >
                        {isIncoming ? '+' : ''}
                        {(rcpt.amountLocal ?? 0).toLocaleString()} {rcpt.currency}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>{rcpt.method} · {rcpt.status}</span>
                      <span className="font-mono text-[10px] truncate max-w-[160px]">
                        {rcpt.txRef}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};
