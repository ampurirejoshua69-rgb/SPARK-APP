import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Briefcase,
  Camera,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  Edit3,
  Gem,
  Gift,
  Heart,
  ImagePlus,
  Lock,
  LogOut,
  MapPin,
  Play,
  Rocket,
  ShieldCheck,
  Smartphone,
  Star,
  Wallet,
  X,
} from 'lucide-react';
import { UGX_PER_COIN } from '../data/seedData';
import {
  COUNTRIES,
  COUNTRY_CONFIGS,
  convertUgxAmount,
  formatLocalMoney,
  formatMoneyFromUgx,
  getCountryConfig,
  localAmountToUgx,
} from '../lib/currency';
import { getFilterClassName } from '../lib/soundPlayer';
import { CashOutRecord, CountryCode, User, VideoPost } from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { VerifiedBadge } from './VerifiedBadge';

const MIN_CASHOUT_UGX = 5000;
const MAX_BUSINESS_PHOTOS = 10;

type ProfileSubTab = 'videos' | 'saved' | 'business' | 'earnings';

const compressImageFile = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        reject(new Error('Empty file'));
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxDim = 960;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });

interface ProfileViewProps {
  currentUser: User;
  videos: VideoPost[];
  cashOuts: CashOutRecord[];
  activeSubTab?: ProfileSubTab;
  onChangeSubTab?: (tab: ProfileSubTab) => void;
  onOpenWallet: () => void;
  onOpenAdminDashboard: () => void;
  onOpenBoost: (videoId: string) => void;
  onUpdateProfile: (updates: {
    name?: string;
    bio?: string;
    skills?: string[];
    country?: CountryCode;
    avatar?: string;
    businessDescription?: string;
    businessLocation?: string;
    businessPhotos?: string[];
  }) => void;
  onCashOut: (payload: {
    ugx: number;
    amountLocal: number;
    currency: string;
    method: string;
    accountNumber: string;
  }) => void;
  onLogout: () => void;
  onWatchVideos: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  currentUser,
  videos,
  cashOuts,
  activeSubTab,
  onChangeSubTab,
  onOpenWallet,
  onOpenAdminDashboard,
  onOpenBoost,
  onUpdateProfile,
  onCashOut,
  onLogout,
  onWatchVideos,
}) => {
  const [localTab, setLocalTab] = useState<ProfileSubTab>(activeSubTab || 'videos');
  const activeTab = activeSubTab ?? localTab;
  const setActiveTab = (tab: ProfileSubTab) => {
    setLocalTab(tab);
    onChangeSubTab?.(tab);
  };

  // Business Editor State
  const [bizDescription, setBizDescription] = useState(
    currentUser.businessDescription || ''
  );
  const [bizLocation, setBizLocation] = useState(
    currentUser.businessLocation || currentUser.country || ''
  );
  const [bizPhotos, setBizPhotos] = useState<string[]>(
    (currentUser.businessPhotos || []).slice(0, MAX_BUSINESS_PHOTOS)
  );
  const [bizNotice, setBizNotice] = useState<string | null>(null);
  const [bizError, setBizError] = useState<string | null>(null);
  const [previewBizPhoto, setPreviewBizPhoto] = useState<string | null>(null);

  useEffect(() => {
    setBizDescription(currentUser.businessDescription || '');
    setBizLocation(currentUser.businessLocation || currentUser.country || '');
    setBizPhotos((currentUser.businessPhotos || []).slice(0, MAX_BUSINESS_PHOTOS));
  }, [
    currentUser.id,
    currentUser.businessDescription,
    currentUser.businessLocation,
    currentUser.businessPhotos,
    currentUser.country,
  ]);

  const [showCashOutModal, setShowCashOutModal] = useState(false);
  const [cashOutStep, setCashOutStep] = useState<'form' | 'success'>('form');
  const [cashOutAmount, setCashOutAmount] = useState('');
  const [cashOutMethod, setCashOutMethod] = useState(
    getCountryConfig(currentUser.country).cashOutMethods[0]
  );
  const [cashOutAccount, setCashOutAccount] = useState(currentUser.phone || '');
  const [cashOutError, setCashOutError] = useState<string | null>(null);
  const [lastCashOut, setLastCashOut] = useState<{
    amountLocal: number;
    currency: string;
    method: string;
    accountNumber: string;
  } | null>(null);

  // Edit Profile Modal state
  const [showEditModal, setShowEditModal] = useState(false);
  const [editName, setEditName] = useState(currentUser.name);
  const [editBio, setEditBio] = useState(currentUser.bio);
  const [editSkills, setEditSkills] = useState(currentUser.skills.join(', '));
  const [editCountry, setEditCountry] = useState<CountryCode>(currentUser.country);
  const [editAvatar, setEditAvatar] = useState(currentUser.avatar);

  const countryCfg = getCountryConfig(currentUser.country);
  const myVideos = videos.filter((v) => v.creatorId === currentUser.id);
  const savedVideos = videos.filter((v) => currentUser.savedVideoIds.includes(v.id));
  const earningsUgx = currentUser.diamonds * UGX_PER_COIN;
  const totalCashedOutUgx = cashOuts.reduce((sum, item) => sum + item.ugx, 0);
  const availableUgx = Math.max(0, earningsUgx - totalCashedOutUgx);
  const availableLocal = convertUgxAmount(availableUgx, currentUser.country);
  const minCashOutLocal = convertUgxAmount(MIN_CASHOUT_UGX, currentUser.country);

  const isBankOrCardMethod = (method: string) =>
    method.toLowerCase().includes('bank') || method.toLowerCase().includes('card');

  const openCashOutModal = () => {
    const defaultMethod = countryCfg.cashOutMethods[0];
    setCashOutStep('form');
    setCashOutAmount('');
    setCashOutMethod(defaultMethod);
    setCashOutAccount(isBankOrCardMethod(defaultMethod) ? '' : currentUser.phone || '');
    setCashOutError(null);
    setLastCashOut(null);
    setShowCashOutModal(true);
  };

  const openEditProfile = () => {
    setEditName(currentUser.name);
    setEditBio(currentUser.bio);
    setEditSkills(currentUser.skills.join(', '));
    setEditCountry(currentUser.country);
    setEditAvatar(currentUser.avatar);
    setShowEditModal(true);
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size <= 500 * 1024) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') setEditAvatar(reader.result);
      };
      reader.readAsDataURL(file);
    } else {
      setEditAvatar(URL.createObjectURL(file));
    }
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedSkills = editSkills
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    onUpdateProfile({
      name: editName.trim() || currentUser.name,
      bio: editBio.trim(),
      skills: cleanedSkills.length > 0 ? cleanedSkills : currentUser.skills,
      country: editCountry,
      avatar: editAvatar,
    });
    setShowEditModal(false);
  };

  const handleBusinessPhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setBizError(null);
    setBizNotice(null);

    const remainingSlots = MAX_BUSINESS_PHOTOS - bizPhotos.length;
    if (remainingSlots <= 0) {
      setBizError('Maximum of 10 business photos reached. Remove one to add another.');
      return;
    }

    const imageFiles = files.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      setBizError('Please select valid image files.');
      return;
    }

    const toProcess = imageFiles.slice(0, remainingSlots);
    if (imageFiles.length > remainingSlots) {
      setBizError(
        `Maximum of 10 photos allowed. Added ${toProcess.length} photo${toProcess.length === 1 ? '' : 's'}.`
      );
    }

    try {
      const converted = await Promise.all(toProcess.map(compressImageFile));
      const nextPhotos = [...bizPhotos, ...converted].slice(0, MAX_BUSINESS_PHOTOS);
      setBizPhotos(nextPhotos);
      onUpdateProfile({
        businessDescription: bizDescription.trim(),
        businessLocation: bizLocation.trim(),
        businessPhotos: nextPhotos,
      });
    } catch {
      setBizError('Could not read one of the selected photos. Try another image.');
    }
  };

  const handleRemoveBusinessPhoto = (index: number) => {
    const nextPhotos = bizPhotos.filter((_, i) => i !== index);
    setBizPhotos(nextPhotos);
    setBizError(null);
    onUpdateProfile({
      businessDescription: bizDescription.trim(),
      businessLocation: bizLocation.trim(),
      businessPhotos: nextPhotos,
    });
  };

  const handleSaveBusinessPage = (e: React.FormEvent) => {
    e.preventDefault();
    setBizError(null);
    onUpdateProfile({
      businessDescription: bizDescription.trim(),
      businessLocation: bizLocation.trim(),
      businessPhotos: bizPhotos.slice(0, MAX_BUSINESS_PHOTOS),
    });
    setBizNotice('Saved! Everyone can now view your BUSINESS tab.');
    setTimeout(() => setBizNotice(null), 3000);
  };

  const handleCashOutSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCashOutError(null);

    const parsedAmount = Number(cashOutAmount);
    if (!cashOutAmount.trim() || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setCashOutError('Please enter the amount you want to cash out.');
      return;
    }

    if (parsedAmount < minCashOutLocal) {
      setCashOutError(
        `Minimum cash out is ${formatLocalMoney(minCashOutLocal, currentUser.country)} (5,000 UGX equivalent).`
      );
      return;
    }

    if (parsedAmount > availableLocal) {
      setCashOutError(
        `Amount must not exceed your Available Balance (${formatLocalMoney(availableLocal, currentUser.country)}).`
      );
      return;
    }

    const trimmedAccount = cashOutAccount.trim();
    if (trimmedAccount.length < 5) {
      setCashOutError(
        isBankOrCardMethod(cashOutMethod)
          ? 'Please enter a valid bank account or card number.'
          : 'Please enter a valid MoMo or phone number.'
      );
      return;
    }

    const roundedLocal =
      countryCfg.decimals === 0
        ? Math.round(parsedAmount)
        : Number(parsedAmount.toFixed(countryCfg.decimals));
    const ugxEquivalent =
      roundedLocal >= availableLocal
        ? availableUgx
        : Math.min(availableUgx, localAmountToUgx(roundedLocal, currentUser.country));

    // Connect real MoMo / M-Pesa / Bank API here later - for now demo success
    onCashOut({
      ugx: ugxEquivalent,
      amountLocal: roundedLocal,
      currency: countryCfg.currency,
      method: cashOutMethod,
      accountNumber: trimmedAccount,
    });

    setLastCashOut({
      amountLocal: roundedLocal,
      currency: countryCfg.currency,
      method: cashOutMethod,
      accountNumber: trimmedAccount,
    });
    setCashOutStep('success');
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-black text-white px-4 py-5 lg:px-8 lg:py-8">
      <div className="max-w-3xl mx-auto space-y-6 pb-8">
        {/* Top Action Row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h1 className="font-display text-xl font-extrabold text-white">
              {currentUser.handle}
            </h1>
            <span className="text-xs text-zinc-400">
              · {currentUser.role === 'creator' ? 'Creator' : 'BUSINESS'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openEditProfile}
              className="min-h-[40px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-[#7C3AED] text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <Edit3 className="h-3.5 w-3.5 text-[#A78BFA]" />
              <span className="hidden sm:inline">Edit Profile</span>
            </button>
            <button
              type="button"
              onClick={onOpenAdminDashboard}
              className="min-h-[40px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-[#7C3AED] text-xs font-semibold text-[#C4B5FD] flex items-center gap-1.5"
            >
              <ShieldCheck className="h-4 w-4" />
              <span className="hidden sm:inline">SPARK Admin</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Log out"
              className="min-h-[40px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-red-500/50 text-xs font-semibold text-zinc-300 flex items-center gap-1.5"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Log out</span>
            </button>
          </div>
        </div>

        {/* Profile Summary */}
        <div className="rounded-3xl bg-zinc-950 border border-zinc-800/90 p-5 sm:p-6 flex flex-col sm:flex-row items-center sm:items-start gap-5">
          <img
            src={currentUser.avatar}
            alt={currentUser.name}
            className="h-24 w-24 rounded-full object-cover border-2 border-[#7C3AED] shrink-0"
            referrerPolicy="no-referrer"
          />
          <div className="flex-1 text-center sm:text-left space-y-2.5">
            <div>
              <div className="flex items-center justify-center sm:justify-start gap-1.5">
                <h2 className="font-display text-xl font-bold text-white">
                  {currentUser.name}
                </h2>
                <VerifiedBadge followersCount={currentUser.followersCount} size="md" />
              </div>
              <p className="text-xs text-zinc-400">
                {currentUser.phone} · {countryCfg.country} ({countryCfg.currency}) · Price: Ask in Chat
              </p>
            </div>

            <p className="text-sm text-zinc-300 leading-relaxed">{currentUser.bio}</p>

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-2 gap-y-1 text-xs text-zinc-400">
              {currentUser.skills.map((skill, idx) => (
                <React.Fragment key={skill}>
                  <span>{skill}</span>
                  {idx < currentUser.skills.length - 1 && <span aria-hidden="true">·</span>}
                </React.Fragment>
              ))}
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-6 text-xs">
              <div>
                <span className="font-mono text-base font-bold text-white tabular-nums">
                  {currentUser.followersCount.toLocaleString()}
                </span>
                <span className="text-zinc-400 ml-1.5">Followers</span>
              </div>
              <div>
                <span className="font-mono text-base font-bold text-white tabular-nums">
                  {currentUser.followingIds.length}
                </span>
                <span className="text-zinc-400 ml-1.5">Following</span>
              </div>
              <div className="flex items-center gap-1">
                <Star className="h-4 w-4 text-amber-400 fill-amber-400" />
                <span className="font-mono text-base font-bold text-white tabular-nums">
                  {currentUser.rating.toFixed(1)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Install SPARK PWA Button */}
        <PWAInstallButton />

        {/* Coin Wallet Bar */}
        <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
              <Coins className="h-5 w-5 text-amber-400" />
            </div>
            <div>
              <p className="text-xs text-zinc-400">My Coin Balance (Live Gifts Only)</p>
              <p className="font-mono text-lg font-extrabold text-white tabular-nums">
                {currentUser.coins.toLocaleString()} Coins
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenWallet}
            className="min-h-[44px] px-4 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
          >
            <Wallet className="h-4 w-4" />
            Buy Coins
          </button>
        </div>

        {/* Sub-Tabs: Videos vs Saved vs BUSINESS vs Earnings */}
        <div className="grid grid-cols-4 gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab('videos')}
            className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'videos'
                ? 'bg-white text-black'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Videos ({myVideos.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1 ${
              activeTab === 'saved'
                ? 'bg-white text-black'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" />
            Saved ({savedVideos.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('business')}
            className={`min-h-[44px] rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1 ${
              activeTab === 'business'
                ? 'bg-[#7C3AED] text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Briefcase className="h-3.5 w-3.5" />
            BUSINESS
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('earnings')}
            className={`min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'earnings'
                ? 'bg-[#7C3AED] text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Earnings
          </button>
        </div>

        {activeTab === 'videos' ? (
          myVideos.length === 0 ? (
            <div className="rounded-2xl border border-zinc-900 bg-zinc-950 p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-white">No videos posted yet</p>
              <p className="text-xs text-zinc-400">
                Tap + Create in the bottom navigation to post your first vertical video!
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5">
              {myVideos.map((vid) => (
                <div
                  key={vid.id}
                  className="relative aspect-[9/16] rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 group"
                >
                  <button
                    type="button"
                    onClick={onWatchVideos}
                    aria-label={`Watch ${vid.title}`}
                    className="h-full w-full block text-left"
                  >
                    {vid.isVideoFile ? (
                      <video
                        src={vid.mediaUrl}
                        muted
                        playsInline
                        className={`h-full w-full object-cover ${getFilterClassName(vid.filterId)}`}
                      />
                    ) : (
                      <img
                        src={vid.mediaUrl}
                        alt={vid.title}
                        className={`h-full w-full object-cover group-hover:scale-105 transition-transform duration-300 ${getFilterClassName(vid.filterId)}`}
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] font-semibold text-white tabular-nums">
                      <span className="flex items-center gap-1">
                        <Heart className="h-3 w-3" />
                        {vid.likesCount}
                      </span>
                      <Play className="h-3 w-3" />
                    </div>
                  </button>
                  {vid.isBoosted ? (
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#7C3AED] text-[10px] font-bold text-white flex items-center gap-1 pointer-events-none">
                      <Rocket className="h-3 w-3" />
                      Boosted
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenBoost(vid.id)}
                      className="absolute top-2 right-2 px-2 py-1 rounded-lg bg-[#7C3AED]/90 hover:bg-[#7C3AED] text-[10px] font-bold text-white flex items-center gap-1 z-10"
                    >
                      <Rocket className="h-3 w-3" />
                      Boost
                    </button>
                  )}
                </div>
              ))}
            </div>
          )
        ) : activeTab === 'saved' ? (
          savedVideos.length === 0 ? (
            <div className="rounded-2xl border border-zinc-900 bg-zinc-950 p-10 text-center space-y-2">
              <Bookmark className="h-8 w-8 text-amber-400 mx-auto mb-1" />
              <p className="text-sm font-semibold text-white">No saved videos yet</p>
              <p className="text-xs text-zinc-400">
                Tap the Save bookmark button on any Home Feed video to keep it here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5">
              {savedVideos.map((vid) => (
                <button
                  key={vid.id}
                  type="button"
                  onClick={onWatchVideos}
                  className="relative aspect-[9/16] rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 text-left group"
                >
                  {vid.isVideoFile ? (
                    <video
                      src={vid.mediaUrl}
                      muted
                      playsInline
                      className={`h-full w-full object-cover ${getFilterClassName(vid.filterId)}`}
                    />
                  ) : (
                    <img
                      src={vid.mediaUrl}
                      alt={vid.title}
                      className={`h-full w-full object-cover group-hover:scale-105 transition-transform duration-300 ${getFilterClassName(vid.filterId)}`}
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                  <span className="absolute top-2 right-2 h-6 w-6 rounded-full bg-black/60 flex items-center justify-center">
                    <Bookmark className="h-3 w-3 text-amber-400 fill-amber-400" />
                  </span>
                  <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] font-semibold text-white tabular-nums">
                    <span className="flex items-center gap-1">
                      <Heart className="h-3 w-3" />
                      {vid.likesCount}
                    </span>
                    <Play className="h-3 w-3" />
                  </div>
                </button>
              ))}
            </div>
          )
        ) : activeTab === 'business' ? (
          /* Owner BUSINESS Page Editor + Public Preview */
          <div className="space-y-5">
            <form
              onSubmit={handleSaveBusinessPage}
              className="rounded-3xl bg-zinc-950 border border-zinc-800/90 p-5 sm:p-6 space-y-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-zinc-900">
                <div>
                  <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                    <Briefcase className="h-5 w-5 text-[#A78BFA]" />
                    My BUSINESS Page
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Everything you write and attach here is visible to everyone who opens your BUSINESS tab.
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full bg-[#7C3AED]/15 border border-[#7C3AED]/40 text-xs font-semibold text-[#C4B5FD] self-start sm:self-auto">
                  Public to Everyone
                </span>
              </div>

              {/* Business Location */}
              <div>
                <label className="block text-xs font-semibold text-white mb-1.5 flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-[#A78BFA]" />
                  Business Location
                </label>
                <input
                  type="text"
                  value={bizLocation}
                  onChange={(e) => setBizLocation(e.target.value)}
                  placeholder="Enter your city, street, shop or studio location (e.g. Acacia Ave, Kampala)"
                  className="w-full min-h-[48px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                />
              </div>

              {/* Big Space for All Business Information */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-white">
                    About Your BUSINESS (Services, Prices, Working Hours &amp; Details)
                  </label>
                  <span className="text-[11px] text-zinc-500 tabular-nums">
                    {bizDescription.length} characters
                  </span>
                </div>
                <textarea
                  rows={8}
                  value={bizDescription}
                  onChange={(e) => setBizDescription(e.target.value)}
                  placeholder="Write all information about your BUSINESS here: what you offer, products or services, prices, delivery/booking details, working hours, and how customers can reach you..."
                  className="w-full min-h-[210px] rounded-2xl bg-zinc-900 border border-zinc-800 p-4 text-sm text-white leading-relaxed placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED] resize-y"
                />
              </div>

              {/* Attach up to 10 Business Photos */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-white">
                      BUSINESS Photos (Maximum 10 Photos)
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      Showcase your work, products, shop, or portfolio
                    </p>
                  </div>
                  <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[#C4B5FD] tabular-nums">
                    {bizPhotos.length} / {MAX_BUSINESS_PHOTOS}
                  </span>
                </div>

                {bizPhotos.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                    {bizPhotos.map((photoUrl, idx) => (
                      <div
                        key={`${idx}-${photoUrl.slice(0, 24)}`}
                        className="relative aspect-square rounded-xl overflow-hidden bg-zinc-900 border border-zinc-800 group"
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewBizPhoto(photoUrl)}
                          className="h-full w-full block"
                        >
                          <img
                            src={photoUrl}
                            alt={`Business photo ${idx + 1}`}
                            className="h-full w-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveBusinessPhoto(idx)}
                          aria-label={`Remove business photo ${idx + 1}`}
                          className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-black/80 border border-white/20 text-white flex items-center justify-center hover:bg-red-600 transition-colors"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                        <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-mono text-zinc-200">
                          #{idx + 1}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <label
                  className={`w-full min-h-[52px] rounded-2xl border-2 border-dashed flex items-center justify-center gap-2 text-xs font-semibold transition-colors ${
                    bizPhotos.length >= MAX_BUSINESS_PHOTOS
                      ? 'border-zinc-800 bg-zinc-900/40 text-zinc-500 cursor-not-allowed'
                      : 'border-[#7C3AED]/50 bg-[#7C3AED]/10 hover:bg-[#7C3AED]/20 text-white cursor-pointer'
                  }`}
                >
                  <ImagePlus className="h-4 w-4 text-[#A78BFA]" />
                  {bizPhotos.length >= MAX_BUSINESS_PHOTOS
                    ? 'Maximum 10 Photos Attached'
                    : `Attach BUSINESS Photos (${MAX_BUSINESS_PHOTOS - bizPhotos.length} remaining)`}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={bizPhotos.length >= MAX_BUSINESS_PHOTOS}
                    onChange={handleBusinessPhotoUpload}
                    className="hidden"
                  />
                </label>
              </div>

              {bizError && (
                <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-300">
                  {bizError}
                </div>
              )}

              {bizNotice && (
                <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-3.5 py-2.5 text-xs text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{bizNotice}</span>
                </div>
              )}

              <button
                type="submit"
                className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-bold text-sm shadow-lg shadow-[#7C3AED]/30 transition-colors"
              >
                Save BUSINESS Info
              </button>
            </form>
          </div>
        ) : (
          /* My Earnings & Cash Out Section */
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Total Diamonds</span>
                  <Gem className="h-4 w-4 text-sky-400" />
                </div>
                <p className="font-mono text-2xl font-extrabold text-white mt-1.5 tabular-nums">
                  {currentUser.diamonds.toLocaleString()}
                </p>
                <p className="text-[11px] text-zinc-500 mt-0.5">From Live Gifts</p>
              </div>

              <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Total Earned</span>
                  <Wallet className="h-4 w-4 text-emerald-400" />
                </div>
                <p className="font-mono text-xl sm:text-2xl font-extrabold text-emerald-400 mt-1.5 tabular-nums">
                  {formatMoneyFromUgx(earningsUgx, currentUser.country)}
                </p>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  1 Diamond = {formatMoneyFromUgx(UGX_PER_COIN, currentUser.country)}
                </p>
              </div>

              <div className="rounded-2xl bg-zinc-950 border border-[#7C3AED]/40 p-4">
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span>Available Balance</span>
                  <Coins className="h-4 w-4 text-[#A78BFA]" />
                </div>
                <p className="font-mono text-xl sm:text-2xl font-extrabold text-white mt-1.5 tabular-nums">
                  {formatMoneyFromUgx(availableUgx, currentUser.country)}
                </p>
                <p className="text-[11px] text-[#A78BFA] mt-0.5">
                  Min cash out: {formatMoneyFromUgx(MIN_CASHOUT_UGX, currentUser.country)}
                </p>
              </div>

              <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Gift Split</span>
                  <Gift className="h-4 w-4 text-[#A78BFA]" />
                </div>
                <p className="font-mono text-xl sm:text-2xl font-extrabold text-white mt-1.5 tabular-nums">
                  50% / 50%
                </p>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Creator 50% · SPARK 50% ({currentUser.totalGiftsReceived} gifts)
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Withdraw Creator Earnings
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5 flex items-center gap-1">
                  <Lock className="h-3 w-3 text-[#A78BFA]" />
                  Spark 50% / Creator 50% Live gift split · BUSINESS &amp; chat have zero fees
                </p>
              </div>
              <button
                type="button"
                onClick={openCashOutModal}
                className="min-h-[50px] px-6 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#7C3AED]/30 transition-colors shrink-0"
              >
                <Smartphone className="h-4 w-4" />
                Cash Out to MoMo
              </button>
            </div>

            {/* Cash Out History */}
            <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <Clock className="h-4 w-4 text-[#A78BFA]" />
                  Cash Out History
                </h3>
                <span className="text-xs text-zinc-400 tabular-nums">
                  {cashOuts.length} {cashOuts.length === 1 ? 'payout' : 'payouts'}
                </span>
              </div>

              {cashOuts.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4 text-center">
                  No cash outs yet. Earn Diamonds in Go Live and withdraw to {countryCfg.cashOutMethods[0]}.
                </p>
              ) : (
                <div className="divide-y divide-zinc-900">
                  {cashOuts.map((item) => (
                    <div
                      key={item.id}
                      className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-sm font-bold text-white tabular-nums">
                          {item.amountLocal.toLocaleString()} {item.currency}
                        </p>
                        <p className="text-xs text-zinc-400 truncate mt-0.5">
                          {item.method} · {item.accountNumber}
                        </p>
                        <p className="text-[11px] text-zinc-500 mt-0.5">{item.date}</p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 ${
                          item.status === 'Successful'
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Edit Profile Modal */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end lg:items-center justify-center lg:p-6">
          <div className="w-full max-w-md rounded-t-3xl lg:rounded-3xl bg-zinc-950 border-t lg:border border-zinc-800 p-5 max-h-[90dvh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">
                Edit Profile
              </h3>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                aria-label="Close edit profile"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="flex items-center gap-4">
                <img
                  src={editAvatar}
                  alt={editName}
                  className="h-16 w-16 rounded-full object-cover border-2 border-[#7C3AED]"
                  referrerPolicy="no-referrer"
                />
                <label className="min-h-[40px] px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-[#7C3AED] text-xs font-semibold text-white flex items-center gap-2 cursor-pointer">
                  <Camera className="h-4 w-4 text-[#A78BFA]" />
                  Change Photo
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Display Name
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Bio
                </label>
                <textarea
                  rows={3}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  className="w-full rounded-xl bg-zinc-900 border border-zinc-800 p-3 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Skills (comma separated)
                </label>
                <input
                  type="text"
                  value={editSkills}
                  onChange={(e) => setEditSkills(e.target.value)}
                  placeholder="Dancing, Video Production, MC"
                  className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Country &amp; Currency
                </label>
                <select
                  value={editCountry}
                  onChange={(e) => setEditCountry(e.target.value as CountryCode)}
                  className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                >
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c} className="bg-zinc-900 text-white">
                      {c} ({COUNTRY_CONFIGS[c].currency})
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                className="w-full min-h-[46px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-sm"
              >
                Save Changes
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Cash Out to MoMo / M-Pesa / Bank Popup */}
      {showCashOutModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-zinc-950 border-t sm:border border-zinc-800 p-5 max-h-[90dvh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Cash Out to MoMo
                </h3>
                <p className="text-xs text-zinc-400">
                  {countryCfg.country} ({countryCfg.currency})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCashOutModal(false)}
                aria-label="Close cash out modal"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {cashOutStep === 'success' && lastCashOut ? (
              <div className="py-4 text-center space-y-4">
                <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="h-8 w-8 text-emerald-400" />
                </div>
                <div>
                  <h4 className="font-display text-lg font-extrabold text-white">
                    Cash Out Successful!
                  </h4>
                  <p className="text-sm text-zinc-300 mt-1">
                    Cash Out Successful! Money is on its way to your MoMo
                  </p>
                </div>

                <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-4 text-left space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-400">Amount</span>
                    <span className="font-mono font-bold text-emerald-400 tabular-nums">
                      {lastCashOut.amountLocal.toLocaleString()} {lastCashOut.currency}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-400">Payment Method</span>
                    <span className="font-semibold text-white">{lastCashOut.method}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-400">Account / Number</span>
                    <span className="font-mono text-white">{lastCashOut.accountNumber}</span>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-zinc-800">
                    <span className="text-zinc-400">Remaining Available Balance</span>
                    <span className="font-mono font-bold text-white tabular-nums">
                      {formatMoneyFromUgx(availableUgx, currentUser.country)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowCashOutModal(false)}
                  className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-sm"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleCashOutSubmit} className="space-y-4">
                {/* Step 1 & 2: Amount */}
                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5 flex items-center justify-between text-xs">
                  <div>
                    <p className="text-zinc-400">Available Balance</p>
                    <p className="font-mono text-base font-bold text-white tabular-nums mt-0.5">
                      {formatMoneyFromUgx(availableUgx, currentUser.country)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-zinc-400">Minimum</p>
                    <p className="font-mono text-xs font-semibold text-[#A78BFA] tabular-nums mt-0.5">
                      {formatLocalMoney(minCashOutLocal, currentUser.country)}
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">
                    How much do you want to cash out?
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min={0}
                      step={countryCfg.decimals > 0 ? '0.01' : '1'}
                      value={cashOutAmount}
                      onChange={(e) => {
                        setCashOutAmount(e.target.value);
                        setCashOutError(null);
                      }}
                      placeholder={`Enter amount (${minCashOutLocal} - ${availableLocal})`}
                      className="w-full min-h-[48px] rounded-xl bg-zinc-900 border border-zinc-800 pl-3.5 pr-16 text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-zinc-400">
                      {countryCfg.currency}
                    </span>
                  </div>

                  {availableLocal >= minCashOutLocal && (
                    <div className="flex items-center gap-2 mt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCashOutAmount(String(minCashOutLocal));
                          setCashOutError(null);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-[#7C3AED] text-[11px] font-semibold text-zinc-300"
                      >
                        Min ({minCashOutLocal.toLocaleString()})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCashOutAmount(String(availableLocal));
                          setCashOutError(null);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-[#7C3AED] text-[11px] font-semibold text-zinc-300"
                      >
                        Max ({availableLocal.toLocaleString()})
                      </button>
                    </div>
                  )}
                </div>

                {/* Step 3: Payment Method based on Country */}
                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">
                    Select Payment Method ({countryCfg.country})
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {countryCfg.cashOutMethods.map((method) => {
                      const active = cashOutMethod === method;
                      const isBank = isBankOrCardMethod(method);
                      return (
                        <button
                          key={method}
                          type="button"
                          onClick={() => {
                            setCashOutMethod(method);
                            setCashOutError(null);
                            if (isBank && cashOutAccount === currentUser.phone) {
                              setCashOutAccount('');
                            } else if (!isBank && !cashOutAccount) {
                              setCashOutAccount(currentUser.phone || '');
                            }
                          }}
                          className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                            active
                              ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-white'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {isBank ? (
                            <CreditCard className="h-3.5 w-3.5 text-[#A78BFA]" />
                          ) : (
                            <Smartphone className="h-3.5 w-3.5 text-[#A78BFA]" />
                          )}
                          {method}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Step 4: Phone / MoMo / Bank Account */}
                <div>
                  <label className="block text-xs font-semibold text-white mb-1.5">
                    {isBankOrCardMethod(cashOutMethod)
                      ? 'Enter Bank Account / Card Number'
                      : 'Enter MoMo / Phone Number'}
                  </label>
                  <input
                    type={isBankOrCardMethod(cashOutMethod) ? 'text' : 'tel'}
                    value={cashOutAccount}
                    onChange={(e) => {
                      setCashOutAccount(e.target.value);
                      setCashOutError(null);
                    }}
                    placeholder={countryCfg.phonePlaceholder}
                    className="w-full min-h-[46px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>

                {cashOutError && (
                  <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-300">
                    {cashOutError}
                  </div>
                )}

                {/* Step 5: Confirm Cash Out */}
                <button
                  type="submit"
                  className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-bold text-sm shadow-lg shadow-[#7C3AED]/30 transition-colors"
                >
                  Confirm Cash Out
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Business Photo Lightbox */}
      {previewBizPhoto && (
        <div
          onClick={() => setPreviewBizPhoto(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setPreviewBizPhoto(null)}
            aria-label="Close photo preview"
            className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-full bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={previewBizPhoto}
            alt="Business showcase"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85dvh] max-w-full rounded-2xl object-contain"
            referrerPolicy="no-referrer"
          />
        </div>
      )}
    </div>
  );
};
