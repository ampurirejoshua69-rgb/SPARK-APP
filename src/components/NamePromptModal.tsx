import React, { useState } from 'react';
import { Briefcase, Loader2, User as UserIcon } from 'lucide-react';
import { UserRole } from '../types';

interface NamePromptModalProps {
  role: UserRole;
  initialName?: string;
  onSave: (trimmedName: string) => Promise<{ ok: boolean; error?: string }>;
  onDismiss: () => void;
}

export const NamePromptModal: React.FC<NamePromptModalProps> = ({
  role,
  initialName = '',
  onSave,
  onDismiss,
}) => {
  const isBusiness = role === 'hirer';
  const [value, setValue] = useState(initialName);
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
      const res = await onSave(trimmed);
      if (!res.ok) {
        setError(res.error || 'Could not save your name. Please try again.');
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save your name. Please try again.'
      );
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
            {isBusiness ? 'Add your Brand Name' : 'Add your Name'}
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            {isBusiness
              ? 'This is your account name on Spark. Customers will see this name.'
              : 'Let people on Spark know who you are on videos, comments, live streams, and chat.'}
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-300 mb-1.5">
            {isBusiness ? 'Brand Name' : 'Name'}
          </label>
          <input
            type="text"
            autoFocus
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(null);
            }}
            placeholder={isBusiness ? 'e.g. Kampala Styles' : 'e.g. Your full name'}
            className="w-full min-h-[48px] bg-zinc-900 border border-zinc-800 rounded-xl px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
          />
        </div>

        {error && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-300">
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
