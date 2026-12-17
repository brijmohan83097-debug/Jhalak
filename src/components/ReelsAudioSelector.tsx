import React, { useState, useEffect, useRef } from 'react';
import {
  Music,
  Search,
  X,
  Play,
  Pause,
  Check,
  Disc,
  Flame,
  Volume2,
  Loader2,
  Sparkles,
} from 'lucide-react';
import {
  RealAudioTrack,
  searchRealAudioTracks,
  realAudioPlayer,
  CURATED_ROYALTY_FREE_TRACKS,
} from '../services/audioApiService';
import { BhojpuriTrack } from '../data/bhojpuriMusic';

export type SelectedAudioTrack = BhojpuriTrack | RealAudioTrack;

export interface ReelsAudioSelectorProps {
  isOpen?: boolean;
  onClose?: () => void;
  onSelectTrack: (track: any) => void;
  selectedTrackId?: string | null;
  currentTrackTitle?: string;
  isInline?: boolean; // When true, renders directly inline without full-screen modal wrapper
  title?: string;
  subtitle?: string;
}

const QUICK_SEARCH_CHIPS = [
  'Hindi',
  'Bhojpuri',
  'Pawan Singh',
  'Khesari Lal',
  'Shilpi Raj',
  'Bollywood',
  'Dholak',
  'Lofi',
  'Cinematic',
];

const AUDIO_CATEGORIES = [
  'All',
  'Hindi',
  'Bhojpuri',
  'Folk & Dholak',
  'Lofi Beats',
  'Vlog Pop',
  'Cinematic',
  'Acoustic',
  'Royalty-Free',
] as const;

