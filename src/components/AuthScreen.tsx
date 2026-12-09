import React, { useState } from 'react';
import { Eye, EyeOff, Globe, Lock, Phone, Sparkles, User as UserIcon, Briefcase } from 'lucide-react';
import { SPARK_LOGO } from '../data/seedData';
import { COUNTRIES, COUNTRY_CONFIGS } from '../lib/currency';
import { CountryCode, UserRole } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthScreenProps {
  onLogin: (phone: string, password: string) => string | null;
  onSignup: (payload: {
    name: string;
    phone: string;
    password: string;
    role: UserRole;
    country: CountryCode;
  }) => string | null;
  onDemoLogin: (role?: UserRole) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onLogin,
  onSignup,
  onDemoLogin,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+256770100200');
  const [password, setPassword] = useState('demo');
  const [role, setRole] = useState<UserRole>('creator');
  const [country, setCountry] = useState<CountryCode>('Uganda');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'login') {
      if (!phone.trim() || !password.trim()) {
        setError('Enter your phone number and password.');
        return;
      }
      const err = onLogin(phone, password);
      if (err) setError(err);
    } else {
      if (!name.trim() || !phone.trim() || !password.trim()) {
        setError('Please fill in your name, phone number, and password.');
        return;
      }
      const err = onSignup({ name, phone, password, role, country });
      if (err) setError(err);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-black text-white flex flex-col lg:grid lg:grid-cols-2">
      {/* Desktop Showcase Side */}
      <div className="hidden lg:flex flex-col justify-between p-12 bg-zinc-950 border-r border-zinc-900">
        <div className="flex items-center gap-3">
          <img
            src={SPARK_LOGO}
            alt="SPARK"
            className="h-10 w-10 rounded-xl object-cover border border-zinc-800"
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

        <p className="text-xs text-zinc-500">
          SPARK Creator Network · Kampala &amp; East Africa
        </p>
      </div>

      {/* Form Panel */}
      <div className="flex-1 flex flex-col justify-center px-5 py-8 sm:px-10 max-w-md w-full mx-auto">
        <div className="flex items-center gap-3 mb-7 lg:hidden">
          <img
            src={SPARK_LOGO}
            alt="SPARK"
            className="h-11 w-11 rounded-2xl object-cover border border-[#7C3AED]/40"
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
              if (phone === '+256770100200') setPhone('');
              if (password === 'demo') setPassword('');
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

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && (
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <UserIcon className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Grace Namukasa"
                  className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">
              Phone Number
            </label>
            <div className="relative">
              <Phone className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+256 770 123 456"
                className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-12 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {mode === 'signup' && (
            <>
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Select Your Country
                </label>
                <div className="relative">
                  <Globe className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value as CountryCode)}
                    className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-4 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                  >
                    {COUNTRIES.map((c) => (
                      <option key={c} value={c} className="bg-zinc-900 text-white">
                        {c} ({COUNTRY_CONFIGS[c].currency})
                      </option>
                    ))}
                  </select>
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
                    className={`min-h-[60px] p-3 rounded-xl border text-left transition-all ${
                      role === 'creator'
                        ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-white'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700'
                    }`}
                  >
                    <Sparkles className="h-4 w-4 text-[#A78BFA] mb-1" />
                    <p className="text-xs font-semibold text-white">I am a Creator</p>
                    <p className="text-[11px] text-zinc-400">Post, Go Live &amp; BUSINESS</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole('hirer')}
                    className={`min-h-[60px] p-3 rounded-xl border text-left transition-all ${
                      role === 'hirer'
                        ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-white'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700'
                    }`}
                  >
                    <Briefcase className="h-4 w-4 text-[#A78BFA] mb-1" />
                    <p className="text-xs font-semibold text-white">BUSINESS</p>
                    <p className="text-[11px] text-zinc-400">Chat &amp; Book Talent Free</p>
                  </button>
                </div>
              </div>
            </>
          )}

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] active:scale-[0.99] text-white font-semibold text-sm transition-all"
          >
            {mode === 'login' ? 'Log In to SPARK' : 'Create SPARK Account'}
          </button>
        </form>

        {/* Demo Login */}
        <div className="mt-6 pt-5 border-t border-zinc-900 space-y-2.5">
          <button
            type="button"
            onClick={() => onDemoLogin('creator')}
            className="w-full min-h-[48px] rounded-xl bg-white text-black hover:bg-zinc-200 font-semibold text-sm transition-colors flex items-center justify-center gap-2"
          >
            Demo Login (Instant Access)
          </button>
          <PWAInstallButton />
          <p className="text-center text-xs text-zinc-500">
            Demo account includes 1,500 Coins, Creator Studio &amp; WhatsApp-style BUSINESS Chat.
          </p>
        </div>
      </div>
    </div>
  );
};
