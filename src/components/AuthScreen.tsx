import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Camera,
  ChevronDown,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  Lock,
  Phone,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { SPARK_LOGO } from '../data/seedData';
import {
  applyDialCodeToPhone,
  COUNTRY_CONFIGS,
  findWorldCountry,
  getCountryFlag,
  getDialCodeForCountry,
  WORLD_COUNTRIES,
} from '../lib/currency';
import {
  FORGOT_PASSWORD_SMS_NOTICE,
  normalizeUgandaPhone,
  PASSWORD_MIN_LENGTH,
  resolveLoginIdentifier,
  stripSyntheticPhoneEmail,
} from '../lib/phoneAuth';
import {
  isSupabaseConfigured,
  signInWithSupabaseEmail,
  signUpWithSupabaseEmail,
  supabase,
} from '../lib/supabase';
import { markPendingSignupPushPrompt } from '../lib/pushNotifications';
import { CountryCode, UserRole } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

export interface AuthActionResult {
  error?: string | null;
  info?: string | null;
}

export interface PendingSignupDraft {
  name: string;
  country: CountryCode;
  phone: string;
  role: UserRole;
  avatarDataUrl?: string;
}

const PENDING_SIGNUP_KEY = 'spark_pending_signup_v1';

export function savePendingSignupDraft(draft: PendingSignupDraft): void {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(draft);
    window.localStorage.setItem(PENDING_SIGNUP_KEY, serialized);
    window.sessionStorage.removeItem(PENDING_SIGNUP_KEY);
  } catch {
    // Ignore storage quota errors
  }
}

export function readPendingSignupDraft(): PendingSignupDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      window.localStorage.getItem(PENDING_SIGNUP_KEY) ||
      window.sessionStorage.getItem(PENDING_SIGNUP_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PendingSignupDraft;
  } catch {
    return null;
  }
}

