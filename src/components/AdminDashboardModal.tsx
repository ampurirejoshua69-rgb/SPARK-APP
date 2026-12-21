import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  BarChart3,
  Briefcase,
  Check,
  CheckCircle2,
  Coins,
  Eye,
  EyeOff,
  Film,
  Gem,
  LogOut,
  Play,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { UGX_PER_COIN } from '../data/seedData';
import { formatMoneyFromUgx, getCountryFlag } from '../lib/currency';
import { api } from '../lib/realtime';
import { getFilterClassName } from '../lib/soundPlayer';
import {
  BusinessEnquiry,
  CashOutRecord,
  CoinPurchase,
  CountryCode,
  GiftTransaction,
  LiveStream,
  PaymentReceipt,
  ReportItem,
  User,
  VideoPost,
} from '../types';

type AdminSection = 'analytics' | 'users' | 'businesses' | 'videos' | 'cashouts' | 'money' | 'reports';

interface AdminAnalyticsSummary {
  dau: number;
  wau: number;
  mau: number;
  totalWatchTimeSec: number;
  avgWatchTimeSec: number;
  completionRatePct: number;
  totalLikes: number;
  totalShares: number;
  totalComments: number;
  totalFollows: number;
  creatorRetentionPct: number;
  businessVisits: number;
  totalEnquiries: number;
  completedJobs: number;
  uploadSuccessCount: number;
  uploadFailCount: number;
  uploadSuccessRatePct: number;
  playbackSuccessCount: number;
  playbackFailCount: number;
  playbackSuccessRatePct: number;
  crashCount: number;
  crashRatePct: number;
  totalRealRevenueUgx: number;
  totalFlutterwaveFeesUgx: number;
  totalNetRevenueUgx: number;
  successfulTransactionsCount: number;
}

interface AdminDashboardModalProps {
  adminEmail: string;
  currentUserId: string;
  country: CountryCode;
  users: User[];
  videos: VideoPost[];
  cashOuts: CashOutRecord[];
  giftTransactions: GiftTransaction[];
  coinPurchases: CoinPurchase[];
  liveStreams: LiveStream[];
  reports: ReportItem[];
  paymentReceipts?: PaymentReceipt[];
  enquiries?: BusinessEnquiry[];
  onClose: () => void;
  onAdminLogout: () => void;
  onToggleBanUser: (userId: string) => void;
  onToggleVerifyUser?: (userId: string) => void;
  onDeleteUser: (userId: string) => void;
  onToggleHideVideo: (videoId: string) => void;
  onDeleteVideo: (videoId: string) => void;
  onApproveCashOut: (cashOutId: string) => void;
  onRejectCashOut: (cashOutId: string) => void;
  onDeleteReportTarget: (reportId: string) => void;
  onIgnoreReport: (reportId: string) => void;
}

