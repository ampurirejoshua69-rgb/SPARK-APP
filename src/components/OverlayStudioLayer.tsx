import React, { useRef, useState } from 'react';
import { Check, Film, Image as ImageIcon, Layers, RotateCw, Trash2, Type, X } from 'lucide-react';
import { MediaOverlayItem } from '../types';

const OVERLAY_TEXT_COLORS = ['#FFFFFF', '#000000', '#7C3AED', '#FBBF24', '#FB7185', '#22D3EE'];

async function compressPhotoOverlay(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = objectUrl;
    });
    const maxSide = 720;
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return objectUrl;
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/png', 0.9);
    URL.revokeObjectURL(objectUrl);
    return dataUrl;
  } catch {
    return objectUrl;
  }
}

interface OverlayRendererProps {
  overlays?: MediaOverlayItem[];
  compact?: boolean;
}

export const OverlayStaticRenderer: React.FC<OverlayRendererProps> = ({ overlays, compact }) => {
  if (!overlays || overlays.length === 0) return null;
  return (
    <>
      {overlays.map((item) => (
        <div
          key={item.id}
          style={{
            left: `${item.x}%`,
            top: `${item.y}%`,
            opacity: (item.opacity ?? 100) / 100,
            transform: `translate(-50%, -50%) scale(${item.scale ?? 1}) rotate(${item.rotation ?? 0}deg)`,
          }}
          className="absolute z-20 pointer-events-none select-none"
        >
          {item.type === 'photo' && item.mediaUrl && (
            <img
              src={item.mediaUrl}
              alt="Overlay photo"
              className={
                compact
                  ? 'w-9 max-h-12 object-cover rounded-md shadow border border-white/25'
                  : 'w-36 max-h-48 object-cover rounded-2xl shadow-2xl border border-white/25'
              }
              referrerPolicy="no-referrer"
            />
          )}
          {item.type === 'video' && item.mediaUrl && (
            <video
              src={item.mediaUrl}
              autoPlay
              loop
              muted
              playsInline
              className={
                compact
                  ? 'w-9 max-h-12 object-cover rounded-md shadow border border-white/25'
                  : 'w-36 max-h-52 object-cover rounded-2xl shadow-2xl border border-white/25'
              }
            />
          )}
          {item.type === 'text' && item.text && (
            <div
              style={{ color: item.textColor || '#FFFFFF' }}
              className={
                compact
                  ? 'px-1.5 py-0.5 rounded bg-black/55 text-[8px] font-extrabold drop-shadow whitespace-nowrap'
                  : 'px-3.5 py-1.5 rounded-xl bg-black/55 backdrop-blur-sm text-lg font-extrabold drop-shadow-xl whitespace-nowrap'
              }
            >
              {item.text}
            </div>
          )}
        </div>
      ))}
    </>
  );
};

interface InteractiveOverlayStageProps {
  overlays: MediaOverlayItem[];
  selectedId: string | null;
  isEditing: boolean;
  onSelect: (id: string) => void;
  onChange: (updater: (prev: MediaOverlayItem[]) => MediaOverlayItem[]) => void;
}

