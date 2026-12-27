import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Briefcase,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coins,
  CreditCard,
  Edit3,
  Eye,
  EyeOff,
  Gem,
  Gift,
  Heart,
  ImagePlus,
  Link2,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Play,
  Rocket,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Star,
  Users,
  Wallet,
  X,
  BarChart3,
  Bell,
  ShieldBan,
  Trash2,
  UserCheck,
  HelpCircle,
  Info,
  KeyRound,
  Palette,
  Plus,
  Receipt,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { UserAvatar } from './UserAvatar';
import { CATEGORIES, UGX_PER_COIN } from '../data/seedData';
import {
  COUNTRIES,
  COUNTRY_CONFIGS,
  WORLD_COUNTRIES,
  convertUgxAmount,
  formatLocalMoney,
  formatMoneyFromUgx,
  getCountryConfig,
  getCountryFlag,
  localAmountToUgx,
} from '../lib/currency';
import { api } from '../lib/realtime';
import {
  getBlockedAndHiddenIds,
  loadRecommendationPreferences,
  resetRecommendations,
  saveRecommendationPreferences,
  setPreferredCategories,
} from '../lib/recommendationAlgorithm';
import { getPushEnvironmentStatus } from '../lib/pushNotifications';
import { getFilterClassName } from '../lib/soundPlayer';
import { getLiteImageUrl } from '../lib/liteMode';
import { formatFileSizeMb, MAX_VIDEO_UPLOAD_MB, validateVideoFileForUpload } from '../lib/supabase';
import { MAX_STATUS_VIDEO_DURATION_SEC, trimVideoToMaxDuration } from '../lib/mediaCompression';
import { isTechnicalErrorMessage, reportConnectionWeak } from '../lib/friendlyErrors';
import {
  BusinessEnquiry,
  BusinessServiceItem,
  CashOutRecord,
  CountryCode,
  NotificationPreferences,
  PaymentReceipt,
  PrivacySetting,
  PrivacySettings,
  StatusVideoItem,
  User,
  VideoCategory,
  VideoPost,
} from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { VerifiedBadge } from './VerifiedBadge';

const readStatusVideoDurationSec = (file: File): Promise<number> =>
  new Promise((resolve, reject) => {
    let settled = false;
    const objectUrl = URL.createObjectURL(file);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    const cleanup = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
      probe.src = '';
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Could not read video metadata in time. Please pick a valid MP4, MOV, or WebM video.'));
    }, 4000);
    probe.onloadedmetadata = () => {
      if (settled) return;
      settled = true;
      const dur = probe.duration;
      cleanup();
      if (!Number.isFinite(dur) || dur <= 0) {
        reject(new Error('Could not read video duration. Please pick a valid video file.'));
        return;
      }
      resolve(dur);
    };
    probe.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Could not load video metadata. Please choose an MP4, MOV, or WebM video.'));
    };
    probe.src = objectUrl;
  });

const MIN_CASHOUT_UGX = 5000;
const MAX_BUSINESS_PHOTOS = 10;

type ProfileSubTab = 'videos' | 'saved' | 'business' | 'earnings';

const compressImageFile = (file: File, maxDim = 720, quality = 0.72): Promise<string> =>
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
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });

interface ProfileViewProps {
  currentUser: User;
  allUsers?: User[];
  videos: VideoPost[];
  cashOuts: CashOutRecord[];
  enquiries?: BusinessEnquiry[];
  paymentReceipts?: PaymentReceipt[];
  isAdmin: boolean;
  adminEmail?: string | null;
  activeSubTab?: ProfileSubTab;
  onChangeSubTab?: (tab: ProfileSubTab) => void;
  onOpenWallet: () => void;
  onOpenAdminDashboard: () => void;
  onAdminLogin: (
    email: string,
    password: string
  ) => Promise<{ error: string | null; canClaimFirstRun?: boolean }>;
  onAdminClaim?: (email: string, password: string) => Promise<string | null>;
  onAdminLogout: () => void;
  onOpenBoost: (videoId: string) => void;
  onEditVideo?: (
    videoId: string,
    updates: {
      caption: string;
      hashtags: string[];
      category: VideoCategory;
      privacy: PrivacySetting;
    }
  ) => Promise<boolean>;
  onDeleteOwnVideo?: (videoId: string) => Promise<boolean>;
  onToggleBlockUser?: (userId: string) => void;
  onToggleFollow?: (userId: string) => void;
  onOpenCreatorProfile?: (userId: string) => void;
  onUpdateProfile: (updates: {
    name?: string;
    bio?: string;
    skills?: string[];
    country?: CountryCode;
    avatar?: string;
    businessDescription?: string;
    businessLocation?: string;
    businessPhotos?: string[];
    services?: BusinessServiceItem[];
    notificationPrefs?: NotificationPreferences;
    privacySettings?: PrivacySettings;
    preferredInterests?: string[];
    appearanceTheme?: 'dark' | 'amoled' | 'purple';
  }) => void;
  onToggleMasterNotifications?: (
    enabled: boolean
  ) => Promise<{ ok: boolean; error?: string; warning?: string }>;
  onChangePassword?: (oldPassword: string, newPassword: string) => Promise<string | null>;
  onDeleteAccount?: () => Promise<string | null>;
  onCashOut: (payload: {
    ugx: number;
    amountLocal: number;
    currency: string;
    method: string;
    accountNumber: string;
  }) => void;
  onLogout: () => void;
  onWatchVideos: (videoId?: string) => void;
  videosLoading?: boolean;
  videosError?: string | null;
  walletLoading?: boolean;
  walletError?: string | null;
  onRefreshWallet?: () => void;
  onRetryLoadVideos?: () => void;
  onOpenAddVideoUrl?: () => void;
  dataSaver?: boolean;
  liteBadgeLabel?: string | null;
  isDataSaverAuto?: boolean;
  onResetDataSaverAuto?: () => void;
  tapToPlayVideos?: boolean;
  onToggleDataSaver?: () => void;
  onToggleTapToPlay?: () => void;
  activeStatuses?: StatusVideoItem[];
  activeStatusUserIds?: Set<string>;
  onOpenStatus?: (userId: string) => void;
  onOpenCamera?: () => void;
  onUploadStatusVideo?: (
    file: File,
    durationSec: number,
    caption: string
  ) => Promise<{ ok: boolean; error?: string }>;
}

const DEFAULT_NOTIF_PREFS: NotificationPreferences = {
  masterEnabled: true,
  likes: true,
  comments: true,
  followers: true,
  enquiries: true,
  messages: true,
  gifts: true,
  live: true,
  payments: true,
  milestones: true,
};

const DEFAULT_PRIVACY_SETTINGS: PrivacySettings = {
  privateAccount: false,
  allowMessagesFrom: 'everyone',
  allowComments: true,
  allowDownloads: true,
};

