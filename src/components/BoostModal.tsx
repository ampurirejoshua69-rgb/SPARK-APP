import React, { useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Megaphone,
  Rocket,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import { BOOST_PACKAGES } from '../data/seedData';
import { formatMoneyFromUgx, getCountryConfig, getCountryFlag } from '../lib/currency';
import { BoostPackage, PaymentReceipt, User, VideoPost } from '../types';
import {
  FlutterwavePaymentForm,
  FlutterwavePaymentResult,
} from './FlutterwavePaymentForm';

interface BoostModalProps {
  video: VideoPost;
  currentUser: User;
  onClose: () => void;
  onActivateBoost?: (
    videoId: string,
    pkg: BoostPackage,
    method: string,
    accountRef: string
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onPaymentReceiptConfirmed?: (res: FlutterwavePaymentResult) => void;
}

export const BoostModal: React.FC<BoostModalProps> = ({
  video,
  currentUser,
  onClose,
  onPaymentReceiptConfirmed,
}) => {
  const countryCfg = getCountryConfig(currentUser.country);
  const flag = getCountryFlag(currentUser.country);

  const [boostType, setBoostType] = useState<'video' | 'business' | 'sponsored'>('video');
  const [selectedPkg, setSelectedPkg] = useState<BoostPackage>(BOOST_PACKAGES[0]);
  const [boostActive, setBoostActive] = useState<boolean>(!!video.isBoosted);
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end lg:items-center justify-center lg:p-6">
      <div className="w-full max-w-md bg-zinc-950 border-t lg:border border-zinc-800 rounded-t-3xl lg:rounded-3xl p-5 max-h-[90dvh] overflow-y-auto space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-11 w-11 rounded-2xl bg-[#FF8A00]/20 border border-[#FF8A00]/45 flex items-center justify-center shrink-0">
              <Rocket className="h-5 w-5 text-[#FF8A00]" />
            </div>
            <div>
              <h2 className="font-display text-base font-extrabold text-white leading-snug">
                Boost Promotion ({flag} {countryCfg.country})
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                Promote your video, BUSINESS profile, or sponsored campaign to the For You page.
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
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-5 text-center space-y-3.5">
            <div className="h-12 w-12 rounded-2xl bg-[#FF8A00]/20 border border-[#FF8A00]/40 flex items-center justify-center mx-auto">
              <CheckCircle2 className="h-7 w-7 text-[#FF8A00]" />
            </div>
            <div>
              <p className="font-display text-lg font-extrabold text-white">
                Boost Active
              </p>
              <p className="text-xs text-zinc-300 mt-1">
                Promoted on the SPARK For You feed ({selectedPkg.label}) with the Boosted badge.
              </p>
            </div>

            {receipt && (
              <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-left text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-zinc-400">Receipt Ref</span>
                  <span className="font-mono text-[11px] text-white">{receipt.txRef}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Paid</span>
                  <span className="font-mono font-bold text-[#FF8A00]">
                    {receipt.amountLocal.toLocaleString()} {receipt.currency} ({receipt.method})
                  </span>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[46px] rounded-xl bg-[#FF8A00] hover:bg-orange-500 text-black font-extrabold text-sm"
            >
              Done
            </button>
          </div>
        ) : (
          <>
            {/* Boost Type Selector */}
            <div>
              <p className="text-xs font-semibold text-zinc-400 mb-2">
                Promotion Type
              </p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'video', label: 'Video Boost', icon: Video },
                    { id: 'business', label: 'BUSINESS', icon: Briefcase },
                    { id: 'sponsored', label: 'Sponsored', icon: Megaphone },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = boostType === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setBoostType(t.id)}
                      className={`min-h-[42px] px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                        active
                          ? 'border-[#FF8A00] bg-[#FF8A00]/20 text-white'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 text-[#FF8A00]" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Boost Packages */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-zinc-400">
                Choose Boost Duration ({countryCfg.currency})
              </p>
              <div className="space-y-2">
                {BOOST_PACKAGES.map((pkg) => {
                  const active = selectedPkg.id === pkg.id;
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => setSelectedPkg(pkg)}
                      className={`w-full p-3 rounded-2xl border flex items-center justify-between text-left transition-all ${
                        active
                          ? 'border-[#FF8A00] bg-[#FF8A00]/15'
                          : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-bold text-white flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-[#FF8A00]" />
                          {pkg.label}
                        </p>
                        <p className="text-xs text-zinc-400 mt-0.5">{pkg.reachLabel}</p>
                      </div>
                      <span className="font-mono text-sm font-extrabold text-[#FF8A00] tabular-nums">
                        {formatMoneyFromUgx(pkg.ugx, currentUser.country)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Real Flutterwave Checkout */}
            <FlutterwavePaymentForm
              key={`${selectedPkg.id}-${boostType}`}
              purpose="boost"
              country={currentUser.country}
              amountUgx={selectedPkg.ugx}
              targetLabel={`${selectedPkg.label} · ${boostType === 'business' ? 'BUSINESS Promotion' : boostType === 'sponsored' ? 'Sponsored Content' : 'Video Boost'}`}
              targetId={video.id}
              packageId={selectedPkg.id}
              boostType={boostType}
              accentColor="orange"
              onResult={(res) => {
                onPaymentReceiptConfirmed?.(res);
                if (res.ok) {
                  setReceipt(res.receipt);
                  setBoostActive(true);
                }
              }}
              onCancel={onClose}
            />
          </>
        )}
      </div>
    </div>
  );
};
