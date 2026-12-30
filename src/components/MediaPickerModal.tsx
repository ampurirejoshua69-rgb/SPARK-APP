import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  CopyCheck,
  Film,
  Image as ImageIcon,
  Loader2,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  addWebMediaFiles,
  checkNativeMediaPermission,
  DeviceMediaItem,
  fetchNativeDeviceMedia,
  formatMediaDuration,
  formatMediaSizeMb,
  getWebSessionMedia,
  isNativeAndroidGalleryAvailable,
  MediaFilterType,
  openNativeMediaSettings,
  requestNativeMediaPermission,
  resolveDeviceMediaToCapturedPayload,
} from '../lib/deviceMedia';
import type { CapturedMediaPayload } from './CameraRecordScreen';

interface MediaPickerModalProps {
  onClose: () => void;
  onOpenCamera: (initialTray?: 'none' | 'effects') => void;
  onConfirmSelection: (items: CapturedMediaPayload[]) => void;
}

const FILTER_OPTIONS: { id: MediaFilterType; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'videos', label: 'Videos' },
  { id: 'photos', label: 'Photos' },
];

export const MediaPickerModal: React.FC<MediaPickerModalProps> = ({
  onClose,
  onOpenCamera,
  onConfirmSelection,
}) => {
  const isNativeAndroid = isNativeAndroidGalleryAvailable();

  const [permissionState, setPermissionState] = useState<'checking' | 'granted' | 'denied'>('checking');
  const [canAskNativeAgain, setCanAskNativeAgain] = useState(true);
  const [loadingGrid, setLoadingGrid] = useState(true);
  const [mediaItems, setMediaItems] = useState<DeviceMediaItem[]>([]);

  const [filterType, setFilterType] = useState<MediaFilterType>('all');
  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isPreparingNext, setIsPreparingNext] = useState(false);

  const webFileInputRef = useRef<HTMLInputElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const mountIdRef = useRef(0);

  const loadNativeGallery = useCallback(
    async (filter: MediaFilterType, search: string) => {
      const reqId = ++mountIdRef.current;
      setLoadingGrid(true);
      const res = await fetchNativeDeviceMedia({
        filter,
        search,
        limit: 120,
        offset: 0,
      });
      if (reqId !== mountIdRef.current) return;
      if (!res.granted) {
        setPermissionState('denied');
        setMediaItems([]);
      } else {
        setPermissionState('granted');
        setMediaItems(res.items);
      }
      setLoadingGrid(false);
    },
    []
  );

  // Request media permission ONLY when the picker opens
  useEffect(() => {
    let active = true;

    const initOnOpen = async () => {
      if (!isNativeAndroid) {
        const cached = getWebSessionMedia('all', '');
        if (!active) return;
        if (cached.length > 0) {
          setPermissionState('granted');
          setMediaItems(cached);
        } else {
          setPermissionState('denied');
        }
        setLoadingGrid(false);
        return;
      }

      setLoadingGrid(true);
      const alreadyGranted = await checkNativeMediaPermission();
      if (!active) return;

      if (alreadyGranted) {
        setPermissionState('granted');
        await loadNativeGallery('all', '');
        return;
      }

      const permRes = await requestNativeMediaPermission();
      if (!active) return;

      setCanAskNativeAgain(permRes.canAskAgain);
      if (permRes.granted) {
        setPermissionState('granted');
        await loadNativeGallery('all', '');
      } else {
        setPermissionState('denied');
        setMediaItems([]);
        setLoadingGrid(false);
      }
    };

    void initOnOpen();

    return () => {
      active = false;
    };
  }, [isNativeAndroid, loadNativeGallery]);

  // Re-check native permission if user returns from Android App Settings
  useEffect(() => {
    if (!isNativeAndroid) return;
    const handleResume = async () => {
      if (document.visibilityState === 'hidden') return;
      const granted = await checkNativeMediaPermission();
      if (granted && permissionState !== 'granted') {
        setPermissionState('granted');
        void loadNativeGallery(filterType, searchQuery);
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
    };
  }, [isNativeAndroid, permissionState, filterType, searchQuery, loadNativeGallery]);

  // Reload when filter or search changes once granted
  useEffect(() => {
    if (permissionState !== 'granted') return;
    if (isNativeAndroid) {
      void loadNativeGallery(filterType, searchQuery);
    } else {
      setMediaItems(getWebSessionMedia(filterType, searchQuery));
      setLoadingGrid(false);
    }
  }, [filterType, searchQuery, permissionState, isNativeAndroid, loadNativeGallery]);

  // Close filter dropdown when clicking outside
  useEffect(() => {
    if (!filterDropdownOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setFilterDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [filterDropdownOpen]);

  const handleAllowAccessClick = async () => {
    if (!isNativeAndroid) {
      webFileInputRef.current?.click();
      return;
    }

    const res = await requestNativeMediaPermission();
    setCanAskNativeAgain(res.canAskAgain);
    if (res.granted) {
      setPermissionState('granted');
      await loadNativeGallery(filterType, searchQuery);
    } else if (!res.canAskAgain) {
      await openNativeMediaSettings();
    } else {
      setPermissionState('denied');
    }
  };

  const handleWebFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) {
      e.target.value = '';
      return;
    }
    setLoadingGrid(true);
    await addWebMediaFiles(files, (updatedItem) => {
      setMediaItems((prev) =>
        prev.map((entry) => (entry.id === updatedItem.id ? updatedItem : entry))
      );
    });
    e.target.value = '';
    setPermissionState('granted');
    setMediaItems(getWebSessionMedia(filterType, searchQuery));
    setLoadingGrid(false);
  };

  const toggleMultiSelectMode = () => {
    setMultiSelect((prev) => {
      const next = !prev;
      if (!next && selectedIds.length > 1) {
        setSelectedIds([selectedIds[0]]);
      }
      return next;
    });
  };

  const handleTileTap = (item: DeviceMediaItem) => {
    if (isPreparingNext) return;
    if (multiSelect) {
      setSelectedIds((prev) => {
        if (prev.includes(item.id)) {
          return prev.filter((id) => id !== item.id);
        }
        return [...prev, item.id];
      });
    } else {
      setSelectedIds((prev) => (prev[0] === item.id ? [] : [item.id]));
    }
  };

  const selectedItems = useMemo(() => {
    const byId = new Map(mediaItems.map((m) => [m.id, m]));
    return selectedIds
      .map((id) => byId.get(id))
      .filter((item): item is DeviceMediaItem => Boolean(item));
  }, [mediaItems, selectedIds]);

  const totalSelectedBytes = useMemo(
    () => selectedItems.reduce((sum, item) => sum + (item.sizeBytes || 0), 0),
    [selectedItems]
  );

  const handleNextClick = async () => {
    if (selectedItems.length === 0 || isPreparingNext) return;
    setIsPreparingNext(true);
    try {
      const resolvedPayloads: CapturedMediaPayload[] = [];
      for (const item of selectedItems) {
        const payload = await resolveDeviceMediaToCapturedPayload(item);
        if (payload) {
          resolvedPayloads.push(payload);
        }
      }
      if (resolvedPayloads.length > 0) {
        onConfirmSelection(resolvedPayloads);
      }
    } finally {
      setIsPreparingNext(false);
    }
  };

  const currentFilterLabel =
    FILTER_OPTIONS.find((opt) => opt.id === filterType)?.label || 'All';

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex flex-col">
      <div className="h-full w-full max-w-2xl mx-auto flex flex-col bg-black relative">
        {/* TOP BAR: X close · Camera / Effects tabs · Search */}
        <header className="h-14 px-2 sm:px-4 border-b border-zinc-900 flex items-center justify-between gap-2 shrink-0 pt-[env(safe-area-inset-top)]">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close media picker"
            className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-white hover:bg-zinc-900 transition-colors shrink-0"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-900/90 border border-zinc-800/80">
            <button
              type="button"
              onClick={() => onOpenCamera('none')}
              className="min-h-[36px] px-4 rounded-lg text-xs font-bold text-white hover:bg-zinc-800 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Camera className="h-3.5 w-3.5 text-[#A78BFA]" />
              <span>Camera</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenCamera('effects')}
              className="min-h-[36px] px-4 rounded-lg text-xs font-bold text-white hover:bg-[#7C3AED]/25 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#A78BFA]" />
              <span>Effects</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setSearchOpen((prev) => {
                if (prev) setSearchQuery('');
                return !prev;
              });
            }}
            aria-label="Search device media"
            className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center transition-colors shrink-0 ${
              searchOpen
                ? 'bg-[#7C3AED]/20 text-[#C4B5FD]'
                : 'text-white hover:bg-zinc-900'
            }`}
          >
            <Search className="h-5 w-5" />
          </button>
        </header>

        {/* Expandable Search Input */}
        {searchOpen && (
          <div className="px-3 py-2 border-b border-zinc-900 bg-zinc-950 flex items-center gap-2 shrink-0">
            <Search className="h-4 w-4 text-zinc-400 shrink-0" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search videos and photos..."
              className="flex-1 bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none min-h-[36px]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}

        {/* FILTER BAR: Left All dropdown · Right Select multiple */}
        <div className="px-3 py-2 border-b border-zinc-900/90 flex items-center justify-between gap-3 shrink-0 bg-black relative z-20">
          <div ref={dropdownRef} className="relative">
            <button
              type="button"
              onClick={() => setFilterDropdownOpen((o) => !o)}
              aria-expanded={filterDropdownOpen}
              className="min-h-[44px] px-3 rounded-xl hover:bg-zinc-900 flex items-center gap-1.5 text-sm font-bold text-white whitespace-nowrap shrink-0 transition-colors"
            >
              <span>{currentFilterLabel}</span>
              <ChevronDown
                className={`h-4 w-4 text-zinc-300 transition-transform duration-150 ${
                  filterDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {filterDropdownOpen && (
              <div className="absolute left-0 top-full mt-1 w-40 rounded-2xl bg-zinc-950 border border-zinc-800 shadow-2xl py-1.5 z-30">
                {FILTER_OPTIONS.map((opt) => {
                  const active = filterType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setFilterType(opt.id);
                        setFilterDropdownOpen(false);
                      }}
                      className={`w-full min-h-[44px] px-4 flex items-center justify-between text-xs font-bold transition-colors ${
                        active
                          ? 'text-white bg-[#7C3AED]/20'
                          : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <Check className="h-3.5 w-3.5 text-[#A78BFA]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!isNativeAndroid && permissionState === 'granted' && (
              <button
                type="button"
                onClick={() => webFileInputRef.current?.click()}
                className="min-h-[44px] px-3 rounded-xl border border-zinc-800 bg-zinc-900/90 hover:bg-zinc-800 text-xs font-semibold text-zinc-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Plus className="h-3.5 w-3.5 text-[#A78BFA]" />
                <span>Add</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleMultiSelectMode}
              className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                multiSelect
                  ? 'bg-[#7C3AED] border-[#A78BFA] text-white shadow-md shadow-[#7C3AED]/30'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-200 hover:border-zinc-700'
              }`}
            >
              <CopyCheck className="h-4 w-4 shrink-0" />
              <span>Select multiple</span>
            </button>
          </div>
        </div>

        {/* MEDIA GRID / PERMISSION PROMPT */}
        <div className="flex-1 min-h-0 overflow-y-auto bg-black">
          {permissionState === 'checking' || loadingGrid ? (
            <div className="grid grid-cols-3 gap-0.5 p-0.5">
              {Array.from({ length: 12 }).map((_, idx) => (
                <div
                  key={idx}
                  className="aspect-[3/4] bg-zinc-900/80 animate-pulse"
                />
              ))}
            </div>
          ) : permissionState === 'denied' ? (
            <div className="h-full min-h-[360px] flex flex-col items-center justify-center px-6 text-center space-y-5">
              <div className="h-16 w-16 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-[#A78BFA]">
                <Film className="h-8 w-8" />
              </div>
              <button
                type="button"
                onClick={() => void handleAllowAccessClick()}
                className="min-h-[48px] px-6 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-sm font-bold shadow-lg shadow-[#7C3AED]/30 transition-colors active:scale-[0.98]"
              >
                Allow access to your photos and videos
              </button>
              {isNativeAndroid && !canAskNativeAgain && (
                <p className="text-xs text-zinc-400 max-w-xs">
                  Tap above to allow media access in app settings.
                </p>
              )}
            </div>
          ) : mediaItems.length === 0 ? (
            <div className="h-full min-h-[320px] flex flex-col items-center justify-center px-6 text-center space-y-4">
              <div className="h-14 w-14 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-400">
                <ImageIcon className="h-7 w-7" />
              </div>
              <p className="text-sm font-semibold text-zinc-300">
                No {filterType === 'videos' ? 'videos' : filterType === 'photos' ? 'photos' : 'media'} found
              </p>
              {!isNativeAndroid && (
                <button
                  type="button"
                  onClick={() => webFileInputRef.current?.click()}
                  className="min-h-[44px] px-5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold transition-colors"
                >
                  Allow access to your photos and videos
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-0.5 pb-4">
              {mediaItems.map((item) => {
                const selectionIndex = selectedIds.indexOf(item.id);
                const isSelected = selectionIndex !== -1;
                const sizeText = formatMediaSizeMb(item.sizeBytes);

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleTileTap(item)}
                    className={`relative aspect-[3/4] bg-zinc-950 overflow-hidden text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] ${
                      isSelected ? 'ring-2 ring-inset ring-[#7C3AED]' : ''
                    }`}
                  >
                    {item.thumbnailUrl ? (
                      <img
                        src={item.thumbnailUrl}
                        alt={item.fileName}
                        loading="lazy"
                        className={`h-full w-full object-cover transition-transform duration-150 ${
                          isSelected ? 'scale-[0.96] opacity-90' : 'opacity-100'
                        }`}
                      />
                    ) : (
                      <div className="h-full w-full bg-zinc-900 flex items-center justify-center text-zinc-500">
                        {item.mediaType === 'video' ? (
                          <Film className="h-7 w-7" />
                        ) : (
                          <ImageIcon className="h-7 w-7" />
                        )}
                      </div>
                    )}

                    {/* Top-right selection badge */}
                    <div className="absolute top-1.5 right-1.5 z-10 pointer-events-none">
                      {isSelected ? (
                        <span className="h-6 min-w-[24px] px-1 rounded-full bg-[#7C3AED] border border-white text-white text-xs font-extrabold flex items-center justify-center shadow-md tabular-nums">
                          {multiSelect ? (
                            selectionIndex + 1
                          ) : (
                            <Check className="h-3.5 w-3.5 stroke-[3]" />
                          )}
                        </span>
                      ) : multiSelect ? (
                        <span className="h-6 w-6 rounded-full border-2 border-white/85 bg-black/30 block shadow-sm" />
                      ) : null}
                    </div>

                    {/* Bottom scrim: video duration bottom-left + MB file size */}
                    {(item.mediaType === 'video' || sizeText) && (
                      <div className="absolute inset-x-0 bottom-0 pt-6 pb-1.5 px-1.5 bg-gradient-to-t from-black/85 via-black/40 to-transparent flex items-end justify-between gap-1 pointer-events-none">
                        {item.mediaType === 'video' ? (
                          <span className="text-[11px] font-bold text-white tabular-nums leading-none drop-shadow">
                            {formatMediaDuration(item.durationSec)}
                          </span>
                        ) : (
                          <span />
                        )}
                        {sizeText && (
                          <span className="text-[10px] font-semibold text-zinc-200 tabular-nums leading-none drop-shadow">
                            {sizeText}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* BOTTOM BAR: Selected count & total MB + Next button */}
        <footer className="shrink-0 border-t border-zinc-900 bg-zinc-950/95 backdrop-blur-md px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-3">
          <div className="min-w-0">
            {selectedItems.length > 0 ? (
              <p className="text-xs font-bold text-white truncate tabular-nums">
                {selectedItems.length} selected
                {totalSelectedBytes > 0 ? ` · ${formatMediaSizeMb(totalSelectedBytes)}` : ''}
              </p>
            ) : (
              <p className="text-xs font-medium text-zinc-400 truncate">
                {multiSelect ? 'Select photos or videos' : 'Tap a video or photo'}
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={selectedItems.length === 0 || isPreparingNext}
            onClick={() => void handleNextClick()}
            className="min-h-[44px] px-7 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-[#7C3AED]/30 disabled:shadow-none transition-colors shrink-0"
          >
            {isPreparingNext ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Next</span>
              </>
            ) : (
              <span>Next</span>
            )}
          </button>
        </footer>

        <input
          ref={webFileInputRef}
          type="file"
          multiple
          accept="video/*,image/*"
          onChange={(e) => void handleWebFilesSelected(e)}
          className="hidden"
        />
      </div>
    </div>
  );
};