export const InteractiveOverlayStage: React.FC<InteractiveOverlayStageProps> = ({
  overlays,
  selectedId,
  isEditing,
  onSelect,
  onChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
  } | null>(null);
  const pinchStateRef = useRef<{
    id: string;
    startDist: number;
    startAngle: number;
    startScale: number;
    startRotation: number;
  } | null>(null);

  if (overlays.length === 0) return null;

  const updateItem = (id: string, patch: Partial<MediaOverlayItem>) => {
    onChange((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={(e) => {
        const drag = dragStateRef.current;
        if (!drag || !containerRef.current) return;
        const rect = containerRef.current.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
        const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;
        updateItem(drag.id, {
          x: Math.min(95, Math.max(5, drag.startX + dxPct)),
          y: Math.min(92, Math.max(8, drag.startY + dyPct)),
        });
      }}
      onPointerUp={() => {
        dragStateRef.current = null;
      }}
      onPointerCancel={() => {
        dragStateRef.current = null;
      }}
      className="absolute inset-0 z-20 pointer-events-none overflow-hidden"
    >
      {overlays.map((item) => {
        const isSelected = isEditing && item.id === selectedId;
        return (
          <div
            key={item.id}
            onPointerDown={(e) => {
              e.stopPropagation();
              onSelect(item.id);
              dragStateRef.current = {
                id: item.id,
                startClientX: e.clientX,
                startClientY: e.clientY,
                startX: item.x,
                startY: item.y,
              };
            }}
            onTouchStart={(e) => {
              if (e.touches.length === 2) {
                e.stopPropagation();
                dragStateRef.current = null;
                onSelect(item.id);
                const [t1, t2] = [e.touches[0], e.touches[1]];
                const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
                const angle =
                  (Math.atan2(t2.clientY - t1.clientY, t2.clientX - t1.clientX) * 180) /
                  Math.PI;
                pinchStateRef.current = {
                  id: item.id,
                  startDist: Math.max(10, dist),
                  startAngle: angle,
                  startScale: item.scale ?? 1,
                  startRotation: item.rotation ?? 0,
                };
              }
            }}
            onTouchMove={(e) => {
              const pinch = pinchStateRef.current;
              if (e.touches.length === 2 && pinch && pinch.id === item.id) {
                e.stopPropagation();
                const [t1, t2] = [e.touches[0], e.touches[1]];
                const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
                const angle =
                  (Math.atan2(t2.clientY - t1.clientY, t2.clientX - t1.clientX) * 180) /
                  Math.PI;
                const nextScale = Math.min(
                  3,
                  Math.max(0.3, pinch.startScale * (dist / pinch.startDist))
                );
                const deltaAngle = angle - pinch.startAngle;
                const nextRot = Math.max(-180, Math.min(180, pinch.startRotation + deltaAngle));
                updateItem(item.id, {
                  scale: Number(nextScale.toFixed(2)),
                  rotation: Math.round(nextRot),
                });
              }
            }}
            onTouchEnd={(e) => {
              if (e.touches.length < 2) {
                pinchStateRef.current = null;
              }
            }}
            style={{
              left: `${item.x}%`,
              top: `${item.y}%`,
              opacity: (item.opacity ?? 100) / 100,
              transform: `translate(-50%, -50%) scale(${item.scale ?? 1}) rotate(${item.rotation ?? 0}deg)`,
              touchAction: 'none',
            }}
            className={`absolute pointer-events-auto cursor-grab active:cursor-grabbing select-none transition-shadow ${
              isSelected ? 'ring-2 ring-[#A78BFA] ring-offset-2 ring-offset-black/40 rounded-2xl' : ''
            }`}
          >
            {item.type === 'photo' && item.mediaUrl && (
              <img
                src={item.mediaUrl}
                alt="Overlay photo"
                draggable={false}
                className="w-36 max-h-48 object-cover rounded-2xl shadow-2xl border border-white/30"
                referrerPolicy="no-referrer"
              />
            )}
            {item.type === 'video' && item.mediaUrl && (
              <video
                src={item.mediaUrl}
                autoPlay
                loop
                muted
                playsInline
                className="w-36 max-h-52 object-cover rounded-2xl shadow-2xl border border-white/30"
              />
            )}
            {item.type === 'text' && item.text && (
              <div
                style={{ color: item.textColor || '#FFFFFF' }}
                className="px-3.5 py-1.5 rounded-xl bg-black/55 backdrop-blur-sm text-lg font-extrabold drop-shadow-xl whitespace-nowrap"
              >
                {item.text}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

interface OverlayPanelProps {
  overlays: MediaOverlayItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (updater: (prev: MediaOverlayItem[]) => MediaOverlayItem[]) => void;
  onClose: () => void;
}

export const OverlayControlPanel: React.FC<OverlayPanelProps> = ({
  overlays,
  selectedId,
  onSelect,
  onChange,
  onClose,
}) => {
  const [showTextForm, setShowTextForm] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [draftColor, setDraftColor] = useState('#FFFFFF');
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const selectedOverlay =
    overlays.find((o) => o.id === selectedId) || overlays[overlays.length - 1] || null;

  const addOverlay = (item: MediaOverlayItem) => {
    onChange((prev) => [...prev, item]);
    onSelect(item.id);
    setShowTextForm(false);
  };

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = await compressPhotoOverlay(file);
    addOverlay({
      id: `ov-photo-${Date.now()}`,
      type: 'photo',
      mediaUrl: url,
      x: 50,
      y: 42,
      scale: 1,
      rotation: 0,
      opacity: 100,
    });
  };

  const handlePickVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    addOverlay({
      id: `ov-video-${Date.now()}`,
      type: 'video',
      mediaUrl: url,
      x: 50,
      y: 42,
      scale: 1,
      rotation: 0,
      opacity: 100,
    });
  };

  const handleSubmitText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftText.trim()) return;
    addOverlay({
      id: `ov-text-${Date.now()}`,
      type: 'text',
      text: draftText.trim(),
      textColor: draftColor,
      x: 50,
      y: 40,
      scale: 1,
      rotation: 0,
      opacity: 100,
    });
    setDraftText('');
  };

  const updateSelected = (patch: Partial<MediaOverlayItem>) => {
    if (!selectedOverlay) return;
    onChange((prev) =>
      prev.map((o) => (o.id === selectedOverlay.id ? { ...o, ...patch } : o))
    );
  };

  const handleRemoveSelected = () => {
    if (!selectedOverlay) return;
    const next = overlays.filter((o) => o.id !== selectedOverlay.id);
    onChange(() => next);
    onSelect(next[next.length - 1]?.id ?? null);
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="relative z-40 mx-3 mb-2.5 p-3.5 rounded-2xl bg-zinc-950/95 backdrop-blur-md border border-zinc-800 space-y-3 shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold text-white flex items-center gap-1.5">
          <Layers className="h-4 w-4 text-[#A78BFA]" />
          Overlay Studio {overlays.length > 0 ? `(${overlays.length})` : ''}
        </p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] text-[11px] font-bold text-white flex items-center gap-1"
          >
            <Check className="h-3.5 w-3.5" />
            Done
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close overlay menu"
            className="h-7 w-7 rounded-lg bg-zinc-900 flex items-center justify-center text-zinc-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Add Overlay Source Buttons */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => photoInputRef.current?.click()}
          className="min-h-[42px] px-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] font-semibold text-white flex items-center justify-center gap-1.5"
        >
          <ImageIcon className="h-3.5 w-3.5 text-[#A78BFA]" />
          Overlay Photo
        </button>
        <button
          type="button"
          onClick={() => videoInputRef.current?.click()}
          className="min-h-[42px] px-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] font-semibold text-white flex items-center justify-center gap-1.5"
        >
          <Film className="h-3.5 w-3.5 text-[#A78BFA]" />
          Overlay Video
        </button>
        <button
          type="button"
          onClick={() => setShowTextForm((s) => !s)}
          className={`min-h-[42px] px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 ${
            showTextForm
              ? 'bg-[#7C3AED]/20 border-[#7C3AED] text-white'
              : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-white'
          }`}
        >
          <Type className="h-3.5 w-3.5 text-[#A78BFA]" />
          Overlay Text
        </button>
      </div>

      {/* Overlay Text Input Form */}
      {showTextForm && (
        <form onSubmit={handleSubmitText} className="space-y-2 pt-1 border-t border-zinc-800">
          <input
            type="text"
            autoFocus
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder="Type overlay text..."
            className="w-full min-h-[40px] rounded-xl bg-zinc-900 border border-zinc-700 px-3 text-xs text-white focus:outline-none focus:border-[#7C3AED]"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {OVERLAY_TEXT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDraftColor(c)}
                  style={{ backgroundColor: c }}
                  className={`h-5 w-5 rounded-full border-2 ${
                    draftColor === c ? 'border-[#7C3AED] scale-110' : 'border-zinc-600'
                  }`}
                />
              ))}
            </div>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-[#7C3AED] text-white text-xs font-bold"
            >
              Add
            </button>
          </div>
        </form>
      )}

      {/* Active Overlay Transform & Opacity Controls */}
      {selectedOverlay && (
        <div className="space-y-2.5 pt-2 border-t border-zinc-800">
          <p className="text-[11px] text-zinc-400">
            Drag anywhere, pinch to resize, or adjust controls below:
          </p>

          {/* Opacity 0% to 100% */}
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-semibold text-zinc-300 w-14">Opacity</span>
            <input
              type="range"
              min={0}
              max={100}
              value={selectedOverlay.opacity}
              onChange={(e) => updateSelected({ opacity: Number(e.target.value) })}
              className="flex-1 accent-[#7C3AED]"
            />
            <span className="font-mono text-[11px] text-white w-9 text-right tabular-nums">
              {selectedOverlay.opacity}%
            </span>
          </div>

          {/* Size / Scale */}
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-semibold text-zinc-300 w-14">Size</span>
            <input
              type="range"
              min={30}
              max={250}
              value={Math.round(selectedOverlay.scale * 100)}
              onChange={(e) => updateSelected({ scale: Number(e.target.value) / 100 })}
              className="flex-1 accent-[#7C3AED]"
            />
            <span className="font-mono text-[11px] text-white w-9 text-right tabular-nums">
              {Math.round(selectedOverlay.scale * 100)}%
            </span>
          </div>

          {/* Rotate */}
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-semibold text-zinc-300 w-14 flex items-center gap-1">
              <RotateCw className="h-3 w-3 text-[#A78BFA]" />
              Rotate
            </span>
            <input
              type="range"
              min={-180}
              max={180}
              value={selectedOverlay.rotation}
              onChange={(e) => updateSelected({ rotation: Number(e.target.value) })}
              className="flex-1 accent-[#7C3AED]"
            />
            <span className="font-mono text-[11px] text-white w-9 text-right tabular-nums">
              {selectedOverlay.rotation}°
            </span>
          </div>

          {/* Remove Overlay & Done */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleRemoveSelected}
              className="min-h-[38px] px-3 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-xs font-semibold text-red-300 flex items-center gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove Overlay
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-4 rounded-xl bg-white text-black text-xs font-bold flex items-center gap-1.5"
            >
              <Check className="h-3.5 w-3.5" />
              Done
            </button>
          </div>
        </div>
      )}

      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        onChange={handlePickPhoto}
        className="hidden"
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        onChange={handlePickVideo}
        className="hidden"
      />
    </div>
  );
};