export const AdminDashboardModal: React.FC<AdminDashboardModalProps> = ({
  adminEmail,
  currentUserId,
  country,
  users,
  videos,
  cashOuts,
  giftTransactions,
  coinPurchases,
  liveStreams,
  reports,
  paymentReceipts = [],
  enquiries = [],
  onClose,
  onAdminLogout,
  onToggleBanUser,
  onToggleVerifyUser,
  onDeleteUser,
  onToggleHideVideo,
  onDeleteVideo,
  onApproveCashOut,
  onRejectCashOut,
  onDeleteReportTarget,
  onIgnoreReport,
}) => {
  const [section, setSection] = useState<AdminSection>('analytics');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [confirmDeleteVideoId, setConfirmDeleteVideoId] = useState<string | null>(null);
  const [adminToast, setAdminToast] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<AdminAnalyticsSummary | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  const loadAnalytics = async () => {
    setAnalyticsLoading(true);
    try {
      const data = await api.get<AdminAnalyticsSummary>('/api/admin/analytics');
      setAnalytics(data);
    } catch {
      // Ignore transient error
    } finally {
      setAnalyticsLoading(false);
    }
  };

  useEffect(() => {
    void loadAnalytics();
  }, []);

  const showToast = (msg: string) => {
    setAdminToast(msg);
    setTimeout(() => setAdminToast(null), 2400);
  };

  const businessListings = users.filter(
    (u) =>
      Boolean(u.businessDescription?.trim()) ||
      (u.services?.length || 0) > 0 ||
      u.role === 'creator'
  );
  const successfulReceipts = paymentReceipts.filter((r) => r.status === 'successful');
  const totalRealRevenueUgx =
    analytics?.totalRealRevenueUgx ??
    successfulReceipts.reduce((s, r) => s + (r.ugxAmount || 0), 0);

  // Metrics for 4 Top KPI Boxes
  const totalUsersCount = users.length;
  const bannedUsersCount = users.filter((u) => u.isBanned).length;

  const totalVideosCount = videos.length;
  const hiddenVideosCount = videos.filter((v) => v.isHidden).length;

  const totalDiamondsBought = coinPurchases.reduce((sum, p) => sum + p.coins, 0);
  const totalCoinSalesUgx = coinPurchases.reduce((sum, p) => sum + p.ugx, 0);

  const totalSparkCoins = giftTransactions.reduce((sum, tx) => sum + tx.sparkCoins, 0);
  const totalSparkUgx = totalSparkCoins * UGX_PER_COIN;

  const totalCreatorDiamonds = giftTransactions.reduce(
    (sum, tx) => sum + tx.creatorDiamonds,
    0
  );
  const totalCreatorUgx = totalCreatorDiamonds * UGX_PER_COIN;

  const pendingCashOutsCount = cashOuts.filter((c) => c.status === 'Pending').length;
  const activeLivesCount = liveStreams.filter((l) => l.isLive).length;

  const getUserAvailableBalanceUgx = (user: User) => {
    const earnedUgx = user.diamonds * UGX_PER_COIN;
    const deductedUgx = cashOuts
      .filter((c) => c.userId === user.id && c.status !== 'Rejected')
      .reduce((sum, c) => sum + c.ugx, 0);
    return Math.max(0, earnedUgx - deductedUgx);
  };

  const selectedUser = selectedUserId
    ? users.find((u) => u.id === selectedUserId) || null
    : null;
  const selectedUserVideos = selectedUser
    ? videos.filter((v) => v.creatorId === selectedUser.id)
    : [];

  return (
    <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center lg:p-6">
      <div className="h-full w-full lg:max-w-5xl lg:max-h-[92dvh] bg-zinc-950 lg:border lg:border-zinc-800 lg:rounded-3xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-900 flex items-center justify-between gap-3 shrink-0 bg-zinc-950">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-[#7C3AED]/20 border border-[#7C3AED]/40 flex items-center justify-center shrink-0">
              <ShieldCheck className="h-5 w-5 text-[#A78BFA]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-extrabold text-white truncate">
                SPARK Admin Dashboard
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                Signed in as {adminEmail} · {activeLivesCount} Live now
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onAdminLogout}
              className="min-h-[38px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-red-500/40 text-xs font-semibold text-zinc-300 flex items-center gap-1.5"
            >
              <LogOut className="h-3.5 w-3.5 text-red-400" />
              <span className="hidden sm:inline">Admin Logout</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close admin dashboard"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-zinc-900 text-zinc-400 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Toast Banner */}
        {adminToast && (
          <div className="mx-5 mt-3 px-4 py-2.5 rounded-xl bg-[#7C3AED] text-white text-xs font-semibold flex items-center gap-2 shrink-0">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{adminToast}</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* ADMIN HOME SCREEN: 4 Big Boxes on Top */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {/* Box 1: Total Users */}
            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-zinc-400">
                <span>Total Users</span>
                <Users className="h-4 w-4 text-[#A78BFA]" />
              </div>
              <p className="font-mono text-3xl font-extrabold text-white tabular-nums">
                {totalUsersCount.toLocaleString()}
              </p>
              <p className="text-[11px] text-zinc-400 tabular-nums">
                {bannedUsersCount > 0 ? `${bannedUsersCount} banned` : 'All accounts active'}
              </p>
            </div>

            {/* Box 2: Total Videos */}
            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-zinc-400">
                <span>Total Videos</span>
                <Film className="h-4 w-4 text-emerald-400" />
              </div>
              <p className="font-mono text-3xl font-extrabold text-white tabular-nums">
                {totalVideosCount.toLocaleString()}
              </p>
              <p className="text-[11px] text-zinc-400 tabular-nums">
                {hiddenVideosCount > 0 ? `${hiddenVideosCount} hidden` : 'All videos live'}
              </p>
            </div>

            {/* Box 3: Total Diamonds Bought */}
            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-zinc-400">
                <span>Total Diamonds Bought</span>
                <Gem className="h-4 w-4 text-sky-400" />
              </div>
              <p className="font-mono text-3xl font-extrabold text-white tabular-nums">
                {totalDiamondsBought.toLocaleString()}
              </p>
              <p className="text-[11px] text-sky-300 font-mono tabular-nums">
                {formatMoneyFromUgx(totalCoinSalesUgx, country)} ({coinPurchases.length} orders)
              </p>
            </div>

            {/* Box 4: Total Money Earned by SPARK (SPARK 50%) */}
            <div className="rounded-2xl bg-gradient-to-br from-[#7C3AED] to-[#5B21B6] p-4 space-y-1.5 shadow-lg shadow-[#7C3AED]/20">
              <div className="flex items-center justify-between text-xs font-semibold text-purple-100">
                <span>Total Money Earned (SPARK 50%)</span>
                <Coins className="h-4 w-4 text-amber-300" />
              </div>
              <p className="font-mono text-2xl sm:text-3xl font-extrabold text-white tabular-nums">
                {formatMoneyFromUgx(totalSparkUgx, country)}
              </p>
              <p className="text-[11px] text-purple-200 font-mono tabular-nums">
                {totalSparkCoins.toLocaleString()} Coins retained
              </p>
            </div>
          </div>

          {/* Section Switcher Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 border-b border-zinc-900">
            {(
              [
                { id: 'analytics', label: 'Analytics' },
                { id: 'users', label: 'Users', count: totalUsersCount },
                { id: 'businesses', label: 'Businesses', count: businessListings.length },
                { id: 'videos', label: 'Videos', count: totalVideosCount },
                {
                  id: 'cashouts',
                  label: 'Cash Out Requests',
                  count: pendingCashOutsCount,
                  highlight: pendingCashOutsCount > 0,
                },
                { id: 'money', label: 'Payments & Money', count: paymentReceipts.length },
                {
                  id: 'reports',
                  label: 'Reports',
                  count: reports.length,
                  highlight: reports.length > 0,
                },
              ] as const
            ).map((tab) => {
              const active = section === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSection(tab.id)}
                  className={`min-h-[42px] px-4 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-2 transition-colors ${
                    active
                      ? 'bg-[#7C3AED] text-white'
                      : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                  }`}
                >
                  <span>{tab.label}</span>
                  {'count' in tab && tab.count !== undefined && tab.count > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums ${
                        active
                          ? 'bg-white text-[#7C3AED]'
                          : 'highlight' in tab && tab.highlight
                          ? 'bg-amber-500 text-black'
                          : 'bg-zinc-800 text-zinc-300'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* ANALYTICS SECTION */}
          {section === 'analytics' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-[#FF8A00]" />
                    Platform Analytics (Zero Fake Numbers)
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Computed from real database events, unique views, enquiries, and payment receipts.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadAnalytics()}
                  disabled={analyticsLoading}
                  className="min-h-[36px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-[#7C3AED] text-xs font-semibold text-zinc-200 flex items-center gap-1.5"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${analyticsLoading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
                  <p className="text-[11px] text-zinc-400">DAU / WAU / MAU</p>
                  <p className="font-mono text-lg font-extrabold text-white mt-1 tabular-nums">
                    {analytics ? `${analytics.dau} / ${analytics.wau} / ${analytics.mau}` : '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
                  <p className="text-[11px] text-zinc-400">Watch Time / Avg</p>
                  <p className="font-mono text-lg font-extrabold text-white mt-1 tabular-nums">
                    {analytics ? `${analytics.totalWatchTimeSec}s · ${analytics.avgWatchTimeSec}s` : '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
                  <p className="text-[11px] text-zinc-400">Completion Rate</p>
                  <p className="font-mono text-lg font-extrabold text-emerald-400 mt-1 tabular-nums">
                    {analytics ? `${analytics.completionRatePct}%` : '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
                  <p className="text-[11px] text-zinc-400">Creator Retention</p>
                  <p className="font-mono text-lg font-extrabold text-[#C4B5FD] mt-1 tabular-nums">
                    {analytics ? `${analytics.creatorRetentionPct}%` : '—'}
                  </p>
                </div>

                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
                  <p className="text-[11px] text-zinc-400">Likes / Comments / Shares</p>
                  <p className="font-mono text-sm font-extrabold text-white mt-1 tabular-nums">
                    {analytics
                      ? `${analytics.totalLikes} · ${analytics.totalComments} · ${analytics.totalShares}`
                      : '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
                  <p className="text-[11px] text-zinc-400">Follows / Biz Visits</p>
                  <p className="font-mono text-sm font-extrabold text-white mt-1 tabular-nums">
                    {analytics ? `${analytics.totalFollows} follows · ${analytics.businessVisits} visits` : '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
                  <p className="text-[11px] text-zinc-400">Enquiries / Completed Jobs</p>
                  <p className="font-mono text-sm font-extrabold text-[#FF8A00] mt-1 tabular-nums">
                    {analytics ? `${analytics.totalEnquiries} / ${analytics.completedJobs}` : '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
                  <p className="text-[11px] text-zinc-400">Total REAL Revenue</p>
                  <p className="font-mono text-base font-extrabold text-emerald-400 mt-1 tabular-nums">
                    {formatMoneyFromUgx(totalRealRevenueUgx, country)}
                  </p>
                </div>

                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
                  <p className="text-[11px] text-zinc-400">Upload Success</p>
                  <p className="font-mono text-lg font-extrabold text-emerald-400 mt-1 tabular-nums">
                    {analytics ? `${analytics.uploadSuccessRatePct}% (${analytics.uploadSuccessCount})` : '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
                  <p className="text-[11px] text-zinc-400">Playback Success</p>
                  <p className="font-mono text-lg font-extrabold text-emerald-400 mt-1 tabular-nums">
                    {analytics ? `${analytics.playbackSuccessRatePct}% (${analytics.playbackSuccessCount})` : '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
                  <p className="text-[11px] text-zinc-400">Crash Rate</p>
                  <p className="font-mono text-lg font-extrabold text-white mt-1 tabular-nums">
                    {analytics ? `${analytics.crashRatePct}% (${analytics.crashCount})` : '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5">
                  <p className="text-[11px] text-zinc-400">Payment Net / Fees</p>
                  <p className="font-mono text-xs font-bold text-zinc-200 mt-1 tabular-nums">
                    {analytics
                      ? `${formatMoneyFromUgx(analytics.totalNetRevenueUgx, country)} net (${formatMoneyFromUgx(analytics.totalFlutterwaveFeesUgx, country)} fee)`
                      : '—'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* BUSINESS LISTINGS SECTION */}
          {section === 'businesses' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {businessListings.map((biz) => (
                  <div
                    key={biz.id}
                    className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={biz.avatar}
                          alt={biz.name}
                          className="h-10 w-10 rounded-full object-cover border border-zinc-700 shrink-0"
                          referrerPolicy="no-referrer"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">
                            {biz.name} {getCountryFlag(biz.country)}
                          </p>
                          <p className="text-xs text-zinc-400 truncate">
                            {biz.handle} · {biz.businessLocation || biz.country}
                          </p>
                        </div>
                      </div>
                      {onToggleVerifyUser && (
                        <button
                          type="button"
                          onClick={() => {
                            onToggleVerifyUser(biz.id);
                            showToast(
                              biz.isVerified
                                ? `Removed verified badge from ${biz.name}.`
                                : `${biz.name} is now verified.`
                            );
                          }}
                          className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-bold flex items-center gap-1 shrink-0 ${
                            biz.isVerified
                              ? 'bg-sky-500/20 border border-sky-500/40 text-sky-300'
                              : 'bg-zinc-800 text-zinc-300 hover:bg-[#7C3AED] hover:text-white'
                          }`}
                        >
                          <BadgeCheck className="h-3.5 w-3.5" />
                          {biz.isVerified ? 'Verified' : 'Verify'}
                        </button>
                      )}
                    </div>
                    {biz.businessDescription && (
                      <p className="text-xs text-zinc-300 line-clamp-2">{biz.businessDescription}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
                      <span className="flex items-center gap-1">
                        <Briefcase className="h-3 w-3 text-[#FF8A00]" />
                        {biz.services?.length || 0} services
                      </span>
                      <span>{biz.verifiedJobsCount || 0} verified jobs</span>
                      <span>
                        {enquiries.filter((eq) => eq.creatorId === biz.id).length} enquiries
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* A) USERS SECTION */}
          {section === 'users' && (
            <div className="space-y-4">
              {selectedUser && (
                <div className="rounded-2xl bg-zinc-900/90 border border-[#7C3AED]/50 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={selectedUser.avatar}
                        alt={selectedUser.name}
                        className="h-9 w-9 rounded-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                      <div>
                        <h3 className="text-sm font-bold text-white">
                          Videos by {selectedUser.name} ({selectedUserVideos.length})
                        </h3>
                        <p className="text-xs text-zinc-400">{selectedUser.handle}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedUserId(null)}
                      className="px-3 py-1.5 rounded-lg bg-zinc-800 text-xs font-semibold text-zinc-200 hover:text-white"
                    >
                      Close Videos
                    </button>
                  </div>

                  {selectedUserVideos.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-4 text-center">
                      This user has not posted any videos yet.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {selectedUserVideos.map((vid) => (
                        <div
                          key={vid.id}
                          className="rounded-xl bg-zinc-950 border border-zinc-800 p-2.5 flex items-center gap-3"
                        >
                          <div className="w-12 aspect-[9/16] rounded-lg overflow-hidden bg-black shrink-0 relative">
                            {vid.coverUrl ? (
                              <img
                                src={vid.coverUrl}
                                alt={vid.title}
                                loading="lazy"
                                decoding="async"
                                className={`h-full w-full object-cover ${getFilterClassName(vid.filterId)}`}
                                referrerPolicy="no-referrer"
                              />
                            ) : vid.isVideoFile ? (
                              <video
                                src={vid.mediaUrl}
                                muted
                                playsInline
                                preload="none"
                                className={`h-full w-full object-cover ${getFilterClassName(vid.filterId)}`}
                              />
                            ) : (
                              <img
                                src={vid.mediaUrl}
                                alt={vid.title}
                                loading="lazy"
                                decoding="async"
                                className={`h-full w-full object-cover ${getFilterClassName(vid.filterId)}`}
                                referrerPolicy="no-referrer"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-xs font-bold text-white truncate">{vid.title}</p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              {vid.category} · {vid.likesCount} likes
                            </p>
                            <div className="flex items-center gap-1.5 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  onToggleHideVideo(vid.id);
                                  showToast(vid.isHidden ? 'Video is now visible.' : 'Video hidden from feed.');
                                }}
                                className="px-2 py-1 rounded bg-zinc-800 text-[10px] font-semibold text-zinc-200"
                              >
                                {vid.isHidden ? 'Unhide' : 'Hide'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteVideo(vid.id);
                                  showToast('Video deleted.');
                                }}
                                className="px-2 py-1 rounded bg-red-500/15 text-[10px] font-semibold text-red-300"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2.5">
                {users.map((u) => {
                  const userVideosCount = videos.filter((v) => v.creatorId === u.id).length;
                  const balanceUgx = getUserAvailableBalanceUgx(u);
                  const isSelf = u.id === currentUserId;
                  const isSelected = selectedUserId === u.id;

                  return (
                    <div
                      key={u.id}
                      className={`rounded-2xl border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
                        u.isBanned
                          ? 'bg-red-950/20 border-red-900/50'
                          : isSelected
                          ? 'bg-zinc-900 border-[#7C3AED]'
                          : 'bg-zinc-900/60 border-zinc-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedUserId((curr) => (curr === u.id ? null : u.id))
                        }
                        className="flex items-center gap-3.5 text-left flex-1 min-w-0"
                      >
                        <img
                          src={u.avatar}
                          alt={u.name}
                          className="h-12 w-12 rounded-full object-cover border border-zinc-700 shrink-0"
                          referrerPolicy="no-referrer"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-white truncate">{u.name}</p>
                            <span className="text-xs text-zinc-400">{u.handle}</span>
                            {isSelf && (
                              <span className="px-2 py-0.5 rounded bg-[#7C3AED]/20 text-[10px] font-semibold text-[#C4B5FD]">
                                Active Session
                              </span>
                            )}
                            {u.isBanned && (
                              <span className="px-2 py-0.5 rounded bg-red-500/20 border border-red-500/40 text-[10px] font-bold text-red-300">
                                BANNED
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs text-zinc-300">
                            <span>Country: <strong className="text-white">{u.country}</strong></span>
                            <span className="font-mono text-sky-300">
                              💎 {u.diamonds.toLocaleString()} Diamonds
                            </span>
                            <span className="font-mono text-emerald-400">
                              Balance: {formatMoneyFromUgx(balanceUgx, u.country)}
                            </span>
                            <span className="text-[#C4B5FD] underline">
                              {userVideosCount} Videos (Tap to view)
                            </span>
                          </div>
                        </div>
                      </button>

                      {/* Action Buttons */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedUserId((curr) => (curr === u.id ? null : u.id))
                          }
                          className="min-h-[38px] px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-white flex items-center gap-1.5"
                        >
                          <Play className="h-3.5 w-3.5 text-[#A78BFA]" />
                          Videos ({userVideosCount})
                        </button>

                        {onToggleVerifyUser && (
                          <button
                            type="button"
                            onClick={() => {
                              onToggleVerifyUser(u.id);
                              showToast(
                                u.isVerified ? `${u.name} verification removed.` : `${u.name} verified!`
                              );
                            }}
                            className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 ${
                              u.isVerified
                                ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                                : 'bg-zinc-800 border-zinc-700 text-zinc-200 hover:border-sky-500/40'
                            }`}
                          >
                            <BadgeCheck className="h-3.5 w-3.5" />
                            {u.isVerified ? 'Verified' : 'Verify'}
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isSelf}
                          onClick={() => {
                            onToggleBanUser(u.id);
                            showToast(
                              u.isBanned ? `${u.name} has been unbanned.` : `${u.name} has been banned.`
                            );
                          }}
                          className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 ${
                            u.isBanned
                              ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25'
                              : 'bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25'
                          }`}
                        >
                          {u.isBanned ? (
                            <>
                              <UserCheck className="h-3.5 w-3.5" />
                              Unban User
                            </>
                          ) : (
                            <>
                              <Ban className="h-3.5 w-3.5" />
                              Ban User
                            </>
                          )}
                        </button>

                        {confirmDeleteUserId === u.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteUser(u.id);
                                setConfirmDeleteUserId(null);
                                if (selectedUserId === u.id) setSelectedUserId(null);
                                showToast(`${u.name} deleted.`);
                              }}
                              className="min-h-[38px] px-3 rounded-xl bg-red-600 text-white text-xs font-bold"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUserId(null)}
                              className="min-h-[38px] px-2.5 rounded-xl bg-zinc-800 text-zinc-300 text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isSelf}
                            onClick={() => setConfirmDeleteUserId(u.id)}
                            className="min-h-[38px] px-3 rounded-xl bg-red-500/15 border border-red-500/30 hover:bg-red-500/25 text-xs font-semibold text-red-300 flex items-center gap-1.5 disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete User
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* B) VIDEOS SECTION */}
          {section === 'videos' && (
            <div className="space-y-3">
              {videos.length === 0 ? (
                <p className="text-xs text-zinc-500 py-10 text-center">No videos posted on SPARK yet.</p>
              ) : (
                videos.map((vid) => {
                  const creator = users.find((u) => u.id === vid.creatorId);
                  return (
                    <div
                      key={vid.id}
                      className={`rounded-2xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        vid.isHidden
                          ? 'bg-zinc-900/30 border-amber-500/30 opacity-80'
                          : 'bg-zinc-900/60 border-zinc-800'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-14 aspect-[9/16] rounded-xl overflow-hidden bg-black shrink-0 relative border border-zinc-800">
                          {vid.coverUrl ? (
                            <img
                              src={vid.coverUrl}
                              alt={vid.title}
                              loading="lazy"
                              decoding="async"
                              className={`h-full w-full object-cover ${getFilterClassName(vid.filterId)}`}
                              referrerPolicy="no-referrer"
                            />
                          ) : vid.isVideoFile ? (
                            <video
                              src={vid.mediaUrl}
                              muted
                              playsInline
                              preload="none"
                              className={`h-full w-full object-cover ${getFilterClassName(vid.filterId)}`}
                            />
                          ) : (
                            <img
                              src={vid.mediaUrl}
                              alt={vid.title}
                              loading="lazy"
                              decoding="async"
                              className={`h-full w-full object-cover ${getFilterClassName(vid.filterId)}`}
                              referrerPolicy="no-referrer"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-white truncate">{vid.title}</p>
                            {vid.isHidden && (
                              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-[10px] font-bold text-amber-300">
                                HIDDEN FROM FEED
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-400 line-clamp-1">{vid.caption}</p>
                          <p className="text-[11px] text-zinc-400">
                            By <strong className="text-white">{creator?.name || 'Creator'}</strong> ({creator?.handle}) · {vid.category} · {vid.likesCount.toLocaleString()} likes
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onToggleHideVideo(vid.id);
                            showToast(
                              vid.isHidden
                                ? `"${vid.title}" is now visible in feeds.`
                                : `"${vid.title}" hidden from feeds.`
                            );
                          }}
                          className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 ${
                            vid.isHidden
                              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                              : 'bg-zinc-800 border-zinc-700 text-zinc-200 hover:text-white'
                          }`}
                        >
                          {vid.isHidden ? (
                            <>
                              <Eye className="h-3.5 w-3.5" />
                              Unhide Video
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-3.5 w-3.5" />
                              Hide Video
                            </>
                          )}
                        </button>

                        {confirmDeleteVideoId === vid.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteVideo(vid.id);
                                setConfirmDeleteVideoId(null);
                                showToast('Video permanently deleted.');
                              }}
                              className="min-h-[38px] px-3 rounded-xl bg-red-600 text-white text-xs font-bold"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteVideoId(null)}
                              className="min-h-[38px] px-2.5 rounded-xl bg-zinc-800 text-zinc-300 text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteVideoId(vid.id)}
                            className="min-h-[38px] px-3 rounded-xl bg-red-500/15 border border-red-500/30 hover:bg-red-500/25 text-xs font-semibold text-red-300 flex items-center gap-1.5"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete Video
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* C) CASH OUT REQUESTS SECTION */}
          {section === 'cashouts' && (
            <div className="space-y-3">
              {cashOuts.length === 0 ? (
                <p className="text-xs text-zinc-500 py-10 text-center">
                  No Cash Out requests yet.
                </p>
              ) : (
                cashOuts.map((req) => {
                  const user = users.find((u) => u.id === req.userId);
                  return (
                    <div
                      key={req.id}
                      className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-white">
                            {user?.name || 'Creator'}
                          </p>
                          <span className="text-xs text-zinc-400">{user?.handle}</span>
                          <span
                            className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                              req.status === 'Successful'
                                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                : req.status === 'Rejected'
                                ? 'bg-red-500/15 text-red-300 border border-red-500/30'
                                : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            }`}
                          >
                            {req.status}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-300">
                          <span className="font-mono font-bold text-white">
                            Amount: {req.amountLocal.toLocaleString()} {req.currency}
                          </span>
                          <span>
                            MoMo Number: <strong className="text-[#C4B5FD]">{req.accountNumber}</strong> ({req.method})
                          </span>
                          <span className="text-zinc-500">{req.date}</span>
                        </div>
                      </div>

                      {req.status === 'Pending' ? (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onApproveCashOut(req.id);
                              showToast(
                                `Approved! ${req.amountLocal.toLocaleString()} ${req.currency} sent to ${req.accountNumber}.`
                              );
                            }}
                            className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5"
                          >
                            <Check className="h-4 w-4" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onRejectCashOut(req.id);
                              showToast(
                                `Rejected! ${req.amountLocal.toLocaleString()} ${req.currency} returned to ${user?.name || 'user'}'s balance.`
                              );
                            }}
                            className="min-h-[40px] px-4 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs font-bold flex items-center gap-1.5"
                          >
                            <XCircle className="h-4 w-4" />
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs font-semibold text-zinc-400 shrink-0">
                          {req.status === 'Successful' ? 'Money Sent ✓' : 'Returned to Balance'}
                        </span>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* D) MONEY / EARNINGS SECTION */}
          {section === 'money' && (
            <div className="space-y-6">
              {/* SPARK 50% vs Creator 50% Earnings Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#5B21B6] p-5">
                  <p className="text-xs font-semibold text-purple-200">
                    SPARK 50% Earnings Total
                  </p>
                  <p className="font-mono text-3xl font-extrabold text-white mt-1.5 tabular-nums">
                    {formatMoneyFromUgx(totalSparkUgx, country)}
                  </p>
                  <p className="font-mono text-xs text-purple-200 mt-1 tabular-nums">
                    {totalSparkCoins.toLocaleString()} Coins retained across {giftTransactions.length} live gifts
                  </p>
                </div>

                <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-5">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Creator 50% Earnings Total</span>
                    <Wallet className="h-4 w-4 text-emerald-400" />
                  </div>
                  <p className="font-mono text-3xl font-extrabold text-emerald-400 mt-1.5 tabular-nums">
                    {formatMoneyFromUgx(totalCreatorUgx, country)}
                  </p>
                  <p className="font-mono text-xs text-zinc-300 mt-1 tabular-nums">
                    {totalCreatorDiamonds.toLocaleString()} Diamonds earned by creators
                  </p>
                </div>
              </div>

              {/* List of All Diamond Purchases */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                    <Gem className="h-4 w-4 text-sky-400" />
                    All Diamond Purchases ({coinPurchases.length})
                  </h3>
                  <span className="font-mono text-xs font-bold text-sky-300 tabular-nums">
                    Total: {totalDiamondsBought.toLocaleString()} Diamonds ({formatMoneyFromUgx(totalCoinSalesUgx, country)})
                  </span>
                </div>

                <div className="rounded-2xl border border-zinc-800 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-zinc-900 text-zinc-400 border-b border-zinc-800">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Buyer</th>
                        <th className="py-3 px-4 font-semibold">Method &amp; Account</th>
                        <th className="py-3 px-4 font-semibold text-right">Diamonds / Coins</th>
                        <th className="py-3 px-4 font-semibold text-right">Amount Paid</th>
                        <th className="py-3 px-4 font-semibold text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-900">
                      {coinPurchases.map((purchase) => {
                        const buyer = users.find((u) => u.id === purchase.userId);
                        return (
                          <tr key={purchase.id} className="hover:bg-zinc-900/50">
                            <td className="py-3 px-4 font-semibold text-white whitespace-nowrap">
                              {buyer?.name || 'SPARK User'}{' '}
                              <span className="text-zinc-400 font-normal">{buyer?.handle}</span>
                            </td>
                            <td className="py-3 px-4 text-zinc-300 whitespace-nowrap">
                              {purchase.method} · {purchase.accountRef}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-sky-300 font-bold tabular-nums">
                              +{purchase.coins.toLocaleString()}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-emerald-400 tabular-nums">
                              {formatMoneyFromUgx(purchase.ugx, country)}
                            </td>
                            <td className="py-3 px-4 text-right text-zinc-500 whitespace-nowrap">
                              {purchase.createdAt}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Live Gift 50/50 Split Ledger */}
              <div className="space-y-3">
                <h3 className="font-display text-sm font-bold text-white">
                  Live Gift 50/50 Split Ledger ({giftTransactions.length})
                </h3>
                <div className="rounded-2xl border border-zinc-800 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-zinc-900 text-zinc-400 border-b border-zinc-800">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Gift</th>
                        <th className="py-3 px-4 font-semibold">Sender → Host</th>
                        <th className="py-3 px-4 font-semibold text-right">Total Coins</th>
                        <th className="py-3 px-4 font-semibold text-right">Host (50%)</th>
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

              {/* Real Flutterwave Payment Receipts Ledger */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                    <Receipt className="h-4 w-4 text-[#FF8A00]" />
                    Payment Receipts ({paymentReceipts.length})
                  </h3>
                  <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
                    Successful: {formatMoneyFromUgx(totalRealRevenueUgx, country)}
                  </span>
                </div>
                {paymentReceipts.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-4 text-center rounded-2xl border border-zinc-800 bg-zinc-900/40">
                    No payment receipts recorded yet.
                  </p>
                ) : (
                  <div className="rounded-2xl border border-zinc-800 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-zinc-900 text-zinc-400 border-b border-zinc-800">
                        <tr>
                          <th className="py-3 px-4 font-semibold">Ref &amp; Purpose</th>
                          <th className="py-3 px-4 font-semibold">Payer / Recipient</th>
                          <th className="py-3 px-4 font-semibold">Method</th>
                          <th className="py-3 px-4 font-semibold text-right">Amount</th>
                          <th className="py-3 px-4 font-semibold text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-900">
                        {paymentReceipts.map((r) => (
                          <tr key={r.id} className="hover:bg-zinc-900/50">
                            <td className="py-3 px-4">
                              <p className="font-semibold text-white">{r.targetLabel || r.purpose}</p>
                              <p className="text-[11px] font-mono text-zinc-400">{r.txRef}</p>
                            </td>
                            <td className="py-3 px-4 text-zinc-300">
                              {r.payerName}
                              {r.recipientName ? ` → ${r.recipientName}` : ''}
                            </td>
                            <td className="py-3 px-4 text-zinc-300 whitespace-nowrap">
                              {r.method} ({r.country})
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-white tabular-nums">
                              {r.amountLocal.toLocaleString()} {r.currency}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  r.status === 'successful'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : r.status === 'failed'
                                    ? 'bg-red-500/20 text-red-300'
                                    : 'bg-zinc-800 text-zinc-400'
                                }`}
                              >
                                {r.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* E) REPORTS SECTION */}
          {section === 'reports' && (
            <div className="space-y-3">
              {reports.length === 0 ? (
                <div className="rounded-2xl bg-zinc-900/40 border border-zinc-800 p-10 text-center space-y-1.5">
                  <CheckCircle2 className="h-8 w-8 text-emerald-400 mx-auto" />
                  <p className="text-sm font-bold text-white">No open reports</p>
                  <p className="text-xs text-zinc-400">All reported videos and users have been reviewed.</p>
                </div>
              ) : (
                reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            rep.targetType === 'video'
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          Reported {rep.targetType}
                        </span>
                        <p className="text-sm font-bold text-white truncate">{rep.targetTitle}</p>
                      </div>
                      <p className="text-xs text-zinc-300 flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                        <span>Reason: {rep.reason}</span>
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        Reported by {rep.reporterName} · {rep.createdAt}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteReportTarget(rep.id);
                          showToast(
                            rep.targetType === 'video'
                              ? 'Reported video deleted.'
                              : 'Reported user banned and report cleared.'
                          );
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-1.5"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {rep.targetType === 'video' ? 'Delete Video' : 'Delete / Ban'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onIgnoreReport(rep.id);
                          showToast('Report ignored.');
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold"
                      >
                        Ignore Report
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