export const ProfileView: React.FC<ProfileViewProps> = ({
  currentUser,
  allUsers = [],
  videos,
  cashOuts,
  enquiries = [],
  paymentReceipts = [],
  isAdmin,
  adminEmail,
  activeSubTab,
  onChangeSubTab,
  onOpenWallet,
  onOpenAdminDashboard,
  onAdminLogin,
  onAdminClaim,
  onAdminLogout,
  onOpenBoost,
  onEditVideo,
  onDeleteOwnVideo,
  onToggleBlockUser,
  onToggleFollow,
  onOpenCreatorProfile,
  onUpdateProfile,
  onToggleMasterNotifications,
  onChangePassword,
  onDeleteAccount,
  onCashOut,
  onLogout,
  onWatchVideos,
  videosLoading = false,
  videosError = null,
  walletLoading = false,
  walletError = null,
  onRefreshWallet,
  onRetryLoadVideos,
  onOpenAddVideoUrl,
  dataSaver = false,
  liteBadgeLabel = null,
  isDataSaverAuto = true,
  onResetDataSaverAuto,
  tapToPlayVideos = false,
  onToggleDataSaver,
  onToggleTapToPlay,
  activeStatuses = [],
  activeStatusUserIds,
  onOpenStatus,
  onOpenCamera,
  onUploadStatusVideo,
}) => {
  const [localTab, setLocalTab] = useState<ProfileSubTab>(activeSubTab || 'videos');
  const activeTab = activeSubTab ?? localTab;
  const setActiveTab = (tab: ProfileSubTab) => {
    setLocalTab(tab);
    onChangeSubTab?.(tab);
  };

  const onRefreshWalletRef = useRef(onRefreshWallet);
  onRefreshWalletRef.current = onRefreshWallet;

  useEffect(() => {
    onRefreshWalletRef.current?.();
  }, [currentUser.id, activeTab]);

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
  const [bizServices, setBizServices] = useState<BusinessServiceItem[]>(
    currentUser.services || []
  );
  const [newSvcTitle, setNewSvcTitle] = useState('');
  const [newSvcPrice, setNewSvcPrice] = useState('');
  const [newSvcDesc, setNewSvcDesc] = useState('');
  const [bizNotice, setBizNotice] = useState<string | null>(null);
  const [bizError, setBizError] = useState<string | null>(null);
  const [previewBizPhoto, setPreviewBizPhoto] = useState<string | null>(null);
  const [statusCaption, setStatusCaption] = useState('');
  const [statusUploading, setStatusUploading] = useState(false);
  const [statusUploadError, setStatusUploadError] = useState<string | null>(null);
  const [statusUploadNotice, setStatusUploadNotice] = useState<string | null>(null);
  const [statusTrimProgress, setStatusTrimProgress] = useState<number | null>(null);
  const statusInputRef = React.useRef<HTMLInputElement | null>(null);

  const handleStatusFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadStatusVideo) return;
    setStatusUploadError(null);
    setStatusUploadNotice(null);
    setStatusTrimProgress(null);

    if (!file.type.startsWith('video/')) {
      setStatusUploadError('Please select a video file for your status.');
      return;
    }

    const preValidation = validateVideoFileForUpload(file);
    if (!preValidation.ok) {
      setStatusUploadError(preValidation.error || 'Invalid video file.');
      return;
    }

    setStatusUploading(true);
    try {
      const rawDurationSec = await readStatusVideoDurationSec(file);
      let fileToUpload = file;
      let finalDurationSec = rawDurationSec;

      if (rawDurationSec > MAX_STATUS_VIDEO_DURATION_SEC) {
        setStatusTrimProgress(1);
        setStatusUploadNotice(
          `Video is ${Math.ceil(rawDurationSec)}s — trimming to 6 minutes (360s) for status...`
        );
        const trimmed = await trimVideoToMaxDuration(
          file,
          MAX_STATUS_VIDEO_DURATION_SEC,
          (pct) => setStatusTrimProgress(pct)
        );
        if (!trimmed?.file) {
          setStatusUploadNotice(null);
          setStatusUploadError(
            'Could not trim video to 6 minutes in this browser. Please pick a slightly smaller video file.'
          );
          return;
        }
        fileToUpload = trimmed.file;
        finalDurationSec = MAX_STATUS_VIDEO_DURATION_SEC;
      }

      const finalValidation = validateVideoFileForUpload(fileToUpload);
      if (!finalValidation.ok) {
        setStatusUploadNotice(null);
        setStatusUploadError(
          `${finalValidation.error || 'Invalid video file.'} (${formatFileSizeMb(fileToUpload.size)})`
        );
        return;
      }

      setStatusTrimProgress(null);
      const res = await onUploadStatusVideo(fileToUpload, finalDurationSec, statusCaption.trim());
      if (!res.ok) {
        setStatusUploadNotice(null);
        reportConnectionWeak('Status upload', res.error);
        return;
      }
      setStatusCaption('');
      setStatusUploadNotice(
        rawDurationSec > MAX_STATUS_VIDEO_DURATION_SEC
          ? 'Video trimmed to 6 minutes and posted! Visible to everyone for 24 hours.'
          : 'Status video posted! Visible to everyone for 24 hours.'
      );
      setTimeout(() => setStatusUploadNotice(null), 3500);
    } catch (err) {
      setStatusUploadNotice(null);
      reportConnectionWeak('Status upload', err);
    } finally {
      setStatusTrimProgress(null);
      setStatusUploading(false);
    }
  };

  useEffect(() => {
    setBizDescription(currentUser.businessDescription || '');
    setBizLocation(currentUser.businessLocation || currentUser.country || '');
    setBizPhotos((currentUser.businessPhotos || []).slice(0, MAX_BUSINESS_PHOTOS));
    setBizServices(currentUser.services || []);
  }, [
    currentUser.id,
    currentUser.businessDescription,
    currentUser.businessLocation,
    currentUser.businessPhotos,
    currentUser.services,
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

  // Settings & Admin Login modal state
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settingsView, setSettingsView] = useState<
    | 'menu'
    | 'privacy'
    | 'security'
    | 'notifications'
    | 'interests'
    | 'hidden-blocked'
    | 'help-about'
    | 'admin-login'
  >('menu');
  const [adminMode, setAdminMode] = useState<'login' | 'claim'>('login');
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [adminLoginError, setAdminLoginError] = useState<string | null>(null);
  const [adminSubmitting, setAdminSubmitting] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [pushToggleBusy, setPushToggleBusy] = useState(false);
  const [pushStatusError, setPushStatusError] = useState<string | null>(null);
  const [oldPasswordInput, setOldPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [passwordStatus, setPasswordStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [showDeleteAccountConfirm, setShowDeleteAccountConfirm] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [deleteAccountBusy, setDeleteAccountBusy] = useState(false);
  const [selectedInterests, setSelectedInterests] = useState<string[]>(() =>
    currentUser.preferredInterests && currentUser.preferredInterests.length > 0
      ? currentUser.preferredInterests
      : loadRecommendationPreferences().preferredCategories
  );
  const [hiddenInfo, setHiddenInfo] = useState(() => getBlockedAndHiddenIds());

  // Own Video Edit / Delete modal state
  const [editingVideo, setEditingVideo] = useState<VideoPost | null>(null);
  const [editVidCaption, setEditVidCaption] = useState('');
  const [editVidHashtags, setEditVidHashtags] = useState('');
  const [editVidCategory, setEditVidCategory] = useState<VideoCategory>('Dance');
  const [editVidPrivacy, setEditVidPrivacy] = useState<PrivacySetting>('Everyone');
  const [savingVideoEdit, setSavingVideoEdit] = useState(false);
  const [deletingVideoId, setDeletingVideoId] = useState<string | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [showFollowingModal, setShowFollowingModal] = useState(false);
  const [followingSearch, setFollowingSearch] = useState('');

  useEffect(() => {
    if (!showSettingsModal || settingsView !== 'admin-login') return;
    api
      .adminStatus()
      .then((res) => {
        setAdminMode(res.canClaimFirstRun ? 'claim' : 'login');
      })
      .catch(() => {});
  }, [showSettingsModal, settingsView]);

  const countryCfg = getCountryConfig(currentUser.country);
  const seenProfileVidIds = new Set<string>();
  const uniqueProfileVideos = videos.filter((v) => {
    if (!v?.id || seenProfileVidIds.has(v.id)) return false;
    seenProfileVidIds.add(v.id);
    return true;
  });
  const myVideos = uniqueProfileVideos.filter(
    (v) => v.creatorId === currentUser.id || v.repostedByIds?.includes(currentUser.id)
  );
  const myCreatedVideos = uniqueProfileVideos.filter((v) => v.creatorId === currentUser.id);
  const totalViews = myCreatedVideos.reduce((s, v) => s + (v.viewsCount || 0), 0);
  const totalLikes = myCreatedVideos.reduce((s, v) => s + v.likesCount, 0);
  const totalWatchSec = myCreatedVideos.reduce((s, v) => s + (v.watchTimeSec || 0), 0);
  const totalCompletions = myCreatedVideos.reduce((s, v) => s + (v.completionsCount || 0), 0);
  const totalComments = myCreatedVideos.reduce((s, v) => s + v.comments.length, 0);
  const totalShares = myCreatedVideos.reduce((s, v) => s + (v.sharesCount || 0), 0);
  const myEnquiriesCount = enquiries.filter((eq) => eq.creatorId === currentUser.id).length;
  const myReceipts = paymentReceipts.filter(
    (r) => r.payerId === currentUser.id || r.recipientId === currentUser.id
  );
  const notifPrefs: NotificationPreferences = {
    ...DEFAULT_NOTIF_PREFS,
    ...(currentUser.notificationPrefs || {}),
  };
  const privacySettings: PrivacySettings = {
    ...DEFAULT_PRIVACY_SETTINGS,
    ...(currentUser.privacySettings || {}),
  };
  const currentTheme = currentUser.appearanceTheme || 'dark';
  const hasRealReviews =
    (currentUser.reviewsCount || 0) > 0 || (currentUser.verifiedJobsCount || 0) > 0;

  const avgCompletionPct =
    totalViews > 0 ? Math.min(100, Math.round((totalCompletions / totalViews) * 100)) : 0;
  const watchTimeFormatted =
    totalWatchSec >= 60
      ? `${Math.floor(totalWatchSec / 60)}m ${totalWatchSec % 60}s`
      : `${totalWatchSec}s`;
  const blockedUsersList = (currentUser.blockedUserIds || [])
    .map((id) => allUsers.find((u) => u.id === id))
    .filter((u): u is User => Boolean(u));
  const hiddenCreatorsList = hiddenInfo.hiddenCreatorIds
    .map((id) => allUsers.find((u) => u.id === id))
    .filter((u): u is User => Boolean(u));
  const followedUsersList = allUsers.filter(
    (u) => currentUser.followingIds.includes(u.id) && !u.isBanned && u.id !== currentUser.id
  );
  const filteredFollowedUsersList = followingSearch.trim()
    ? followedUsersList.filter((u) => {
        const q = followingSearch.trim().toLowerCase().replace(/^@+/, '');
        return (
          u.name.toLowerCase().includes(q) ||
          u.handle.toLowerCase().replace(/^@+/, '').includes(q)
        );
      })
    : followedUsersList;
  const savedVideos = uniqueProfileVideos.filter((v) => currentUser.savedVideoIds.includes(v.id));
  const earnedCoins = currentUser.earnedCoins ?? 0;
  const earningsUgx = earnedCoins * UGX_PER_COIN;
  const realEarningsUgx = currentUser.realEarningsUgx || 0;
  const totalCashedOutUgx = cashOuts
    .filter((item) => item.status !== 'Rejected')
    .reduce((sum, item) => sum + item.ugx, 0);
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

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 400, 0.74);
      setEditAvatar(compressed);
    } catch {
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
      const converted = await Promise.all(
        toProcess.map((f) => compressImageFile(f, dataSaver ? 720 : 960, dataSaver ? 0.72 : 0.8))
      );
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
      services: bizServices,
    });
    setBizNotice('Saved! Everyone can now view your BUSINESS tab.');
    setTimeout(() => setBizNotice(null), 3000);
  };

  const handleAddServiceItem = () => {
    const title = newSvcTitle.trim();
    const priceLabel = newSvcPrice.trim();
    if (!title || !priceLabel) {
      setBizError('Enter both service title and price to add a service.');
      return;
    }
    setBizError(null);
    const nextServices: BusinessServiceItem[] = [
      ...bizServices,
      {
        id: `svc-${Date.now()}`,
        title,
        priceLabel,
        description: newSvcDesc.trim() || 'Available on request',
      },
    ];
    setBizServices(nextServices);
    setNewSvcTitle('');
    setNewSvcPrice('');
    setNewSvcDesc('');
    onUpdateProfile({ services: nextServices });
  };

  const handleRemoveServiceItem = (svcId: string) => {
    const nextServices = bizServices.filter((s) => s.id !== svcId);
    setBizServices(nextServices);
    onUpdateProfile({ services: nextServices });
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

            {isAdmin && (
              <button
                type="button"
                onClick={onOpenAdminDashboard}
                className="min-h-[40px] px-3 rounded-xl bg-[#7C3AED]/20 border border-[#7C3AED]/50 hover:bg-[#7C3AED]/30 text-xs font-semibold text-[#C4B5FD] flex items-center gap-1.5"
              >
                <ShieldCheck className="h-4 w-4" />
                <span className="hidden sm:inline">SPARK Admin</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSettingsView('menu');
                setAdminLoginError(null);
                setShowSettingsModal(true);
              }}
              aria-label="Settings"
              className="min-h-[40px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-[#7C3AED] text-xs font-semibold text-zinc-200 flex items-center gap-1.5"
            >
              <Settings className="h-4 w-4 text-zinc-300" />
              <span className="hidden sm:inline">Settings</span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              aria-label="Log out or switch account"
              className="min-h-[40px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-red-500/50 text-xs font-semibold text-zinc-200 flex items-center gap-1.5"
            >
              <LogOut className="h-4 w-4" />
              <span>Log out</span>
            </button>
          </div>
        </div>

        {/* Profile Summary */}
        {(() => {
          const hasOwnStatus = activeStatuses.some((s) => s.userId === currentUser.id);
          return (
            <div className="rounded-3xl bg-zinc-950 border border-zinc-800/90 p-5 sm:p-6 flex flex-col sm:flex-row items-center sm:items-start gap-5">
              <UserAvatar
                src={currentUser.avatar}
                name={currentUser.name}
                email={currentUser.email}
                hasActiveStatus={hasOwnStatus}
                onStatusClick={
                  hasOwnStatus && onOpenStatus
                    ? () => onOpenStatus(currentUser.id)
                    : undefined
                }
                className="h-24 w-24 rounded-full object-cover border-2 border-[#7C3AED] shrink-0"
              />
          <div className="flex-1 text-center sm:text-left space-y-2.5">
            <div>
                <div className="flex items-center justify-center sm:justify-start gap-1.5">
                <h2 className="font-display text-xl font-bold text-white">
                  {currentUser.name}
                </h2>
                <VerifiedBadge
                  followersCount={currentUser.followersCount}
                  isVerified={currentUser.isVerified}
                  size="md"
                />
              </div>
              <p className="text-xs text-zinc-400">
                {getCountryFlag(currentUser.country)} {countryCfg.country} ({countryCfg.currency}) · {currentUser.phone} · Price: Ask in Chat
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

            <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-5 text-xs">
              <div>
                <span className="font-mono text-base font-bold text-white tabular-nums">
                  {currentUser.followersCount.toLocaleString()}
                </span>
                <span className="text-zinc-400 ml-1.5">Followers</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFollowingSearch('');
                  setShowFollowingModal(true);
                }}
                className="inline-flex items-baseline rounded-lg px-1.5 py-0.5 -mx-1.5 hover:bg-zinc-900 transition-colors"
              >
                <span className="font-mono text-base font-bold text-white tabular-nums">
                  {allUsers.length > 0 ? followedUsersList.length : currentUser.followingIds.length}
                </span>
                <span className="text-zinc-300 underline decoration-zinc-700 underline-offset-4 ml-1.5">
                  Following
                </span>
              </button>
              <div className="flex items-center gap-1">
                <Star className={`h-4 w-4 ${hasRealReviews ? 'text-amber-400 fill-amber-400' : 'text-zinc-600'}`} />
                <span className="font-mono text-sm font-bold text-white tabular-nums">
                  {hasRealReviews
                    ? `${currentUser.rating.toFixed(1)} (${currentUser.reviewsCount})`
                    : 'No verified reviews'}
                </span>
              </div>
              <div className="text-zinc-400">
                <span className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                  {currentUser.verifiedJobsCount || 0}
                </span>{' '}
                verified jobs
              </div>
            </div>
          </div>
            </div>
          );
        })()}

        {/* 24-Hour Status Video Bar (Max 6 Minutes · Visible to Everyone) */}
        {(() => {
          const myStatuses = activeStatuses.filter((s) => s.userId === currentUser.id);
          const uniqueStatusUsers = Array.from(
            new Set(activeStatuses.map((s) => s.userId).filter(Boolean))
          );
          return (
            <div className="rounded-2xl bg-zinc-950 border border-zinc-800/90 p-4 space-y-3">
              <input
                ref={statusInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/*"
                onChange={handleStatusFileSelected}
                className="hidden"
              />
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#8000FF]" />
                    Status Videos (24h · Max 6 min · Max {MAX_VIDEO_UPLOAD_MB} MB · Public)
                  </p>
                  <p className="text-xs text-zinc-400">
                    {myStatuses.length > 0
                      ? `You have ${myStatuses.length} active status ${myStatuses.length === 1 ? 'video' : 'videos'} visible to everyone`
                      : 'Post a status video (up to 6 minutes — longer videos auto-trim to 6m). Visible for 24 hours.'}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                  {myStatuses.length > 0 && onOpenStatus && (
                    <button
                      type="button"
                      onClick={() => onOpenStatus(currentUser.id)}
                      className="min-h-[38px] px-3 rounded-xl bg-zinc-900 border border-[#8000FF]/60 hover:bg-[#8000FF]/15 text-xs font-bold text-[#E9D5FF] flex items-center gap-1.5"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Your Status ({myStatuses.length})
                    </button>
                  )}
                  {onOpenCamera && (
                    <button
                      type="button"
                      onClick={onOpenCamera}
                      className="min-h-[38px] px-3 rounded-xl bg-zinc-900 border border-[#A78BFA]/60 hover:border-[#A78BFA] text-xs font-bold text-white flex items-center gap-1.5"
                    >
                      <Camera className="h-3.5 w-3.5 text-[#A78BFA]" />
                      Add Story
                    </button>
                  )}
                  {onUploadStatusVideo && (
                    <button
                      type="button"
                      disabled={statusUploading}
                      onClick={() => statusInputRef.current?.click()}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#8000FF] hover:bg-[#6D28D9] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      {statusUploading ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          {statusTrimProgress !== null
                            ? `Cutting (${statusTrimProgress}%)...`
                            : 'Posting...'}
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" />
                          Add Status
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {onUploadStatusVideo && (
                <input
                  type="text"
                  value={statusCaption}
                  onChange={(e) => setStatusCaption(e.target.value)}
                  disabled={statusUploading}
                  placeholder="Optional status caption before choosing a video (auto-trims > 6 min)..."
                  className="w-full h-9 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
                />
              )}

              {uniqueStatusUsers.length > 0 && onOpenStatus && (
                <div className="pt-1 flex items-center gap-3 overflow-x-auto no-scrollbar">
                  {uniqueStatusUsers.map((uid) => {
                    const u =
                      uid === currentUser.id
                        ? currentUser
                        : allUsers.find((user) => user.id === uid);
                    const count = activeStatuses.filter((s) => s.userId === uid).length;
                    return (
                      <button
                        key={uid}
                        type="button"
                        onClick={() => onOpenStatus(uid)}
                        className="shrink-0 flex flex-col items-center gap-1"
                      >
                        <div className="p-0.5 rounded-full bg-gradient-to-tr from-[#8000FF] via-[#A78BFA] to-fuchsia-500">
                          <UserAvatar
                            src={u?.avatar || ''}
                            name={u?.name || 'SPARK User'}
                            email={u?.email}
                            className="h-11 w-11 rounded-full object-cover border-2 border-black"
                          />
                        </div>
                        <span className="text-[10px] font-semibold text-zinc-200 max-w-[60px] truncate">
                          {uid === currentUser.id ? 'You' : u?.name || 'SPARK User'} ({count})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {statusUploadError && (
                <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 px-3 py-2 text-xs font-medium text-zinc-200">
                  {statusUploadError}
                </div>
              )}
              {statusUploadNotice && (
                <div className="rounded-xl bg-emerald-950/80 border border-emerald-500/40 px-3 py-2 text-xs font-semibold text-emerald-300">
                  {statusUploadNotice}
                </div>
              )}
            </div>
          );
        })()}

        {/* Install Spark PWA Button */}
        <PWAInstallButton showIosHint />

        {/* Coin Wallet & Earnings Bar */}
        <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                  <Coins className="h-5 w-5 text-amber-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-zinc-400 truncate">My Coin Balance (Spendable)</p>
                  <div className="flex items-center gap-2">
                    <p className="font-mono text-base font-extrabold text-white tabular-nums">
                      {walletLoading
                        ? '...'
                        : `${(walletError ? 0 : (currentUser.coins ?? 0)).toLocaleString()} Coins`}
                    </p>
                    {walletError && !walletLoading && onRefreshWallet && (
                      <button
                        type="button"
                        onClick={() => onRefreshWallet()}
                        className="px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[10px] font-bold text-amber-300 shrink-0"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenWallet}
                className="min-h-[38px] px-3 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                <Wallet className="h-3.5 w-3.5" />
                Wallet
              </button>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('earnings')}
              className="rounded-xl bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/30 p-3 flex items-center justify-between gap-3 text-left transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                  <Gem className="h-5 w-5 text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-emerald-300 font-semibold truncate">
                    Earnings
                  </p>
                  <p className="font-mono text-base font-extrabold text-white tabular-nums">
                    {walletLoading ? '...' : `${earnedCoins.toLocaleString()} Coins`}
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums shrink-0">
                {formatMoneyFromUgx(earningsUgx, currentUser.country)}
              </span>
            </button>
          </div>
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
          <div className="space-y-4">
            {onOpenAddVideoUrl && myVideos.length > 0 && (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  {videosLoading && (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#A78BFA]" />
                      <span>Syncing videos...</span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onOpenAddVideoUrl}
                  className="min-h-[38px] px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-white flex items-center gap-1.5 transition-colors"
                >
                  <Link2 className="h-3.5 w-3.5 text-cyan-300" />
                  Add Video Link
                </button>
              </div>
            )}

            {videosError && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-950/35 px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-100">
                <span className="truncate">{videosError}</span>
                {onRetryLoadVideos && (
                  <button
                    type="button"
                    onClick={onRetryLoadVideos}
                    className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-bold shrink-0"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            {myVideos.length === 0 ? (
              videosLoading ? (
                <div className="rounded-2xl border border-zinc-900 bg-zinc-950 p-10 text-center flex flex-col items-center justify-center gap-2.5">
                  <Loader2 className="h-6 w-6 animate-spin text-[#A78BFA]" />
                  <p className="text-sm font-semibold text-white">Loading your videos...</p>
                </div>
              ) : (
                <div className="rounded-2xl border border-zinc-900 bg-zinc-950 p-10 text-center space-y-3">
                  <p className="text-sm font-semibold text-white">
                    {videosError ? videosError : 'No videos posted yet'}
                  </p>
                  <p className="text-xs text-zinc-400">
                    {videosError
                      ? 'Could not refresh your posts right now. Check your network and retry.'
                      : 'Tap + Create in the bottom navigation or paste a video link to save it to your account!'}
                  </p>
                  {videosError && onRetryLoadVideos ? (
                    <button
                      type="button"
                      onClick={onRetryLoadVideos}
                      className="mx-auto min-h-[42px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <RefreshCw className="h-4 w-4" />
                      Retry
                    </button>
                  ) : (
                    onOpenAddVideoUrl && (
                      <button
                        type="button"
                        onClick={onOpenAddVideoUrl}
                        className="mx-auto min-h-[42px] px-4 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Link2 className="h-4 w-4" />
                        Add Video Link
                      </button>
                    )
                  )}
                </div>
              )
            ) : (
              <div className="space-y-4">
              {myCreatedVideos.length > 0 && (
                <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                      <BarChart3 className="h-4 w-4 text-[#A78BFA]" />
                      Creator Analytics ({myCreatedVideos.length} videos)
                    </h3>
                    <span className="text-[11px] text-zinc-400">Live metrics</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-left">
                    <div className="rounded-xl bg-zinc-900/80 border border-zinc-800/80 p-2.5">
                      <p className="text-[11px] text-zinc-400">Views</p>
                      <p className="font-mono text-base font-extrabold text-white tabular-nums">
                        {totalViews.toLocaleString()}
                      </p>
                    </div>
                    <div className="rounded-xl bg-zinc-900/80 border border-zinc-800/80 p-2.5">
                      <p className="text-[11px] text-zinc-400">Watch Time</p>
                      <p className="font-mono text-base font-extrabold text-white tabular-nums">
                        {watchTimeFormatted}
                      </p>
                    </div>
                    <div className="rounded-xl bg-zinc-900/80 border border-zinc-800/80 p-2.5">
                      <p className="text-[11px] text-zinc-400">Avg Completion</p>
                      <p className="font-mono text-base font-extrabold text-emerald-400 tabular-nums">
                        {avgCompletionPct}%
                      </p>
                    </div>
                    <div className="rounded-xl bg-zinc-900/80 border border-zinc-800/80 p-2.5">
                      <p className="text-[11px] text-zinc-400">Total Likes</p>
                      <p className="font-mono text-base font-extrabold text-rose-400 tabular-nums">
                        {totalLikes.toLocaleString()}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2.5">
                {myVideos.map((vid) => (
                  <div
                    key={vid.id}
                    className="relative aspect-[9/16] rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 group"
                  >
                    <button
                      type="button"
                      onClick={() => onWatchVideos(vid.id)}
                      aria-label={`Watch ${vid.title}`}
                      className="h-full w-full block text-left"
                    >
                      {vid.coverUrl ? (
                        <img
                          src={getLiteImageUrl(vid.coverUrl, dataSaver)}
                          alt={vid.title}
                          loading="lazy"
                          decoding="async"
                          className={`h-full w-full object-cover group-hover:scale-105 transition-transform duration-300 ${getFilterClassName(vid.filterId)}`}
                          referrerPolicy="no-referrer"
                        />
                      ) : vid.isVideoFile ? (
                        dataSaver ? (
                          <div className="h-full w-full bg-gradient-to-br from-zinc-900 via-zinc-950 to-[#2E1065]/45 flex items-center justify-center">
                            <Play className="h-6 w-6 text-white/75" />
                          </div>
                        ) : (
                          <video
                            src={vid.mediaUrl}
                            muted
                            playsInline
                            preload="metadata"
                            className={`h-full w-full object-cover ${getFilterClassName(vid.filterId)}`}
                          />
                        )
                      ) : (
                        <img
                          src={getLiteImageUrl(vid.mediaUrl, dataSaver)}
                          alt={vid.title}
                          loading="lazy"
                          decoding="async"
                          className={`h-full w-full object-cover group-hover:scale-105 transition-transform duration-300 ${getFilterClassName(vid.filterId)}`}
                          referrerPolicy="no-referrer"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
                      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] font-semibold text-white tabular-nums">
                        <span className="flex items-center gap-1">
                          <Eye className="h-3 w-3 text-[#C4B5FD]" />
                          {(vid.viewsCount || 0).toLocaleString()}
                        </span>
                        <span className="flex items-center gap-1">
                          <Heart className="h-3 w-3" />
                          {vid.likesCount}
                        </span>
                      </div>
                    </button>
                    {vid.creatorId !== currentUser.id ? (
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-amber-400 text-[10px] font-extrabold text-zinc-950 pointer-events-none">
                        Reposted
                      </span>
                    ) : (
                      <>
                        {vid.isBoosted ? (
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#FF8A00] text-[10px] font-extrabold text-black flex items-center gap-1 pointer-events-none">
                            <Rocket className="h-3 w-3" />
                            Boosted
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenBoost(vid.id)}
                            className="absolute top-2 right-2 px-2 py-1 rounded-lg bg-[#FF8A00] hover:bg-orange-400 text-[10px] font-extrabold text-black flex items-center gap-1 z-10 shadow-md"
                          >
                            <Rocket className="h-3 w-3" />
                            Boost
                          </button>
                        )}
                        {(onEditVideo || onDeleteOwnVideo) && (
                          <div className="absolute top-2 left-2 flex items-center gap-1 z-10">
                            {onEditVideo && !vid.isBoosted && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingVideo(vid);
                                  setEditVidCaption(vid.caption || '');
                                  setEditVidHashtags((vid.hashtags || []).join(' '));
                                  setEditVidCategory(vid.category || 'Dance');
                                  setEditVidPrivacy(vid.privacy || 'Everyone');
                                }}
                                aria-label="Edit video"
                                className="h-7 w-7 rounded-lg bg-black/75 border border-white/15 flex items-center justify-center text-white hover:bg-[#7C3AED]"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {onDeleteOwnVideo && (
                              <button
                                type="button"
                                onClick={() => setDeletingVideoId(vid.id)}
                                aria-label="Delete video"
                                className="h-7 w-7 rounded-lg bg-black/75 border border-white/15 flex items-center justify-center text-red-400 hover:bg-red-600 hover:text-white"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
            )}
          </div>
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
                  onClick={() => onWatchVideos(vid.id)}
                  className="relative aspect-[9/16] rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 text-left group"
                >
                  {vid.coverUrl ? (
                    <img
                      src={getLiteImageUrl(vid.coverUrl, dataSaver)}
                      alt={vid.title}
                      loading="lazy"
                      decoding="async"
                      className={`h-full w-full object-cover group-hover:scale-105 transition-transform duration-300 ${getFilterClassName(vid.filterId)}`}
                      referrerPolicy="no-referrer"
                    />
                  ) : vid.isVideoFile ? (
                    dataSaver ? (
                      <div className="h-full w-full bg-gradient-to-br from-zinc-900 via-zinc-950 to-[#2E1065]/45 flex items-center justify-center">
                        <Play className="h-6 w-6 text-white/75" />
                      </div>
                    ) : (
                      <video
                        src={vid.mediaUrl}
                        muted
                        playsInline
                        preload="metadata"
                        className={`h-full w-full object-cover ${getFilterClassName(vid.filterId)}`}
                      />
                    )
                  ) : (
                    <img
                      src={vid.mediaUrl}
                      alt={vid.title}
                      loading="lazy"
                      decoding="async"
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

              {/* Services & Pricing List */}
              <div className="space-y-3 pt-2 border-t border-zinc-900">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-white">
                    BUSINESS Services &amp; Rates ({bizServices.length})
                  </p>
                  <span className="text-[11px] text-zinc-400">Shown on your BUSINESS tab</span>
                </div>

                {bizServices.length > 0 && (
                  <div className="space-y-2">
                    {bizServices.map((svc) => (
                      <div
                        key={svc.id}
                        className="rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 py-2.5 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-xs font-bold text-white">{svc.title}</p>
                            <span className="text-[11px] font-mono font-bold text-[#FF8A00]">
                              {svc.priceLabel}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-400 mt-0.5">{svc.description}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveServiceItem(svc.id)}
                          aria-label={`Remove service ${svc.title}`}
                          className="h-7 w-7 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-red-400 flex items-center justify-center shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-3 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newSvcTitle}
                      onChange={(e) => setNewSvcTitle(e.target.value)}
                      placeholder="Service name (e.g. Video Shoot)"
                      className="w-full min-h-[40px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                    />
                    <input
                      type="text"
                      value={newSvcPrice}
                      onChange={(e) => setNewSvcPrice(e.target.value)}
                      placeholder="Price (e.g. UGX 150,000)"
                      className="w-full min-h-[40px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newSvcDesc}
                      onChange={(e) => setNewSvcDesc(e.target.value)}
                      placeholder="Short service details (optional)"
                      className="flex-1 min-h-[40px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                    />
                    <button
                      type="button"
                      onClick={handleAddServiceItem}
                      className="min-h-[40px] px-3.5 rounded-xl bg-[#FF8A00] hover:bg-orange-400 text-black font-extrabold text-xs flex items-center gap-1 shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </div>
                </div>
              </div>

              {bizError && (
                <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 px-3.5 py-2.5 text-xs text-zinc-200">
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
          /* My Earnings, Creator Rewards & Cash Out Section */
          <div className="space-y-4">
            {/* Creator Rewards Real Database Stats */}
            <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                  <BarChart3 className="h-4 w-4 text-[#FF8A00]" />
                  Creator Rewards (Real Database Metrics)
                </h3>
                <span className="text-[11px] text-zinc-400">Unique views only · No loop inflation</span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-left">
                <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5">
                  <p className="text-[10px] text-zinc-400">Unique Views</p>
                  <p className="font-mono text-sm font-extrabold text-white tabular-nums">{totalViews.toLocaleString()}</p>
                </div>
                <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5">
                  <p className="text-[10px] text-zinc-400">Likes</p>
                  <p className="font-mono text-sm font-extrabold text-rose-400 tabular-nums">{totalLikes.toLocaleString()}</p>
                </div>
                <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5">
                  <p className="text-[10px] text-zinc-400">Comments</p>
                  <p className="font-mono text-sm font-extrabold text-emerald-400 tabular-nums">{totalComments.toLocaleString()}</p>
                </div>
                <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5">
                  <p className="text-[10px] text-zinc-400">Shares</p>
                  <p className="font-mono text-sm font-extrabold text-sky-400 tabular-nums">{totalShares.toLocaleString()}</p>
                </div>
                <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5">
                  <p className="text-[10px] text-zinc-400">Followers</p>
                  <p className="font-mono text-sm font-extrabold text-[#C4B5FD] tabular-nums">{currentUser.followersCount.toLocaleString()}</p>
                </div>
                <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5">
                  <p className="text-[10px] text-zinc-400">Enquiries</p>
                  <p className="font-mono text-sm font-extrabold text-[#FF8A00] tabular-nums">{myEnquiriesCount.toLocaleString()}</p>
                </div>
              </div>
            </div>

            {/* Real Flutterwave Balance Card */}
            <div className="rounded-2xl bg-gradient-to-r from-[#7C3AED]/20 via-zinc-950 to-[#FF8A00]/15 border border-[#7C3AED]/40 p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-zinc-300">
                  Real Gift Balance
                </p>
                <p className="font-mono text-2xl font-extrabold text-emerald-400 tabular-nums mt-0.5">
                  {formatMoneyFromUgx(realEarningsUgx, currentUser.country)}
                </p>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Credited from verified real-money Live Gifts only
                </p>
              </div>
              <Receipt className="h-7 w-7 text-[#FF8A00] shrink-0" />
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-2xl bg-zinc-950 border border-emerald-500/40 p-4">
                <div className="flex items-center justify-between text-xs text-emerald-300 font-semibold">
                  <span>Earnings</span>
                  <Gem className="h-4 w-4 text-emerald-400" />
                </div>
                <p className="font-mono text-2xl font-extrabold text-white mt-1.5 tabular-nums">
                  {walletLoading ? '...' : `${earnedCoins.toLocaleString()} Coins`}
                </p>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  From gifts received (separate from spendable coins)
                </p>
              </div>

              <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-4">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Earnings Value</span>
                  <Wallet className="h-4 w-4 text-emerald-400" />
                </div>
                <p className="font-mono text-xl sm:text-2xl font-extrabold text-emerald-400 mt-1.5 tabular-nums">
                  {formatMoneyFromUgx(earningsUgx, currentUser.country)}
                </p>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  1 Coin = {formatMoneyFromUgx(UGX_PER_COIN, currentUser.country)}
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
                  <span>Spendable Coins</span>
                  <Gift className="h-4 w-4 text-amber-400" />
                </div>
                <div className="flex items-center justify-between gap-2 mt-1.5">
                  <p className="font-mono text-xl sm:text-2xl font-extrabold text-amber-300 tabular-nums">
                    {walletLoading
                      ? '...'
                      : `${(walletError ? 0 : (currentUser.coins ?? 0)).toLocaleString()} Coins`}
                  </p>
                  {walletError && !walletLoading && onRefreshWallet && (
                    <button
                      type="button"
                      onClick={() => onRefreshWallet()}
                      className="px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[10px] font-bold text-amber-300 shrink-0"
                    >
                      Retry
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  For sending live gifts ({currentUser.totalGiftsReceived} received)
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
                            : item.status === 'Rejected'
                            ? 'bg-red-500/15 text-red-300 border border-red-500/30'
                            : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                        }`}
                      >
                        {item.status === 'Rejected' ? 'Rejected · Returned' : item.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Real Flutterwave Transaction History */}
            <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-[#FF8A00]" />
                  Payment Receipts
                </h3>
                <span className="text-xs text-zinc-400 tabular-nums">
                  {myReceipts.length} {myReceipts.length === 1 ? 'receipt' : 'receipts'}
                </span>
              </div>
              {myReceipts.length === 0 ? (
                <p className="text-xs text-zinc-500 py-3 text-center">
                  No real-money transactions yet.
                </p>
              ) : (
                <div className="divide-y divide-zinc-900">
                  {myReceipts.map((r) => (
                    <div
                      key={r.id}
                      className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">
                          {r.targetLabel || r.purpose.toUpperCase()} · {r.method}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                          Ref: {r.txRef} · {r.createdAt}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono text-xs font-bold text-white tabular-nums">
                          {r.amountLocal.toLocaleString()} {r.currency}
                        </p>
                        <span
                          className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            r.status === 'successful'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : r.status === 'failed'
                              ? 'bg-red-500/15 text-red-300'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {r.status}
                        </span>
                      </div>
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
                <UserAvatar
                  src={editAvatar}
                  name={editName}
                  email={currentUser.email}
                  className="h-16 w-16 rounded-full object-cover border-2 border-[#7C3AED] shrink-0"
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
                  value={editCountry || 'Uganda'}
                  onChange={(e) => setEditCountry(e.target.value as CountryCode)}
                  className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                >
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c} className="bg-zinc-900 text-white">
                      {getCountryFlag(c)} {c} ({COUNTRY_CONFIGS[c].currency})
                    </option>
                  ))}
                  {WORLD_COUNTRIES.filter((wc) => !COUNTRIES.includes(wc.name)).map((wc) => (
                    <option key={wc.name} value={wc.name} className="bg-zinc-900 text-white">
                      {wc.flag} {wc.name} (USD)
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
                <div className="h-14 w-14 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
                  <Clock className="h-8 w-8 text-amber-400" />
                </div>
                <div>
                  <h4 className="font-display text-lg font-extrabold text-white">
                    Cash Out Request Sent!
                  </h4>
                  <p className="text-sm text-zinc-300 mt-1">
                    Pending Admin approval. Once approved, money will be sent to your MoMo.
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
                  <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 px-3.5 py-2.5 text-xs text-zinc-200">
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

      {/* Full Settings, Safety, Privacy, Notifications, Interests & Admin Modal */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-zinc-950 border-t sm:border border-zinc-800 p-5 max-h-[88dvh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-900">
              <div className="flex items-center gap-2">
                {settingsView !== 'menu' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsView('menu');
                      setAdminLoginError(null);
                      setPasswordStatus(null);
                      setDeleteAccountError(null);
                    }}
                    aria-label="Back to settings"
                    className="h-8 w-8 rounded-lg bg-zinc-900 flex items-center justify-center text-zinc-300 hover:text-white"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                )}
                <h3 className="font-display text-base font-bold text-white">
                  {settingsView === 'admin-login'
                    ? 'Admin Login'
                    : settingsView === 'privacy'
                    ? 'Privacy Controls'
                    : settingsView === 'security'
                    ? 'Security & Password'
                    : settingsView === 'notifications'
                    ? 'Notification Preferences'
                    : settingsView === 'interests'
                    ? 'Content & Manage Interests'
                    : settingsView === 'hidden-blocked'
                    ? 'Blocked & Hidden Accounts'
                    : settingsView === 'help-about'
                    ? 'Help & About SPARK'
                    : 'Settings'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                aria-label="Close settings"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {settingsNotice && (
              <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-3.5 py-2 text-xs text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{settingsNotice}</span>
              </div>
            )}

            {settingsView === 'menu' ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowSettingsModal(false);
                    openEditProfile();
                  }}
                  className="w-full p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 hover:border-zinc-700 flex items-center justify-between text-left"
                >
                  <div>
                    <p className="text-sm font-semibold text-white">Account &amp; Edit Profile</p>
                    <p className="text-xs text-zinc-400">
                      {currentUser.handle} · {getCountryFlag(currentUser.country)} {countryCfg.country} ({countryCfg.currency})
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-500" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowSettingsModal(false);
                    setActiveTab('business');
                  }}
                  className="w-full p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 hover:border-zinc-700 flex items-center justify-between text-left"
                >
                  <div>
                    <p className="text-sm font-semibold text-white">BUSINESS Showcase</p>
                    <p className="text-xs text-zinc-400">Location, services, rates &amp; 10 photos</p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-500" />
                </button>

                <button
                  type="button"
                  onClick={() => setSettingsView('privacy')}
                  className="w-full p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 hover:border-zinc-700 flex items-center justify-between text-left"
                >
                  <div className="flex items-center gap-2.5">
                    <Lock className="h-4 w-4 text-[#A78BFA] shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-white">Privacy</p>
                      <p className="text-xs text-zinc-400">Comments, messages, downloads &amp; account visibility</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-500" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPasswordStatus(null);
                    setOldPasswordInput('');
                    setNewPasswordInput('');
                    setSettingsView('security');
                  }}
                  className="w-full p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 hover:border-zinc-700 flex items-center justify-between text-left"
                >
                  <div className="flex items-center gap-2.5">
                    <KeyRound className="h-4 w-4 text-[#A78BFA] shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-white">Security</p>
                      <p className="text-xs text-zinc-400">Change password &amp; account protection</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-500" />
                </button>

                <button
                  type="button"
                  onClick={() => setSettingsView('notifications')}
                  className="w-full p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 hover:border-zinc-700 flex items-center justify-between text-left"
                >
                  <div className="flex items-center gap-2.5">
                    <Bell className="h-4 w-4 text-[#A78BFA] shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-white">Notifications</p>
                      <p className="text-xs text-zinc-400">Likes, comments, enquiries, gifts &amp; milestones</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-500" />
                </button>

                {/* Data Saver Mode */}
                <button
                  type="button"
                  onClick={() => onToggleDataSaver?.()}
                  className="w-full p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 hover:border-zinc-700 flex items-center justify-between gap-3 text-left"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-white">Data Saver (Lite Mode)</p>
                      {liteBadgeLabel && (
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] font-bold text-amber-300">
                          {liteBadgeLabel}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-400">
                      {isDataSaverAuto
                        ? 'Auto on 2G/3G & Save-Data · 240p/360p streaming, tap-to-play & 360p uploads'
                        : 'Saved manual choice · 240p/360p streaming, tap-to-play & 360p uploads'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isDataSaverAuto && onResetDataSaverAuto && (
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation();
                          onResetDataSaverAuto();
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            onResetDataSaverAuto();
                          }
                        }}
                        className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[10px] font-semibold text-zinc-200 border border-zinc-700"
                      >
                        Use Auto
                      </span>
                    )}
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                        dataSaver
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {dataSaver ? 'ON' : 'OFF'}
                    </span>
                  </div>
                </button>

                {/* Appearance Theme */}
                <div className="p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 space-y-2">
                  <p className="text-sm font-semibold text-white flex items-center gap-2">
                    <Palette className="h-4 w-4 text-[#A78BFA]" />
                    Appearance
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'dark', label: 'Dark' },
                        { id: 'amoled', label: 'AMOLED' },
                        { id: 'purple', label: 'SPARK Purple' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateProfile({ appearanceTheme: opt.id })}
                        className={`min-h-[36px] rounded-xl text-xs font-bold border transition-colors ${
                          currentTheme === opt.id
                            ? 'bg-[#7C3AED] border-[#7C3AED] text-white'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setHiddenInfo(getBlockedAndHiddenIds());
                    setSettingsView('hidden-blocked');
                  }}
                  className="w-full p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 hover:border-zinc-700 flex items-center justify-between text-left"
                >
                  <div className="flex items-center gap-2.5">
                    <ShieldBan className="h-4 w-4 text-amber-400 shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-white">Blocked &amp; Hidden Accounts</p>
                      <p className="text-xs text-zinc-400">
                        {blockedUsersList.length} blocked · {hiddenInfo.hiddenCreatorIds.length} hidden
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-500" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const prefs = loadRecommendationPreferences();
                    setSelectedInterests(
                      currentUser.preferredInterests && currentUser.preferredInterests.length > 0
                        ? currentUser.preferredInterests
                        : prefs.preferredCategories
                    );
                    setSettingsView('interests');
                  }}
                  className="w-full p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 hover:border-zinc-700 flex items-center justify-between text-left"
                >
                  <div className="flex items-center gap-2.5">
                    <SlidersHorizontal className="h-4 w-4 text-[#FF8A00] shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-white">Content Preferences &amp; Manage Interests</p>
                      <p className="text-xs text-zinc-400">Tune For You categories or reset algorithm</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-500" />
                </button>

                <button
                  type="button"
                  onClick={() => setSettingsView('help-about')}
                  className="w-full p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 hover:border-zinc-700 flex items-center justify-between text-left"
                >
                  <div className="flex items-center gap-2.5">
                    <HelpCircle className="h-4 w-4 text-zinc-300 shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-white">Help &amp; About SPARK</p>
                      <p className="text-xs text-zinc-400">Safety center, spam protection &amp; app info</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-500" />
                </button>

                {/* Discreet Admin Login Entry inside Settings */}
                <div className="pt-2 border-t border-zinc-900 space-y-2">
                  {isAdmin ? (
                    <div className="p-3.5 rounded-2xl bg-[#7C3AED]/15 border border-[#7C3AED]/40 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-xs font-bold text-[#C4B5FD]">
                            Admin Session Active
                          </p>
                          <p className="text-[11px] text-zinc-300">{adminEmail}</p>
                        </div>
                        <ShieldCheck className="h-4 w-4 text-[#A78BFA]" />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setShowSettingsModal(false);
                            onOpenAdminDashboard();
                          }}
                          className="min-h-[38px] rounded-xl bg-[#7C3AED] text-white text-xs font-bold"
                        >
                          Open Dashboard
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onAdminLogout();
                            setShowSettingsModal(false);
                          }}
                          className="min-h-[38px] rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-300 text-xs font-semibold"
                        >
                          Sign out Admin
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAdminEmailInput('');
                        setAdminPasswordInput('');
                        setShowAdminPassword(false);
                        setAdminLoginError(null);
                        setSettingsView('admin-login');
                      }}
                      className="w-full p-3 rounded-xl bg-zinc-950 hover:bg-zinc-900 border border-zinc-900 flex items-center justify-between text-left text-xs text-zinc-400 hover:text-zinc-200 transition-colors"
                    >
                      <span className="flex items-center gap-2">
                        <Lock className="h-3.5 w-3.5 text-zinc-500" />
                        Admin Login
                      </span>
                      <ChevronRight className="h-4 w-4 text-zinc-600" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSettingsModal(false);
                      onLogout();
                    }}
                    className="min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 hover:border-red-500/40 text-xs font-semibold text-zinc-200 flex items-center justify-center gap-1.5"
                  >
                    <LogOut className="h-4 w-4" />
                    Log out
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteAccountError(null);
                      setShowDeleteAccountConfirm(true);
                    }}
                    className="min-h-[44px] rounded-xl bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 text-xs font-semibold text-red-300 flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete Account
                  </button>
                </div>
              </div>
            ) : settingsView === 'privacy' ? (
              <div className="space-y-3">
                {(
                  [
                    {
                      key: 'privateAccount',
                      title: 'Private Account',
                      desc: 'Only approved followers can message or see private content',
                      val: privacySettings.privateAccount,
                    },
                    {
                      key: 'allowComments',
                      title: 'Allow Comments on My Videos',
                      desc: 'Viewers can post comments on your videos',
                      val: privacySettings.allowComments,
                    },
                    {
                      key: 'allowDownloads',
                      title: 'Allow Video Downloads',
                      desc: 'Allow viewers to save your videos to gallery',
                      val: privacySettings.allowDownloads,
                    },
                  ] as const
                ).map((row) => (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() =>
                      onUpdateProfile({
                        privacySettings: {
                          ...privacySettings,
                          [row.key]: !row.val,
                        },
                      })
                    }
                    className="w-full p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 flex items-center justify-between gap-3 text-left"
                  >
                    <div>
                      <p className="text-sm font-semibold text-white">{row.title}</p>
                      <p className="text-xs text-zinc-400">{row.desc}</p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                        row.val
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {row.val ? 'ON' : 'OFF'}
                    </span>
                  </button>
                ))}

                <div className="p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 space-y-2">
                  <p className="text-sm font-semibold text-white">Who Can Send Messages &amp; Enquiries</p>
                  <div className="grid grid-cols-2 gap-2">
                    {(['everyone', 'followers'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() =>
                          onUpdateProfile({
                            privacySettings: {
                              ...privacySettings,
                              allowMessagesFrom: mode,
                            },
                          })
                        }
                        className={`min-h-[38px] rounded-xl text-xs font-bold border capitalize ${
                          privacySettings.allowMessagesFrom === mode
                            ? 'bg-[#7C3AED] border-[#7C3AED] text-white'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : settingsView === 'security' ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setPasswordStatus(null);
                  if (!onChangePassword) return;
                  if (newPasswordInput.trim().length < 4) {
                    setPasswordStatus({ type: 'err', text: 'New password must be at least 4 characters.' });
                    return;
                  }
                  setPasswordBusy(true);
                  const err = await onChangePassword(oldPasswordInput, newPasswordInput);
                  setPasswordBusy(false);
                  if (err) {
                    setPasswordStatus({ type: 'err', text: err });
                  } else {
                    setOldPasswordInput('');
                    setNewPasswordInput('');
                    setPasswordStatus({ type: 'ok', text: 'Password updated securely.' });
                  }
                }}
                className="space-y-3.5"
              >
                <div className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-3.5 text-xs text-zinc-300 space-y-1">
                  <p className="font-bold text-white flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    Secure Authentication &amp; Spam Protection
                  </p>
                  <p className="text-zinc-400">
                    Passwords are hashed with scrypt on the server. MoMo PINs are never saved by SPARK.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Current Password
                  </label>
                  <input
                    type="password"
                    required
                    value={oldPasswordInput}
                    onChange={(e) => setOldPasswordInput(e.target.value)}
                    placeholder="Enter current password"
                    className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    New Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={newPasswordInput}
                    onChange={(e) => setNewPasswordInput(e.target.value)}
                    placeholder="Choose new password (min 4 chars)"
                    className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>

                {passwordStatus && (
                  <div
                    className={`rounded-xl px-3.5 py-2 text-xs ${
                      passwordStatus.type === 'ok'
                        ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                        : 'bg-zinc-900 border border-zinc-700/80 text-zinc-200'
                    }`}
                  >
                    {passwordStatus.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={passwordBusy}
                  className="w-full min-h-[44px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white text-xs font-bold"
                >
                  {passwordBusy ? 'Updating...' : 'Update Password'}
                </button>
              </form>
            ) : settingsView === 'notifications' ? (
              <div className="space-y-2.5">
                {(() => {
                  const allowNotifications = notifPrefs.masterEnabled !== false;
                  const pushEnv = getPushEnvironmentStatus();
                  return (
                    <>
                      <button
                        type="button"
                        disabled={pushToggleBusy}
                        onClick={async () => {
                          const nextVal = !allowNotifications;
                          setPushStatusError(null);
                          setSettingsNotice(null);
                          if (onToggleMasterNotifications) {
                            setPushToggleBusy(true);
                            try {
                              const res = await onToggleMasterNotifications(nextVal);
                              if (!res.ok) {
                                reportConnectionWeak('Notification preferences', res.error);
                              } else if (res.warning) {
                                if (isTechnicalErrorMessage(res.warning)) {
                                  reportConnectionWeak('Web Push subscribe', res.warning);
                                } else {
                                  setPushStatusError(res.warning);
                                }
                                setSettingsNotice(
                                  nextVal
                                    ? 'In-app notifications saved ON.'
                                    : 'Notifications turned OFF.'
                                );
                              } else {
                                setSettingsNotice(
                                  nextVal
                                    ? 'Notifications and device push alerts enabled.'
                                    : 'Notifications turned off and this device was unsubscribed.'
                                );
                              }
                            } finally {
                              setPushToggleBusy(false);
                            }
                          } else {
                            onUpdateProfile({
                              notificationPrefs: {
                                ...notifPrefs,
                                masterEnabled: nextVal,
                              },
                            });
                          }
                        }}
                        className="w-full p-3.5 rounded-2xl bg-zinc-900/80 border border-zinc-700 disabled:opacity-60 flex items-center justify-between gap-3 text-left"
                      >
                        <div>
                          <p className="text-sm font-bold text-white">
                            Allow Spark to send you notifications
                          </p>
                          <p className="text-xs text-zinc-400 mt-0.5">
                            Saves your alert preference and subscribes this device to Web Push
                          </p>
                        </div>
                        <span
                          className={`px-3 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                            allowNotifications
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {pushToggleBusy ? '...' : allowNotifications ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      {pushStatusError && (
                        <div className="px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700/80">
                          <p className="text-[11px] text-amber-200 leading-relaxed">
                            {pushStatusError}
                          </p>
                        </div>
                      )}

                      <div className="px-3.5 py-2.5 rounded-xl bg-zinc-900/40 border border-zinc-800/80 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-zinc-300">
                            Device Push Status
                          </p>
                          <p className="text-[11px] text-zinc-400 leading-snug mt-0.5">
                            {pushEnv.supported
                              ? pushEnv.permission === 'granted'
                                ? 'Browser permission granted (/sw.js ready)'
                                : pushEnv.permission === 'denied'
                                  ? 'Blocked in browser site settings'
                                  : 'Ready — turn the toggle ON to subscribe'
                              : pushEnv.reason || 'Push is unavailable in this environment'}
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                            pushEnv.supported && pushEnv.permission === 'granted'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : pushEnv.supported
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-zinc-800 text-zinc-300'
                          }`}
                        >
                          {pushEnv.supported && pushEnv.permission === 'granted'
                            ? 'Ready'
                            : pushEnv.supported
                              ? 'Off'
                              : 'Unavailable'}
                        </span>
                      </div>

                      {(
                        [
                          { key: 'messages', label: 'Direct & Business Chat Messages' },
                          { key: 'likes', label: 'Video Likes' },
                          { key: 'comments', label: 'Video Comments & Replies' },
                          { key: 'followers', label: 'New Followers & New Posts' },
                          { key: 'enquiries', label: 'BUSINESS Enquiries & Replies' },
                          { key: 'gifts', label: 'Live Gifts' },
                          { key: 'live', label: 'Accounts Going Live' },
                        ] as const
                      ).map((item) => {
                        const enabled = notifPrefs[item.key] !== false;
                        return (
                          <button
                            key={item.key}
                            type="button"
                            disabled={!allowNotifications}
                            onClick={() =>
                              onUpdateProfile({
                                notificationPrefs: {
                                  ...notifPrefs,
                                  [item.key]: !enabled,
                                },
                              })
                            }
                            className={`w-full p-3 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between text-left transition-opacity ${
                              !allowNotifications ? 'opacity-45 cursor-not-allowed' : ''
                            }`}
                          >
                            <span className="text-xs font-semibold text-white">{item.label}</span>
                            <span
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                                enabled && allowNotifications
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                  : 'bg-zinc-800 text-zinc-400'
                              }`}
                            >
                              {enabled && allowNotifications ? 'ON' : 'OFF'}
                            </span>
                          </button>
                        );
                      })}
                    </>
                  );
                })()}
              </div>
            ) : settingsView === 'interests' ? (
              <div className="space-y-4">
                <p className="text-xs text-zinc-400">
                  Select categories you want to see more often in your For You feed.
                </p>
                <div className="flex flex-wrap gap-2">
                  {CATEGORIES.map((cat) => {
                    const active = selectedInterests.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() =>
                          setSelectedInterests((prev) =>
                            prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
                          )
                        }
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                          active
                            ? 'bg-[#7C3AED] border-[#7C3AED] text-white'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        {cat === 'Business' ? 'BUSINESS' : cat}
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPreferredCategories(selectedInterests);
                      onUpdateProfile({ preferredInterests: selectedInterests });
                      setSettingsNotice('Interests saved! Your For You feed is updated.');
                      window.setTimeout(() => setSettingsNotice(null), 2600);
                    }}
                    className="min-h-[42px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold"
                  >
                    Save Interests
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const fresh = resetRecommendations();
                      setSelectedInterests(fresh.preferredCategories);
                      onUpdateProfile({ preferredInterests: fresh.preferredCategories });
                      setSettingsNotice('For You recommendations reset.');
                      window.setTimeout(() => setSettingsNotice(null), 2600);
                    }}
                    className="min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-700 hover:border-[#FF8A00] text-xs font-bold text-[#FF8A00] flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Reset Recommendations
                  </button>
                </div>
              </div>
            ) : settingsView === 'hidden-blocked' ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <p className="text-xs font-bold text-white">Blocked Accounts ({blockedUsersList.length})</p>
                  {blockedUsersList.length === 0 ? (
                    <p className="text-xs text-zinc-500">No blocked users.</p>
                  ) : (
                    blockedUsersList.map((blockedUser) => (
                      <div
                        key={blockedUser.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-zinc-900 border border-zinc-800 px-3 py-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <UserAvatar
                            src={blockedUser.avatar}
                            name={blockedUser.name}
                            email={blockedUser.email}
                            className="h-7 w-7 rounded-full object-cover shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">{blockedUser.name}</p>
                            <p className="text-[11px] text-zinc-500 truncate">{blockedUser.handle}</p>
                          </div>
                        </div>
                        {onToggleBlockUser && (
                          <button
                            type="button"
                            onClick={() => onToggleBlockUser(blockedUser.id)}
                            className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-[#7C3AED] text-[11px] font-semibold text-white flex items-center gap-1 shrink-0"
                          >
                            <UserCheck className="h-3 w-3" />
                            Unblock
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-2 pt-2 border-t border-zinc-900">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-white">
                      Hidden Creators ({hiddenCreatorsList.length})
                    </p>
                    {hiddenInfo.notInterestedVideoIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const prefs = loadRecommendationPreferences();
                          saveRecommendationPreferences({ ...prefs, notInterestedVideoIds: [] });
                          setHiddenInfo(getBlockedAndHiddenIds());
                        }}
                        className="text-[11px] text-[#A78BFA] font-semibold"
                      >
                        Clear Not Interested ({hiddenInfo.notInterestedVideoIds.length})
                      </button>
                    )}
                  </div>
                  {hiddenCreatorsList.length === 0 ? (
                    <p className="text-xs text-zinc-500">No hidden creators.</p>
                  ) : (
                    hiddenCreatorsList.map((hc) => (
                      <div
                        key={hc.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-zinc-900 border border-zinc-800 px-3 py-2"
                      >
                        <span className="text-xs font-semibold text-white truncate">{hc.name}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const prefs = loadRecommendationPreferences();
                            saveRecommendationPreferences({
                              ...prefs,
                              hiddenCreatorIds: prefs.hiddenCreatorIds.filter((id) => id !== hc.id),
                            });
                            setHiddenInfo(getBlockedAndHiddenIds());
                          }}
                          className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-[#7C3AED] text-[11px] font-semibold text-white"
                        >
                          Unhide
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : settingsView === 'help-about' ? (
              <div className="space-y-3 text-xs text-zinc-300">
                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5 space-y-1.5">
                  <p className="font-bold text-white flex items-center gap-1.5">
                    <Info className="h-4 w-4 text-[#A78BFA]" />
                    About SPARK
                  </p>
                  <p className="text-zinc-400 leading-relaxed">
                    SPARK connects creators, workers, and local businesses with vertical video, Live Streaming, Live gifts &amp; boost, and direct BUSINESS enquiries.
                  </p>
                </div>
                <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5 space-y-1.5">
                  <p className="font-bold text-white flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    Safety &amp; Spam Protection
                  </p>
                  <p className="text-zinc-400 leading-relaxed">
                    Use Report Video, Report Account, Hide Creator, or Block Creator anytime. All reports go directly to SPARK moderation.
                  </p>
                </div>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setAdminSubmitting(true);
                  setAdminLoginError(null);
                  try {
                    if (adminMode === 'claim' && onAdminClaim) {
                      const err = await onAdminClaim(adminEmailInput, adminPasswordInput);
                      if (err) {
                        if (isTechnicalErrorMessage(err)) {
                          reportConnectionWeak('Admin claim', err);
                        } else {
                          setAdminLoginError(err);
                        }
                      } else {
                        setAdminPasswordInput('');
                        setShowSettingsModal(false);
                      }
                    } else {
                      const res = await onAdminLogin(adminEmailInput, adminPasswordInput);
                      if (res.canClaimFirstRun) {
                        setAdminMode('claim');
                      }
                      if (res.error) {
                        if (isTechnicalErrorMessage(res.error)) {
                          reportConnectionWeak('Admin login', res.error);
                        } else {
                          setAdminLoginError(res.error);
                        }
                      } else {
                        setAdminPasswordInput('');
                        setShowSettingsModal(false);
                      }
                    }
                  } finally {
                    setAdminSubmitting(false);
                  }
                }}
                className="space-y-4 pt-1"
              >
                <p className="text-xs text-zinc-400 leading-relaxed">
                  {adminMode === 'claim'
                    ? 'First-time SPARK Admin setup: enter your authorized administrator email and choose an Admin password (min 8 chars).'
                    : 'Enter your authorized SPARK Administrator email and password to unlock the Admin Dashboard.'}
                </p>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                    Admin Email
                  </label>
                  <input
                    type="email"
                    autoFocus
                    required
                    value={adminEmailInput}
                    onChange={(e) => {
                      setAdminEmailInput(e.target.value);
                      setAdminLoginError(null);
                    }}
                    placeholder="Enter admin email..."
                    className="w-full min-h-[46px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                    {adminMode === 'claim' ? 'Create Admin Password (min 8 chars)' : 'Admin Password'}
                  </label>
                  <div className="relative">
                    <input
                      type={showAdminPassword ? 'text' : 'password'}
                      required
                      minLength={adminMode === 'claim' ? 8 : 1}
                      value={adminPasswordInput}
                      onChange={(e) => {
                        setAdminPasswordInput(e.target.value);
                        setAdminLoginError(null);
                      }}
                      placeholder={
                        adminMode === 'claim'
                          ? 'Choose a strong admin password...'
                          : 'Enter admin password...'
                      }
                      className="w-full min-h-[46px] rounded-xl bg-zinc-900 border border-zinc-800 pl-3.5 pr-11 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPassword((v) => !v)}
                      aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white"
                    >
                      {showAdminPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {adminLoginError && (
                  <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 px-3.5 py-2.5 text-xs text-zinc-200">
                    {adminLoginError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={adminSubmitting}
                  className="w-full min-h-[46px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {adminSubmitting
                    ? 'Verifying...'
                    : adminMode === 'claim'
                    ? 'Set Initial Admin Password'
                    : 'Login as Admin'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Delete Account Confirmation Modal */}
      {showDeleteAccountConfirm && (
        <div className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-white">
              Delete SPARK Account?
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              This permanently removes your profile, videos, and session from SPARK.
            </p>
            {deleteAccountError && (
              <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 px-3 py-2 text-xs text-zinc-200">
                {deleteAccountError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setShowDeleteAccountConfirm(false)}
                className="min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteAccountBusy}
                onClick={async () => {
                  if (!onDeleteAccount) return;
                  setDeleteAccountBusy(true);
                  setDeleteAccountError(null);
                  const err = await onDeleteAccount();
                  setDeleteAccountBusy(false);
                  if (err) {
                    if (isTechnicalErrorMessage(err)) {
                      reportConnectionWeak('Delete account', err);
                    } else {
                      setDeleteAccountError(err);
                    }
                  } else {
                    setShowDeleteAccountConfirm(false);
                    setShowSettingsModal(false);
                  }
                }}
                className="min-h-[44px] rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-60 text-xs font-bold text-white"
              >
                {deleteAccountBusy ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Own Video Modal */}
      {editingVideo && onEditVideo && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-zinc-950 border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Edit3 className="h-4 w-4 text-[#A78BFA]" />
                Edit Video
              </h3>
              <button
                type="button"
                onClick={() => setEditingVideo(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!editVidCaption.trim()) return;
                setSavingVideoEdit(true);
                const parsedTags = editVidHashtags
                  .split(/\s+/)
                  .map((t) => t.trim())
                  .filter(Boolean)
                  .map((t) => (t.startsWith('#') ? t : `#${t}`));
                await onEditVideo(editingVideo.id, {
                  caption: editVidCaption.trim(),
                  hashtags: parsedTags,
                  category: editVidCategory,
                  privacy: editVidPrivacy,
                });
                setSavingVideoEdit(false);
                setEditingVideo(null);
              }}
              className="space-y-3"
            >
              <textarea
                rows={3}
                value={editVidCaption}
                onChange={(e) => setEditVidCaption(e.target.value)}
                placeholder="Caption..."
                className="w-full rounded-xl bg-zinc-900 border border-zinc-800 p-3 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
              />
              <input
                type="text"
                value={editVidHashtags}
                onChange={(e) => setEditVidHashtags(e.target.value)}
                placeholder="#spark #kampala"
                className="w-full min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={editVidCategory}
                  onChange={(e) => setEditVidCategory(e.target.value as VideoCategory)}
                  className="w-full min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white focus:outline-none focus:border-[#7C3AED]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c === 'Business' ? 'BUSINESS' : c}
                    </option>
                  ))}
                </select>
                <select
                  value={editVidPrivacy}
                  onChange={(e) => setEditVidPrivacy(e.target.value as PrivacySetting)}
                  className="w-full min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white focus:outline-none focus:border-[#7C3AED]"
                >
                  <option value="Everyone">Everyone</option>
                  <option value="Followers">Followers</option>
                  <option value="Only Me">Only me</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={savingVideoEdit}
                className="w-full min-h-[46px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white text-sm font-bold"
              >
                {savingVideoEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Delete Own Video Confirmation Modal */}
      {deletingVideoId && onDeleteOwnVideo && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-white">
              Delete this video?
            </h3>
            <p className="text-xs text-zinc-400">
              This permanently removes the video from SPARK.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDeletingVideoId(null)}
                className="min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={async () => {
                  setDeletingBusy(true);
                  await onDeleteOwnVideo(deletingVideoId);
                  setDeletingBusy(false);
                  setDeletingVideoId(null);
                }}
                className="min-h-[44px] rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-60 text-xs font-bold text-white"
              >
                {deletingBusy ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Following Accounts Modal (with Unfollow Option) */}
      {showFollowingModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-zinc-950 border border-zinc-800 max-h-[82dvh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#A78BFA]" />
                <h3 className="font-display text-base font-bold text-white">
                  Following ({followedUsersList.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowFollowingModal(false)}
                aria-label="Close following modal"
                className="h-9 w-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {followedUsersList.length > 3 && (
              <div className="px-4 pt-3">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={followingSearch}
                    onChange={(e) => setFollowingSearch(e.target.value)}
                    placeholder="Search accounts you follow..."
                    className="w-full min-h-[38px] rounded-xl bg-zinc-900 border border-zinc-800 pl-8 pr-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>
              </div>
            )}

            <div className="p-4 overflow-y-auto space-y-2.5">
              {followedUsersList.length === 0 ? (
                <div className="py-8 text-center space-y-2">
                  <p className="text-sm font-semibold text-white">
                    You aren&apos;t following anyone yet
                  </p>
                  <p className="text-xs text-zinc-400">
                    Follow creators from the video feed or Search to see them here.
                  </p>
                </div>
              ) : filteredFollowedUsersList.length === 0 ? (
                <p className="text-xs text-zinc-400 text-center py-6">
                  No followed accounts matched &ldquo;{followingSearch}&rdquo;.
                </p>
              ) : (
                filteredFollowedUsersList.map((usr) => (
                  <div
                    key={usr.id}
                    className="flex items-center justify-between gap-3 p-2.5 rounded-2xl bg-zinc-900/75 border border-zinc-800"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setShowFollowingModal(false);
                        onOpenCreatorProfile?.(usr.id);
                      }}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <UserAvatar
                        src={usr.avatar}
                        name={usr.name}
                        email={usr.email}
                        hasActiveStatus={Boolean(activeStatusUserIds?.has(usr.id))}
                        onStatusClick={
                          activeStatusUserIds?.has(usr.id) && onOpenStatus
                            ? () => {
                                setShowFollowingModal(false);
                                onOpenStatus(usr.id);
                              }
                            : undefined
                        }
                        className="h-11 w-11 rounded-full object-cover border border-zinc-700 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-bold text-white truncate">
                            {usr.name}
                          </span>
                          <VerifiedBadge
                            followersCount={usr.followersCount}
                            isVerified={usr.isVerified}
                            size="sm"
                          />
                        </div>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {usr.handle} · {usr.followersCount.toLocaleString()} followers
                        </p>
                      </div>
                    </button>

                    {onToggleFollow && (
                      <button
                        type="button"
                        onClick={() => onToggleFollow(usr.id)}
                        className="min-h-[36px] px-3.5 rounded-xl bg-zinc-800 hover:bg-red-600/20 border border-zinc-700 hover:border-red-500/50 text-xs font-bold text-zinc-100 hover:text-red-300 shrink-0 transition-colors"
                      >
                        Unfollow
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
