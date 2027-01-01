import React, { useRef, useState } from 'react';
import { Briefcase, Calendar, CheckCircle2, FileText, Image as ImageIcon, Paperclip, Send, Video, X } from 'lucide-react';
import { getCountryFlag } from '../lib/currency';
import { reportConnectionWeak } from '../lib/friendlyErrors';
import { EnquiryAttachment, User } from '../types';
import { VerifiedBadge } from './VerifiedBadge';
import { UserAvatar } from './UserAvatar';

interface EnquiryModalProps {
  creator: User;
  onClose: () => void;
  onSubmit: (payload: {
    creatorId: string;
    whatWanted: string;
    whenNeeded: string;
    requirements: string;
    attachments: EnquiryAttachment[];
  }) => Promise<boolean>;
}

const readFileAsAttachment = (file: File, index: number): Promise<EnquiryAttachment> =>
  new Promise((resolve) => {
    const id = `enq-att-${Date.now()}-${index}`;
    const type: EnquiryAttachment['type'] = file.type.startsWith('video/')
      ? 'video'
      : file.type.startsWith('image/')
      ? 'image'
      : 'file';

    if (file.size > 3 * 1024 * 1024) {
      resolve({
        id,
        name: file.name,
        type,
        url: URL.createObjectURL(file),
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        id,
        name: file.name,
        type,
        url: typeof reader.result === 'string' ? reader.result : URL.createObjectURL(file),
      });
    };
    reader.onerror = () => {
      resolve({
        id,
        name: file.name,
        type,
        url: URL.createObjectURL(file),
      });
    };
    reader.readAsDataURL(file);
  });

export const EnquiryModal: React.FC<EnquiryModalProps> = ({
  creator,
  onClose,
  onSubmit,
}) => {
  const [whatWanted, setWhatWanted] = useState('');
  const [whenNeeded, setWhenNeeded] = useState('');
  const [requirements, setRequirements] = useState('');
  const [attachments, setAttachments] = useState<EnquiryAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const flag = creator.countryFlag || getCountryFlag(creator.country);

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const loaded = await Promise.all(
      files.slice(0, 6).map((file, idx) => readFileAsAttachment(file, idx))
    );
    setAttachments((prev) => [...prev, ...loaded].slice(0, 6));
    e.target.value = '';
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!whatWanted.trim()) {
      setErrorMsg('Please tell us what you want done.');
      return;
    }
    setSubmitting(true);
    try {
      const ok = await onSubmit({
        creatorId: creator.id,
        whatWanted: whatWanted.trim(),
        whenNeeded: whenNeeded.trim() || 'Flexible',
        requirements: requirements.trim() || 'Details discussed in Inbox.',
        attachments,
      });
      if (ok) {
        setSubmitted(true);
      } else {
        reportConnectionWeak('Send enquiry', 'Could not send enquiry');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-zinc-950 border-t sm:border border-zinc-800 max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-900 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <UserAvatar
              src={creator.avatar}
              name={creator.name}
              email={creator.email}
              className="h-10 w-10 rounded-full object-cover border border-[#8000FF]"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="font-display text-sm font-bold text-white truncate">
                  Send BUSINESS Enquiry
                </h2>
                <span className="text-sm">{flag}</span>
              </div>
              <p className="text-xs text-zinc-400 flex items-center gap-1 truncate">
                <span>To {creator.name}</span>
                <VerifiedBadge
                  followersCount={creator.followersCount}
                  isVerified={creator.isVerified}
                  badgeColor={creator.verificationBadgeColor}
                  size="sm"
                />
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close enquiry modal"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-zinc-900 flex items-center justify-center text-zinc-400 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {submitted ? (
          <div className="p-6 text-center space-y-4">
            <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <div>
              <h3 className="font-display text-lg font-extrabold text-white">
                Enquiry Saved &amp; Sent!
              </h3>
              <p className="text-xs text-zinc-400 mt-1 max-w-sm mx-auto leading-relaxed">
                {creator.name} will receive your enquiry in their Inbox and can reply directly to finalize details.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[46px] rounded-xl bg-[#8000FF] hover:bg-[#6D28D9] text-white text-sm font-bold"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleFormSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
            {errorMsg && (
              <div className="px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700/80 text-xs text-zinc-200">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-zinc-200 mb-1.5 flex items-center gap-1.5">
                <Briefcase className="h-3.5 w-3.5 text-[#A78BFA]" />
                What do you want done? *
              </label>
              <input
                type="text"
                required
                value={whatWanted}
                onChange={(e) => setWhatWanted(e.target.value)}
                placeholder="e.g. Promotional video shoot, bridal makeup, electrical wiring..."
                className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-200 mb-1.5 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-[#A78BFA]" />
                When do you need it?
              </label>
              <input
                type="text"
                value={whenNeeded}
                onChange={(e) => setWhenNeeded(e.target.value)}
                placeholder="e.g. This Saturday, Next week, Urgent"
                className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-200 mb-1.5">
                Describe requirements
              </label>
              <textarea
                rows={4}
                value={requirements}
                onChange={(e) => setRequirements(e.target.value)}
                placeholder="Location, size, budget expectations, deliverables, or special notes..."
                className="w-full rounded-xl bg-zinc-900 border border-zinc-800 p-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-zinc-200">
                  Attach photos / videos / files (optional)
                </label>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[34px] px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-[#C4B5FD] flex items-center gap-1.5"
                >
                  <Paperclip className="h-3.5 w-3.5" />
                  Attach Files
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,video/*,.pdf,.doc,.docx,.txt"
                onChange={handleFiles}
                className="hidden"
              />

              {attachments.length > 0 && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  {attachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-xl bg-zinc-900 border border-zinc-800"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {att.type === 'image' ? (
                          <ImageIcon className="h-4 w-4 text-[#A78BFA] shrink-0" />
                        ) : att.type === 'video' ? (
                          <Video className="h-4 w-4 text-[#FF8A00] shrink-0" />
                        ) : (
                          <FileText className="h-4 w-4 text-sky-400 shrink-0" />
                        )}
                        <span className="text-[11px] text-zinc-200 truncate">{att.name}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                        }
                        aria-label={`Remove ${att.name}`}
                        className="text-zinc-500 hover:text-red-400 shrink-0"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-[#8000FF] hover:bg-[#6D28D9] disabled:opacity-50 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-[#8000FF]/25"
            >
              <Send className="h-4 w-4" />
              {submitting ? 'Sending Enquiry...' : 'Submit Enquiry'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
