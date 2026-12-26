import React, { useState } from 'react';
import { Briefcase, Globe, Loader2, User as UserIcon } from 'lucide-react';
import { COUNTRIES, COUNTRY_CONFIGS, WORLD_COUNTRIES, getCountryFlag } from '../lib/currency';
import { isTechnicalErrorMessage, reportConnectionWeak } from '../lib/friendlyErrors';
import { CountryCode, UserRole } from '../types';

interface NamePromptModalProps {
  role: UserRole;
  initialName?: string;
  initialCountry?: CountryCode;
  onSave: (
    trimmedName: string,
    selectedCountry: CountryCode
  ) => Promise<{ ok: boolean; error?: string }>;
  onDismiss: () => void;
}

export const NamePromptModal: React.FC<NamePromptModalProps> = ({
  role,
  initialName = '',
  initialCountry = 'Uganda',
  onSave,
  onDismiss,
}) => {
  const isBusiness = role === 'hirer';
  const [value, setValue] = useState(initialName);
  const [country, setCountry] = useState<CountryCode>(initialCountry || 'Uganda');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const trimmed = value.trim();
    if (trimmed.length < 2) {
      setError(isBusiness ? 'Enter your brand name' : 'Enter your name');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const res = await onSave(trimmed, country || 'Uganda');
      if (!res.ok) {
        if (!res.error || isTechnicalErrorMessage(res.error)) {
          reportConnectionWeak('Save profile', res.error);
        } else {
          setError(res.error);
        }
      }
    } catch (err) {
      reportConnectionWeak('Save profile', err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[125] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spark-name-prompt-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 p-6 shadow-2xl space-y-4"
      >
        <div className="h-12 w-12 rounded-2xl bg-[#7C3AED]/20 border border-[#7C3AED]/40 flex items-center justify-center text-[#C4B5FD]">
          {isBusiness ? (
            <Briefcase className="h-6 w-6" />
          ) : (
            <UserIcon className="h-6 w-6" />
          )}
        </div>

        <div className="space-y-1">
          <h2
            id="spark-name-prompt-title"
            className="font-display text-lg font-extrabold text-white"
          >
            {isBusiness ? 'Complete your Business Profile' : 'Complete your Profile'}
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            {isBusiness
              ? 'Add your brand name and country so customers nearby can discover you on Spark.'
              : 'Set your name and country so Spark shows local videos, creators, and chat in your region.'}
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-300 mb-1.5">
            {isBusiness ? 'Brand Name' : 'Name'}
          </label>
          <input
            type="text"
            autoFocus={!initialName}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(null);
            }}
            placeholder={isBusiness ? 'e.g. Kampala Styles' : 'e.g. Your full name'}
            className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-300 mb-1.5 flex items-center gap-1.5">
            <Globe className="h-3.5 w-3.5 text-[#A78BFA]" />
            Country
          </label>
          <select
            value={country || 'Uganda'}
            onChange={(e) => setCountry(e.target.value as CountryCode)}
            className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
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

        {error && (
          <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 px-3.5 py-2.5 text-xs text-zinc-200">
            {error}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[46px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {saving ? 'Saving...' : 'Save'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onDismiss}
            className="w-full min-h-[40px] rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-400 text-xs font-semibold transition-colors"
          >
            Later
          </button>
        </div>
      </form>
    </div>
  );
};
