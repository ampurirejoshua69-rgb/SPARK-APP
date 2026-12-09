import React from 'react';
import { Coins, Gem, Radio, ShieldCheck, X } from 'lucide-react';
import { UGX_PER_COIN } from '../data/seedData';
import { formatMoneyFromUgx } from '../lib/currency';
import { CoinPurchase, CountryCode, GiftTransaction, LiveStream } from '../types';

interface AdminDashboardModalProps {
  country: CountryCode;
  giftTransactions: GiftTransaction[];
  coinPurchases: CoinPurchase[];
  liveStreams: LiveStream[];
  onClose: () => void;
}

export const AdminDashboardModal: React.FC<AdminDashboardModalProps> = ({
  country,
  giftTransactions,
  coinPurchases,
  liveStreams,
  onClose,
}) => {
  const totalSparkCoins = giftTransactions.reduce((sum, tx) => sum + tx.sparkCoins, 0);
  const totalSparkUgx = totalSparkCoins * UGX_PER_COIN;

  const totalCreatorDiamonds = giftTransactions.reduce(
    (sum, tx) => sum + tx.creatorDiamonds,
    0
  );
  const totalCreatorUgx = totalCreatorDiamonds * UGX_PER_COIN;

  const totalCoinSalesUgx = coinPurchases.reduce((sum, p) => sum + p.ugx, 0);
  const activeLivesCount = liveStreams.filter((l) => l.isLive).length;

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center lg:p-6">
      <div className="h-full w-full lg:max-w-3xl lg:max-h-[90dvh] bg-zinc-950 lg:border lg:border-zinc-800 lg:rounded-3xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-900 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#7C3AED]/20 border border-[#7C3AED]/40 flex items-center justify-center">
              <ShieldCheck className="h-5 w-5 text-[#A78BFA]" />
            </div>
            <div>
              <h2 className="font-display text-lg font-extrabold text-white">
                SPARK Admin Dashboard
              </h2>
              <p className="text-xs text-zinc-400">
                Platform 50% Live Gift Revenue &amp; Settlement Ledger
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Primary KPI Highlight: Total Spark Earnings (50% from all lives) */}
          <div className="rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#5B21B6] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-purple-200">
                Total SPARK Earnings (50% from all Lives)
              </p>
              <p className="font-mono text-3xl font-extrabold text-white mt-1 tabular-nums">
                {formatMoneyFromUgx(totalSparkUgx, country)}
              </p>
              <p className="font-mono text-xs text-purple-200 mt-1 tabular-nums">
                {totalSparkCoins.toLocaleString()} Coins retained across {giftTransactions.length} live gifts
              </p>
            </div>
            <div className="px-4 py-3 rounded-xl bg-black/25 border border-white/15">
              <p className="text-[11px] text-purple-200">BUSINESS &amp; Chat Fee</p>
              <p className="font-mono text-lg font-bold text-white tabular-nums">
                {formatMoneyFromUgx(0, country)} (Free)
              </p>
            </div>
          </div>

          {/* Secondary Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-4">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Creator Payouts (50%)</span>
                <Gem className="h-4 w-4 text-sky-400" />
              </div>
              <p className="font-mono text-xl font-bold text-white mt-1.5 tabular-nums">
                {totalCreatorDiamonds.toLocaleString()} Diamonds
              </p>
              <p className="font-mono text-xs text-emerald-400 mt-0.5 tabular-nums">
                {formatMoneyFromUgx(totalCreatorUgx, country)}
              </p>
            </div>

            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-4">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Coin Top-Ups Volume</span>
                <Coins className="h-4 w-4 text-amber-400" />
              </div>
              <p className="font-mono text-xl font-bold text-white mt-1.5 tabular-nums">
                {formatMoneyFromUgx(totalCoinSalesUgx, country)}
              </p>
              <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                {coinPurchases.length} purchases
              </p>
            </div>

            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-4">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Active Live Rooms</span>
                <Radio className="h-4 w-4 text-red-500" />
              </div>
              <p className="font-mono text-xl font-bold text-white mt-1.5 tabular-nums">
                {activeLivesCount}
              </p>
              <p className="text-xs text-zinc-400 mt-0.5">
                Live gifting enabled
              </p>
            </div>
          </div>

          {/* Gift Revenue Split Ledger */}
          <div className="space-y-3">
            <h3 className="font-display text-sm font-bold text-white">
              Live Gift 50/50 Split Ledger
            </h3>
            <div className="rounded-2xl border border-zinc-800 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-900 text-zinc-400 border-b border-zinc-800">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Gift</th>
                    <th className="py-3 px-4 font-semibold">Sender → Creator</th>
                    <th className="py-3 px-4 font-semibold text-right">Total Coins</th>
                    <th className="py-3 px-4 font-semibold text-right">Creator (50%)</th>
                    <th className="py-3 px-4 font-semibold text-right">SPARK (50%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-900">
                  {giftTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-zinc-900/50">
                      <td className="py-3 px-4 whitespace-nowrap font-medium text-white">
                        {tx.giftEmoji} {tx.giftName}
                      </td>
                      <td className="py-3 px-4 text-zinc-300">
                        {tx.senderName} → <span className="text-white font-semibold">{tx.creatorName}</span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-amber-400 tabular-nums">
                        {tx.totalCoins.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-sky-400 tabular-nums">
                        {tx.creatorDiamonds.toLocaleString()} 💎
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[#A78BFA] font-bold tabular-nums">
                        {tx.sparkCoins.toLocaleString()} ({formatMoneyFromUgx(tx.ugxSpark, country)})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