export const ReelsAudioSelector: React.FC<ReelsAudioSelectorProps> = ({
  isOpen = true,
  onClose,
  onSelectTrack,
  selectedTrackId,
  currentTrackTitle,
  isInline = false,
  title = 'Hindi & Bhojpuri Audio',
  subtitle = 'Tap any song to play/pause preview • Tap Use audio for Reels',
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [tracks, setTracks] = useState<RealAudioTrack[]>(CURATED_ROYALTY_FREE_TRACKS);
  const [isLoading, setIsLoading] = useState(false);
  const [previewingTrackId, setPreviewingTrackId] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchDebounceRef = useRef<NodeJS.Timeout | null>(null);

  // Synchronize audio player state listener
  useEffect(() => {
    realAudioPlayer.setListener((isPlaying, activeId) => {
      setPreviewingTrackId(isPlaying ? activeId : null);
    });

    return () => {
      realAudioPlayer.stop();
    };
  }, []);

  // Search effect with debounce
  useEffect(() => {
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
    }

    setIsLoading(true);
    searchDebounceRef.current = setTimeout(async () => {
      try {
        const results = await searchRealAudioTracks(searchQuery, selectedCategory);
        setTracks(results);
      } catch {
        // Keep current catalog on transient failure
      } finally {
        setIsLoading(false);
      }
    }, 220);

    return () => {
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
      }
    };
  }, [searchQuery, selectedCategory]);

  const handleTogglePlay = (track: RealAudioTrack, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();

    realAudioPlayer.playTrack({
      id: track.id,
      previewUrl: track.previewUrl,
      notes: track.notes,
      tempo: track.tempo,
    });
  };

  const handleSelect = (track: RealAudioTrack) => {
    realAudioPlayer.stop();
    const unified = {
      id: track.id,
      title: track.title,
      artist: track.artist,
      language: track.language || (track.category === 'Bhojpuri' ? 'Bhojpuri' : 'Hindi'),
      category: track.category,
      duration: track.duration,
      audioUrl: track.previewUrl,
      coverUrl: track.coverUrl,
      isRoyaltyFree: true,
      tags: track.tags || ['royalty-free', 'music'],
      notes: track.notes || [392, 440, 523, 587],
      tempo: track.tempo || 124,
    };
    onSelectTrack(unified);
    if (onClose) {
      onClose();
    }
  };

  if (!isOpen && !isInline) return null;

  const content = (
    <div
      id="reels-audio-selector"
      className={`flex flex-col ${
        isInline
          ? 'w-full bg-neutral-50 dark:bg-neutral-900/90 rounded-2xl p-3 sm:p-4 border border-neutral-200 dark:border-neutral-800'
          : 'bg-neutral-900 text-white border-t border-neutral-800 rounded-t-3xl sm:rounded-2xl p-4 sm:p-5 max-h-[88vh] sm:max-h-[82vh] w-full max-w-lg mx-auto shadow-2xl overflow-hidden'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between pb-2.5 border-b border-neutral-200/60 dark:border-neutral-800 flex-shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-rose-500 via-pink-500 to-amber-500 flex items-center justify-center text-white shadow-xs flex-shrink-0">
            <Music className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-neutral-900 dark:text-white truncate">
              {title}
            </h3>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
              {subtitle}
            </p>
          </div>
        </div>

        {!isInline && onClose && (
          <button
            id="reels-audio-selector-close-btn"
            type="button"
            onClick={() => {
              realAudioPlayer.stop();
              onClose();
            }}
            className="min-w-[40px] min-h-[40px] rounded-full text-neutral-400 hover:text-neutral-900 dark:hover:text-white flex items-center justify-center transition cursor-pointer"
            title="Close audio selector"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Instant Search Bar */}
      <div className="relative my-2.5 flex-shrink-0">
        <div className="flex items-center bg-white dark:bg-neutral-800 rounded-xl px-3 py-2 border border-neutral-200 dark:border-neutral-700/80 focus-within:border-rose-500 focus-within:ring-2 focus-within:ring-rose-500/20 shadow-xs transition">
          {isLoading ? (
            <Loader2 className="w-4 h-4 text-rose-500 mr-2 animate-spin flex-shrink-0" />
          ) : (
            <Search className="w-4 h-4 text-neutral-400 mr-2 flex-shrink-0" />
          )}
          <input
            ref={searchInputRef}
            id="reels-audio-search-input"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Hindi, Bhojpuri, Pawan Singh, Khesari Lal, Lofi..."
            className="w-full bg-transparent text-xs sm:text-sm text-neutral-900 dark:text-white placeholder-neutral-400 focus:outline-none font-medium"
          />
          {searchQuery && (
            <button
              id="clear-audio-search-btn"
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-neutral-400 hover:text-neutral-700 dark:hover:text-white p-0.5 transition cursor-pointer"
              title="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Quick Search Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1.5 mb-1 flex-shrink-0">
        <span className="text-[11px] font-semibold text-neutral-400 flex items-center gap-0.5 flex-shrink-0 mr-1">
          <Flame className="w-3 h-3 text-rose-500" /> Trending:
        </span>
        {QUICK_SEARCH_CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => {
              if (chip === 'Hindi' || chip === 'Bhojpuri') {
                setSearchQuery('');
                setSelectedCategory(chip);
              } else {
                setSearchQuery(chip);
                setSelectedCategory('All');
              }
            }}
            className="px-2.5 py-0.5 rounded-lg text-[11px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-neutral-700 border border-neutral-200/60 dark:border-neutral-700/60 whitespace-nowrap transition cursor-pointer"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2.5 mb-1.5 border-b border-neutral-200/50 dark:border-neutral-800/80 flex-shrink-0">
        {AUDIO_CATEGORIES.map((cat) => {
          const isSelected = selectedCategory === cat;
          return (
            <button
              key={cat}
              id={`audio-cat-${cat.toLowerCase().replace(/[^a-z0-9]/g, '-')}`}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                isSelected
                  ? 'bg-rose-500 text-white shadow-xs'
                  : 'bg-neutral-100 dark:bg-neutral-800/80 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-700'
              }`}
            >
              <span>{cat}</span>
            </button>
          );
        })}
      </div>

      {/* Selected Audio Indicator Banner */}
      {(selectedTrackId || currentTrackTitle) && (
        <div className="mb-2 p-2 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between text-xs flex-shrink-0">
          <div className="flex items-center gap-2 truncate">
            <Disc className="w-4 h-4 text-rose-500 animate-spin flex-shrink-0" />
            <span className="text-neutral-800 dark:text-neutral-200 truncate">
              Selected audio:{' '}
              <strong className="text-rose-600 dark:text-rose-400">
                {currentTrackTitle || 'Selected Soundtrack'}
              </strong>
            </span>
          </div>
          <span className="text-[11px] font-semibold text-rose-500 flex-shrink-0">
            Active
          </span>
        </div>
      )}

      {/* Track List — Tap song to play/pause, tap "Use audio" to select in Camera/Reel */}
      <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 min-h-[160px] max-h-[380px] sm:max-h-[440px]">
        {tracks.length === 0 && !isLoading ? (
          <div className="py-10 text-center text-xs text-neutral-400">
            <Music className="w-8 h-8 text-neutral-300 dark:text-neutral-700 mx-auto mb-2" />
            <p className="font-semibold text-neutral-700 dark:text-neutral-300">
              No songs found matching "{searchQuery}"
            </p>
            <p className="mt-1 text-neutral-500">
              Try searching "Hindi", "Bhojpuri", "Pawan Singh", or "Lofi"
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('All');
              }}
              className="mt-3 px-3 py-1.5 text-xs font-semibold text-rose-500 bg-rose-50 dark:bg-rose-950/40 rounded-lg hover:bg-rose-100 transition cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          tracks.map((track) => {
            const isPlaying = previewingTrackId === track.id;
            const isSelected =
              selectedTrackId === track.id ||
              (currentTrackTitle &&
                currentTrackTitle.toLowerCase().trim().includes(track.title.toLowerCase().trim()));
            const displayLang = track.language || track.category;

            return (
              <div
                key={track.id}
                id={`audio-track-${track.id}`}
                onClick={(e) => handleTogglePlay(track, e)}
                className={`group flex items-center justify-between p-2 sm:p-2.5 rounded-xl border transition cursor-pointer ${
                  isPlaying
                    ? 'bg-rose-500/10 dark:bg-neutral-800 border-rose-500/60 ring-1 ring-rose-500/35'
                    : isSelected
                    ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-500 shadow-xs'
                    : 'bg-white dark:bg-neutral-800/60 border-neutral-200/80 dark:border-neutral-700/60 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                }`}
              >
                {/* Left: Cover Artwork + Play/Pause overlay + Track info */}
                <div className="flex items-center gap-2.5 min-w-0 pr-2">
                  <button
                    type="button"
                    onClick={(e) => handleTogglePlay(track, e)}
                    className="relative w-11 h-11 rounded-xl overflow-hidden flex-shrink-0 border border-neutral-200/60 dark:border-neutral-700 cursor-pointer group/cover"
                    title={isPlaying ? 'Pause song' : 'Play song preview'}
                    aria-label={isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                  >
                    <img
                      src={track.coverUrl}
                      alt={track.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <span
                      className={`absolute inset-0 flex items-center justify-center transition ${
                        isPlaying
                          ? 'bg-black/50 text-white'
                          : 'bg-black/35 group-hover/cover:bg-black/55 text-white'
                      }`}
                    >
                      {isPlaying ? (
                        <Pause className="w-4 h-4 fill-white" />
                      ) : (
                        <Play className="w-4 h-4 fill-white ml-0.5" />
                      )}
                    </span>
                  </button>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h4 className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-white truncate">
                        {track.title}
                      </h4>
                      {isPlaying && (
                        <Volume2 className="w-3.5 h-3.5 text-rose-500 animate-pulse flex-shrink-0" />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                      <span className="truncate">{track.artist}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-rose-500 font-semibold flex-shrink-0">
                        {displayLang}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums flex-shrink-0">{track.duration}</span>
                    </div>
                  </div>
                </div>

                {/* Right: Use Audio Button */}
                <div className="flex items-center flex-shrink-0">
                  <button
                    type="button"
                    id={`use-audio-track-${track.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelect(track);
                    }}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition active:scale-95 cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                      isSelected
                        ? 'bg-rose-500 text-white shadow-xs'
                        : 'bg-gradient-to-r from-amber-500 via-rose-500 to-fuchsia-600 text-white hover:opacity-95'
                    }`}
                  >
                    {isSelected ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Selected</span>
                      </>
                    ) : (
                      <span>Use audio</span>
                    )}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Info */}
      <div className="mt-2 pt-2 border-t border-neutral-200/60 dark:border-neutral-800/80 flex items-center justify-between text-[11px] text-neutral-400 flex-shrink-0">
        <span className="flex items-center gap-1">
          <Sparkles className="w-3 h-3 text-amber-500" /> Tap song to play/pause
        </span>
        <span className="tabular-nums">{tracks.length} tracks</span>
      </div>
    </div>
  );

  if (isInline) {
    return content;
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex flex-col justify-end sm:justify-center sm:p-4 animate-in fade-in duration-150">
      {content}
    </div>
  );
};