export function clearPendingSignupDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PENDING_SIGNUP_KEY);
    window.sessionStorage.removeItem(PENDING_SIGNUP_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function readAndClearPendingSignupDraft(): PendingSignupDraft | null {
  const draft = readPendingSignupDraft();
  if (draft) clearPendingSignupDraft();
  return draft;
}

interface AuthScreenProps {
  savedAccountHint?: { name: string; handle: string; phone: string } | null;
  initialMode?: 'login' | 'signup';
  updateNotice?: string | null;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  savedAccountHint,
  initialMode = 'signup',
  updateNotice = null,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [signupStep, setSignupStep] = useState<1 | 2>(1);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  // Step 1 state
  const [name, setName] = useState('');
  const [country, setCountry] = useState<CountryCode>('Uganda');
  const [countryDropdownOpen, setCountryDropdownOpen] = useState(false);
  const [countryFilterActive, setCountryFilterActive] = useState(false);
  const [telephone, setTelephone] = useState('+256 ');
  const [role, setRole] = useState<UserRole>('creator');

  // Step 2 state (Optional profile picture + Phone number + Password)
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [signupPhone, setSignupPhone] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);

  // Log In tab state (Phone number or email + Password)
  const [loginIdentifier, setLoginIdentifier] = useState(
    stripSyntheticPhoneEmail(savedAccountHint?.phone) ||
      (savedAccountHint?.phone && !savedAccountHint.phone.includes('@')
        ? savedAccountHint.phone
        : '')
  );
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Shared UI status
  const [error, setError] = useState<string | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const errorToastTimerRef = useRef<number | null>(null);
  const countryBoxRef = useRef<HTMLDivElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraFileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const showErrorToast = (message: string) => {
    setErrorToast(message);
    if (errorToastTimerRef.current !== null) {
      window.clearTimeout(errorToastTimerRef.current);
    }
    errorToastTimerRef.current = window.setTimeout(() => {
      setErrorToast(null);
      errorToastTimerRef.current = null;
    }, 8000);
  };

  const filteredCountries = useMemo(() => {
    const q = country.trim().toLowerCase();
    if (!q || !countryFilterActive) return WORLD_COUNTRIES;
    return WORLD_COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.dialCode.toLowerCase().includes(q) ||
        c.iso2.toLowerCase() === q
    );
  }, [country, countryFilterActive]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (
        countryBoxRef.current &&
        !countryBoxRef.current.contains(e.target as Node)
      ) {
        setCountryDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const stopCameraStream = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopCameraStream();
      if (errorToastTimerRef.current !== null) {
        window.clearTimeout(errorToastTimerRef.current);
      }
    };
  }, []);

  const handleSelectCountry = (selectedName: string, dialCode?: string) => {
    setCountry(selectedName);
    setCountryDropdownOpen(false);
    setCountryFilterActive(false);
    const code = dialCode || getDialCodeForCountry(selectedName);
    if (code) {
      setTelephone((prev) => applyDialCodeToPhone(prev, code));
    }
    setError(null);
  };

  const handleCountryInputChange = (val: string) => {
    setCountry(val);
    setCountryDropdownOpen(true);
    setCountryFilterActive(true);
    const exactMatch = findWorldCountry(val);
    if (exactMatch) {
      setTelephone((prev) => applyDialCodeToPhone(prev, exactMatch.dialCode));
    }
  };

  const handleStep1Next = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setError(role === 'hirer' ? 'Enter your brand name' : 'Enter your name');
      return;
    }
    if (country.trim().length < 2) {
      setError('Please select or enter your country.');
      return;
    }

    const isUganda = country.trim().toLowerCase() === 'uganda';
    const ugCheck = normalizeUgandaPhone(telephone);
    if (isUganda) {
      if (!ugCheck.ok) {
        setError(ugCheck.error);
        showErrorToast(ugCheck.error);
        return;
      }
      setTelephone(ugCheck.phone);
      setSignupPhone(ugCheck.phone);
    } else {
      const dialCodeDigits = getDialCodeForCountry(country).replace(/[^\d]/g, '');
      const phoneDigits = telephone.replace(/[^\d]/g, '');
      if (
        phoneDigits.length < 7 ||
        (dialCodeDigits && phoneDigits.length <= dialCodeDigits.length + 3)
      ) {
        setError('Please enter a valid telephone number.');
        return;
      }
      setSignupPhone(ugCheck.ok ? ugCheck.phone : telephone.trim());
    }

    setSignupStep(2);
  };

  const applyAvatarSelection = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawDataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 400;
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round((img.width || maxDim) * scale));
          const h = Math.max(1, Math.round((img.height || maxDim) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            setAvatarPreviewUrl(rawDataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          setAvatarPreviewUrl(canvas.toDataURL('image/jpeg', 0.82));
        } catch {
          setAvatarPreviewUrl(rawDataUrl);
        }
      };
      img.onerror = () => setAvatarPreviewUrl(rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const openSelfieCamera = async () => {
    setError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      cameraFileInputRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } },
        audio: false,
      });
      cameraStreamRef.current = stream;
      setCameraOpen(true);
      window.setTimeout(() => {
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
          void cameraVideoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      cameraFileInputRef.current?.click();
    }
  };

  const captureSelfiePhoto = () => {
    const videoEl = cameraVideoRef.current;
    if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) return;
    const size = Math.min(videoEl.videoWidth, videoEl.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const sx = (videoEl.videoWidth - size) / 2;
    const sy = (videoEl.videoHeight - size) / 2;
    ctx.drawImage(videoEl, sx, sy, size, size, 0, 0, 512, 512);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    setAvatarPreviewUrl(dataUrl);
    stopCameraStream();
    setCameraOpen(false);
  };

  const persistSignupDraftIfPresent = (normalizedPhoneOverride?: string) => {
    if (mode !== 'signup') return;
    markPendingSignupPushPrompt();
    savePendingSignupDraft({
      name: name.trim(),
      country: country.trim() || 'Uganda',
      phone: (normalizedPhoneOverride || telephone).trim(),
      role,
      avatarDataUrl:
        avatarPreviewUrl && avatarPreviewUrl.length < 300_000
          ? avatarPreviewUrl
          : undefined,
    });
  };

  const handlePhoneSignup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (submitting) return;
    setError(null);
    setInfoMessage(null);

    const phoneRes = normalizeUgandaPhone(signupPhone);
    if (!phoneRes.ok) {
      setError(phoneRes.error);
      showErrorToast(phoneRes.error);
      return;
    }

    if (signupPassword.length < PASSWORD_MIN_LENGTH) {
      const msg = `Password is too weak. Use at least ${PASSWORD_MIN_LENGTH} characters.`;
      setError(msg);
      showErrorToast(msg);
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      const msg = 'Sign up unavailable: Supabase configuration is missing.';
      setError(msg);
      showErrorToast(msg);
      return;
    }

    setSubmitting(true);
    try {
      persistSignupDraftIfPresent(phoneRes.phone);
      const res = await signUpWithSupabaseEmail({
        email: phoneRes.syntheticEmail,
        password: signupPassword,
        name: name.trim(),
        phone: phoneRes.phone,
        country: country.trim() || 'Uganda',
        role,
        identifierKind: 'phone',
      });
      if (res.error) {
        clearPendingSignupDraft();
        console.error('[SPARK Phone Sign-Up Error]', res.error);
        setError(res.error);
        showErrorToast(res.error);
        return;
      }
      if (res.needsEmailConfirmation && !res.session) {
        clearPendingSignupDraft();
        const msg =
          "Account created, but email confirmation is enabled on Supabase. Disable 'Confirm email' in Supabase Auth settings for instant phone login.";
        setError(msg);
        showErrorToast(msg);
      }
    } catch (err) {
      clearPendingSignupDraft();
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not create your SPARK account. Please try again.';
      console.error('[SPARK Phone Sign-Up Error]', err);
      setError(msg);
      showErrorToast(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePhoneLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (submitting) return;
    setError(null);
    setInfoMessage(null);

    const identifierRes = resolveLoginIdentifier(loginIdentifier);
    if (!identifierRes.ok) {
      setError(identifierRes.error);
      showErrorToast(identifierRes.error);
      return;
    }

    if (!loginPassword) {
      const msg = 'Enter your password.';
      setError(msg);
      showErrorToast(msg);
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      const msg = 'Log in unavailable: Supabase configuration is missing.';
      setError(msg);
      showErrorToast(msg);
      return;
    }

    setSubmitting(true);
    try {
      const res = await signInWithSupabaseEmail({
        email: identifierRes.authEmail,
        password: loginPassword,
        identifierKind: identifierRes.kind,
      });
      if (res.error) {
        console.error('[SPARK Phone Login Error]', res.error);
        setError(res.error);
        showErrorToast(res.error);
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not log in to SPARK. Please try again.';
      console.error('[SPARK Phone Login Error]', err);
      setError(msg);
      showErrorToast(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = () => {
    setError(null);
    setInfoMessage(FORGOT_PASSWORD_SMS_NOTICE);
  };

  const countryConfig = COUNTRY_CONFIGS[country];

  return (
    <div className="min-h-dvh w-full bg-black text-white flex flex-col lg:grid lg:grid-cols-2">
      {/* Desktop Showcase Side */}
      <div className="hidden lg:flex flex-col justify-between p-12 bg-zinc-950 border-r border-zinc-900">
        <div className="flex items-center gap-3">
          <img
            src={SPARK_LOGO}
            alt="SPARK"
            className="h-10 w-10 rounded-[10px] object-cover scale-[1.03]"
            referrerPolicy="no-referrer"
          />
          <span className="font-display text-2xl font-extrabold tracking-tight">SPARK</span>
        </div>

        <div className="max-w-lg space-y-6">
          <h1 className="font-display text-5xl font-extrabold leading-tight tracking-tight text-white [text-wrap:balance]">
            Short video, live gifting, and free creator BUSINESS.
          </h1>
          <p className="text-base text-zinc-400 leading-relaxed">
            Discover musicians, dancers, stylists, comedians, and beauty artists. Support your
            favorites during live streams or message them directly in end-to-end encrypted chat at zero fee.
          </p>
          <div className="grid grid-cols-3 gap-4 pt-4 border-t border-zinc-900">
            <div>
              <p className="font-mono text-2xl font-bold text-white tabular-nums">50/50</p>
              <p className="text-xs text-zinc-400 mt-1">Live Gift Split</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-bold text-[#A78BFA] tabular-nums">0 UGX</p>
              <p className="text-xs text-zinc-400 mt-1">BUSINESS &amp; Chat Fee</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-bold text-white tabular-nums">MoMo</p>
              <p className="text-xs text-zinc-400 mt-1">Instant Coins</p>
            </div>
          </div>
        </div>

        <p className="text-xs text-zinc-500">SPARK · Kampala &amp; East Africa</p>
      </div>

      {/* Form Panel */}
      <div className="flex-1 flex flex-col justify-center px-5 py-8 sm:px-10 max-w-md w-full mx-auto">
        <div className="flex items-center gap-3 mb-6 lg:hidden">
          <img
            src={SPARK_LOGO}
            alt="SPARK"
            className="h-11 w-11 rounded-[12px] object-cover scale-[1.03]"
            referrerPolicy="no-referrer"
          />
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight">SPARK</h1>
            <p className="text-xs text-zinc-400">Watch · Go Live · BUSINESS</p>
          </div>
        </div>

        {/* Mode Switch */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-900 rounded-xl mb-6 border border-zinc-800">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
              setInfoMessage(null);
            }}
            className={`min-h-[44px] rounded-lg text-sm font-semibold transition-colors ${
              mode === 'login'
                ? 'bg-[#7C3AED] text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Log In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
              setInfoMessage(null);
            }}
            className={`min-h-[44px] rounded-lg text-sm font-semibold transition-colors ${
              mode === 'signup'
                ? 'bg-[#7C3AED] text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Sign Up
          </button>
        </div>

        {updateNotice && mode === 'login' && (
          <div
            role="status"
            className="mb-4 rounded-xl bg-[#7C3AED]/15 border border-[#7C3AED]/40 px-3.5 py-2.5 text-xs text-[#DDD6FE]"
          >
            {updateNotice}
          </div>
        )}

        {mode === 'signup' ? (
          signupStep === 1 ? (
            /* ================= STEP 1: NAME + COUNTRY + TELEPHONE + ROLE ================= */
            <form onSubmit={handleStep1Next} className="space-y-4">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span className="font-semibold text-[#C4B5FD]">Step 1 of 2</span>
                <span>Create your SPARK account</span>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  {role === 'hirer' ? 'Brand Name' : 'Name'}
                </label>
                <div className="relative">
                  {role === 'hirer' ? (
                    <Briefcase className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  ) : (
                    <UserIcon className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  )}
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={
                      role === 'hirer' ? 'e.g. Kampala Styles' : 'e.g. Your full name'
                    }
                    autoComplete={role === 'hirer' ? 'organization' : 'name'}
                    className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>
                {role === 'hirer' && (
                  <p className="text-[11px] text-zinc-400 mt-1.5">
                    This is your account name on Spark. Customers will see this name.
                  </p>
                )}
              </div>

              <div ref={countryBoxRef} className="relative">
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Country
                </label>
                <div className="relative">
                  <span className="text-base absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
                    {getCountryFlag(country)}
                  </span>
                  <input
                    type="text"
                    value={country}
                    onFocus={() => {
                      setCountryFilterActive(false);
                      setCountryDropdownOpen(true);
                    }}
                    onClick={() => {
                      setCountryFilterActive(false);
                      setCountryDropdownOpen(true);
                    }}
                    onChange={(e) => handleCountryInputChange(e.target.value)}
                    placeholder="Search or type any country..."
                    aria-label="Country"
                    autoComplete="country-name"
                    className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setCountryFilterActive(false);
                      setCountryDropdownOpen((prev) => !prev);
                    }}
                    aria-label="Toggle country list"
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center text-zinc-400 hover:text-white"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </button>
                </div>

                {countryDropdownOpen && (
                  <div className="absolute z-30 mt-1.5 w-full max-h-60 overflow-y-auto rounded-xl bg-zinc-950 border border-zinc-800 shadow-2xl divide-y divide-zinc-900">
                    {filteredCountries.length === 0 ? (
                      <div className="px-3.5 py-3 text-xs text-zinc-400">
                        Using custom country: <span className="text-white font-semibold">{country}</span>
                      </div>
                    ) : (
                      filteredCountries.map((c) => (
                        <button
                          key={c.iso2}
                          type="button"
                          onClick={() => handleSelectCountry(c.name, c.dialCode)}
                          className={`w-full px-3.5 py-2.5 text-left text-sm flex items-center justify-between gap-2 hover:bg-zinc-900 transition-colors ${
                            country.toLowerCase() === c.name.toLowerCase()
                              ? 'bg-[#7C3AED]/15 text-white'
                              : 'text-zinc-200'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span className="text-base shrink-0">{c.flag}</span>
                            <span className="truncate">{c.name}</span>
                          </span>
                          <span className="font-mono text-xs text-[#A78BFA] shrink-0">
                            {c.dialCode.replace(/-/g, '')}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
                {countryConfig && (
                  <p className="text-[11px] text-zinc-400 mt-1.5">
                    {countryConfig.currency} · {countryConfig.paymentMethods.join(' · ')}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Telephone
                </label>
                <div className="relative">
                  <Phone className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={telephone}
                    onChange={(e) => setTelephone(e.target.value)}
                    placeholder={`${getDialCodeForCountry(country).replace(/-/g, '') || '+256'} 770 123 456`}
                    autoComplete="tel"
                    className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-2">
                  Choose Account Type
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setRole('creator')}
                    className={`min-h-[58px] p-3 rounded-xl border text-left transition-all ${
                      role === 'creator'
                        ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-white'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700'
                    }`}
                  >
                    <Sparkles className="h-4 w-4 text-[#A78BFA] mb-1" />
                    <p className="text-xs font-semibold text-white">Creator</p>
                    <p className="text-[11px] text-zinc-400">Post, Go Live &amp; Earn</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole('hirer')}
                    className={`min-h-[58px] p-3 rounded-xl border text-left transition-all ${
                      role === 'hirer'
                        ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-white'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700'
                    }`}
                  >
                    <Briefcase className="h-4 w-4 text-[#A78BFA] mb-1" />
                    <p className="text-xs font-semibold text-white">BUSINESS</p>
                    <p className="text-[11px] text-zinc-400">Book &amp; Message Free</p>
                  </button>
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 px-3.5 py-2.5 text-xs text-zinc-200">
                  {error}
                </div>
              )}

              <button
                type="submit"
                className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] active:scale-[0.99] text-white font-semibold text-sm transition-all flex items-center justify-center gap-2"
              >
                NEXT
                <ArrowRight className="h-4 w-4" />
              </button>

              <p className="text-center text-xs text-zinc-400 flex items-center justify-center gap-1.5 pt-1">
                <ShieldCheck className="h-3.5 w-3.5 text-[#A78BFA] shrink-0" />
                SPARK will never share your information publicly.
              </p>
            </form>
          ) : (
            /* ================= STEP 2: PROFILE PICTURE + PHONE NUMBER + PASSWORD ================= */
            <form onSubmit={handlePhoneSignup} className="space-y-4">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <button
                  type="button"
                  onClick={() => {
                    setSignupStep(1);
                    setError(null);
                    setInfoMessage(null);
                  }}
                  className="inline-flex items-center gap-1 text-zinc-300 hover:text-white font-medium"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back
                </button>
                <span className="font-semibold text-[#C4B5FD]">Step 2 of 2</span>
              </div>

              {/* Optional Profile Picture (Selfie Camera or Gallery) */}
              <div className="rounded-2xl bg-zinc-950 border border-zinc-800/90 p-3.5">
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-xs font-medium text-zinc-300">
                    Profile Picture <span className="text-zinc-500">(Optional)</span>
                  </span>
                  {avatarPreviewUrl && (
                    <button
                      type="button"
                      onClick={() => setAvatarPreviewUrl(null)}
                      className="text-[11px] text-zinc-400 hover:text-white"
                    >
                      Skip / Remove
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3.5">
                  <div className="h-16 w-16 rounded-full bg-zinc-900 border border-zinc-700 overflow-hidden flex items-center justify-center shrink-0">
                    {avatarPreviewUrl ? (
                      <img
                        src={avatarPreviewUrl}
                        alt="Profile preview"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <UserIcon className="h-7 w-7 text-zinc-500" />
                    )}
                  </div>

                  <div className="flex-1 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void openSelfieCamera()}
                      className="min-h-[42px] px-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                    >
                      <Camera className="h-3.5 w-3.5 text-[#A78BFA]" />
                      Selfie
                    </button>
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="min-h-[42px] px-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                    >
                      <ImagePlus className="h-3.5 w-3.5 text-[#A78BFA]" />
                      Gallery
                    </button>
                  </div>
                </div>

                <input
                  ref={cameraFileInputRef}
                  type="file"
                  accept="image/*"
                  capture="user"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) applyAvatarSelection(file);
                  }}
                />
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) applyAvatarSelection(file);
                  }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Phone number
                </label>
                <div className="relative">
                  <Phone className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    inputMode="tel"
                    value={signupPhone}
                    onChange={(e) => {
                      setSignupPhone(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="0770123456 or +256770123456"
                    autoComplete="tel"
                    className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>
                <p className="text-[11px] text-zinc-500 mt-1">
                  Accepted: 07XXXXXXXX, 2567XXXXXXXX, or +2567XXXXXXXX
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showSignupPassword ? 'text' : 'password'}
                    value={signupPassword}
                    onChange={(e) => {
                      setSignupPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="At least 6 characters"
                    autoComplete="new-password"
                    minLength={PASSWORD_MIN_LENGTH}
                    className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-11 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSignupPassword((prev) => !prev)}
                    aria-label={showSignupPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center text-zinc-400 hover:text-white"
                  >
                    {showSignupPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-950/70 border border-red-500/40 px-3.5 py-2.5 text-xs text-red-200 flex items-start gap-2"
                >
                  <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] active:scale-[0.99] disabled:opacity-70 text-white font-semibold text-sm transition-all flex items-center justify-center gap-2"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {submitting ? 'Creating Account...' : 'Create Account'}
              </button>

              <p className="text-center text-xs text-zinc-400 flex items-center justify-center gap-1.5 pt-1">
                <ShieldCheck className="h-3.5 w-3.5 text-[#A78BFA] shrink-0" />
                SPARK will never share your information publicly.
              </p>
            </form>
          )
        ) : (
          /* ================= LOG IN FLOW (PHONE NUMBER OR EMAIL + PASSWORD) ================= */
          <form onSubmit={handlePhoneLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Phone number or email
                </label>
                <div className="relative">
                  <Phone className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="tel"
                    value={loginIdentifier}
                    onChange={(e) => {
                      setLoginIdentifier(e.target.value);
                      if (error) setError(null);
                      if (infoMessage) setInfoMessage(null);
                    }}
                    placeholder="0770123456 or you@example.com"
                    autoComplete="username"
                    className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-zinc-400">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="text-xs font-medium text-[#A78BFA] hover:text-[#C4B5FD]"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showLoginPassword ? 'text' : 'password'}
                    value={loginPassword}
                    onChange={(e) => {
                      setLoginPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-11 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((prev) => !prev)}
                    aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center text-zinc-400 hover:text-white"
                  >
                    {showLoginPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {infoMessage && (
                <div
                  role="status"
                  className="rounded-xl bg-[#7C3AED]/15 border border-[#7C3AED]/40 px-3.5 py-2.5 text-xs text-[#DDD6FE]"
                >
                  {infoMessage}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-950/70 border border-red-500/40 px-3.5 py-2.5 text-xs text-red-200 flex items-start gap-2"
                >
                  <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] active:scale-[0.99] disabled:opacity-70 text-white font-semibold text-sm transition-all flex items-center justify-center gap-2"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {submitting ? 'Logging In...' : 'Log In'}
              </button>

              <p className="text-center text-xs text-zinc-400 flex items-center justify-center gap-1.5 pt-1">
                <ShieldCheck className="h-3.5 w-3.5 text-[#A78BFA] shrink-0" />
                SPARK will never share your information publicly.
              </p>
            </form>
        )}

        <div className="mt-6 pt-5 border-t border-zinc-900">
          <PWAInstallButton />
        </div>
      </div>

      {/* Selfie Camera Capture Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-zinc-950 border border-zinc-800 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Take Profile Selfie</h2>
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setCameraOpen(false);
                }}
                aria-label="Close camera"
                className="h-8 w-8 rounded-full bg-zinc-900 flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="aspect-square w-full rounded-2xl overflow-hidden bg-black border border-zinc-800">
              <video
                ref={cameraVideoRef}
                playsInline
                muted
                className="h-full w-full object-cover scale-x-[-1]"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setCameraOpen(false);
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={captureSelfiePhoto}
                className="flex-1 min-h-[44px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-xs font-semibold text-white"
              >
                Use Photo
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Error Toast */}
      {errorToast && (
        <div
          role="alert"
          aria-live="assertive"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[110] w-[calc(100%-2rem)] max-w-sm rounded-xl bg-red-600 text-white px-4 py-3 shadow-2xl border border-red-400/50 flex items-center gap-2.5 text-xs font-semibold"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1 leading-snug">{errorToast}</span>
          <button
            type="button"
            onClick={() => setErrorToast(null)}
            aria-label="Dismiss error"
            className="h-6 w-6 rounded-full hover:bg-white/15 flex items-center justify-center shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
