import React, { useState, useEffect, useRef } from 'react';
import {
  Music,
  Search,
  X,
  Play,
  Pause,
  Check,
  Disc,
  Loader2,
  ShieldCheck,
  Upload,
  AlertCircle,
  Trash2,
  Headphones,
  CloudUpload,
} from 'lucide-react';
import {
  RealAudioTrack,
  searchRealAudioTracks,
  fetchVerifiedSupabaseAudioTracks,
  realAudioPlayer,
  validateCustomAudioFile,
  uploadVerifiedAudioTrack,
  addSessionAudioTrack,
  removeSessionAudioTrack,
  subscribeSessionAudioTracks,
  formatAudioDuration,
  ADMIN_MAX_AUDIO_DURATION_SEC,
  USER_MAX_AUDIO_DURATION_SEC,
  REQUIRED_PREVIEW_TEST_SECONDS,
  AUDIO_DEFAULT_FILTER,
  AUDIO_RIGHTS_CONFIRMATION_TEXT,
  AUDIO_UPLOAD_POLICY_NOTE,
} from '../services/audioApiService';
import { isSuperAdmin } from '../constants/admin';
import { supabase } from '../lib/supabase';
import { BhojpuriTrack } from '../data/bhojpuriMusic';
import { SAMPLE_COVER_ASSETS } from '../data/sampleAudioTracks';
import { formatBytes } from '../utils/videoCompressor';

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
  initialTab?: 'library' | 'upload';
  currentUserEmail?: string | null;
}

const AUDIO_CATEGORIES = [
  AUDIO_DEFAULT_FILTER,
  'All',
  'Hindi',
  'Bhojpuri',
  'Folk & Dholak',
  'Lofi Beats',
  'Acoustic',
  'Cinematic',
  'My Audio',
] as const;

const UPLOAD_LANGUAGES = ['Original', 'Hindi', 'Bhojpuri'] as const;

export const ReelsAudioSelector: React.FC<ReelsAudioSelectorProps> = ({
  isOpen = true,
  onClose,
  onSelectTrack,
  selectedTrackId,
  currentTrackTitle,
  isInline = false,
  title = 'Verified Audio Library',
  subtitle = 'Licensed / Original tracks from Supabase Storage & your uploads',
  initialTab = 'library',
  currentUserEmail,
}) => {
  const [activeTab, setActiveTab] = useState<'library' | 'upload'>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>(AUDIO_DEFAULT_FILTER);
  const [tracks, setTracks] = useState<RealAudioTrack[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [previewingTrackId, setPreviewingTrackId] = useState<string | null>(null);
  const [sessionVersion, setSessionVersion] = useState(0);
  const [authUserEmail, setAuthUserEmail] = useState<string | null>(currentUserEmail ?? null);

  // Custom upload state ("My Audio / Upload File" tab)
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadObjectUrl, setUploadObjectUrl] = useState<string>('');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadLanguage, setUploadLanguage] = useState<string>('Original');
  const [uploadDurationSec, setUploadDurationSec] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [isValidatingUpload, setIsValidatingUpload] = useState(false);
  const [isPublishingUpload, setIsPublishingUpload] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);

  // Mandatory listen-and-test preview state (prevents publishing untested/bad audio)
  const [hasTestedAudio, setHasTestedAudio] = useState(false);
  const [listenedSeconds, setListenedSeconds] = useState(0);
  const [previewPlayError, setPreviewPlayError] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewAudioRef = useRef<HTMLAudioElement>(null);
  const lastPreviewTimeRef = useRef<number>(0);
  const hasStartedPreviewRef = useRef<boolean>(false);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const uploadObjectUrlRef = useRef<string>('');
  uploadObjectUrlRef.current = uploadObjectUrl;

  const effectiveEmail = currentUserEmail ?? authUserEmail;
  const isAdminUser = isSuperAdmin(effectiveEmail);
  const isSignedIn = Boolean(effectiveEmail);
  const maxDurationSec = isAdminUser ? ADMIN_MAX_AUDIO_DURATION_SEC : USER_MAX_AUDIO_DURATION_SEC;
  const maxDurationLabel = isAdminUser ? '4:00 (240s)' : '2:00 (120s)';
  const requiredListenSeconds =
    uploadDurationSec > 0
      ? Math.min(REQUIRED_PREVIEW_TEST_SECONDS, Math.max(1, Number((uploadDurationSec * 0.8).toFixed(1))))
      : REQUIRED_PREVIEW_TEST_SECONDS;

  // Detect live Supabase session email so admin 3–4 min MP3 permission is accurate across every modal caller
  useEffect(() => {
    if (currentUserEmail !== undefined) {
      setAuthUserEmail(currentUserEmail);
      return;
    }
    let mounted = true;
    supabase?.auth
      .getUser()
      .then(({ data }) => {
        if (mounted) setAuthUserEmail(data?.user?.email || null);
      })
      .catch(() => {
        if (mounted) setAuthUserEmail(null);
      });
    return () => {
      mounted = false;
    };
  }, [currentUserEmail]);

  // Synchronize audio player state listener
  useEffect(() => {
    realAudioPlayer.setListener((isPlaying, activeId) => {
      setPreviewingTrackId(isPlaying ? activeId : null);
    });

    const unsubSession = subscribeSessionAudioTracks(() => {
      setSessionVersion((v) => v + 1);
    });

    return () => {
      unsubSession();
      realAudioPlayer.stop();
      if (uploadObjectUrlRef.current) {
        try {
          URL.revokeObjectURL(uploadObjectUrlRef.current);
        } catch {}
      }
    };
  }, []);

  // Load ONLY verified Supabase Storage tracks + current-session uploads
  useEffect(() => {
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
    }

    setIsLoading(true);
    let cancelled = false;
    searchDebounceRef.current = setTimeout(async () => {
      try {
        const results = await searchRealAudioTracks(searchQuery, selectedCategory);
        if (!cancelled) {
          setTracks(results);
        }
      } catch {
        if (!cancelled) {
          setTracks([]);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }, 150);

    return () => {
      cancelled = true;
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
      }
    };
  }, [searchQuery, selectedCategory, sessionVersion]);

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
      language: track.language || track.category,
      category: track.category,
      duration: track.duration,
      durationSec: track.durationSeconds,
      audioUrl: track.previewUrl,
      previewUrl: track.previewUrl,
      coverUrl: track.coverUrl,
      source: track.source,
      licenseLabel: 'Licensed / Original' as const,
      isRoyaltyFree: true,
      isCustomUpload: Boolean(track.isCustomUpload),
      rightsConfirmed: Boolean(track.rightsConfirmed ?? !track.isCustomUpload),
      file: track.file,
      tags: track.tags || ['licensed', 'original'],
    };
    onSelectTrack(unified);
    if (onClose) {
      onClose();
    }
  };

  const clearPendingUpload = (keepSuccess = false) => {
    realAudioPlayer.stop();
    if (previewAudioRef.current) {
      try {
        previewAudioRef.current.pause();
        previewAudioRef.current.currentTime = 0;
      } catch {}
    }
    if (uploadObjectUrlRef.current) {
      try {
        URL.revokeObjectURL(uploadObjectUrlRef.current);
      } catch {}
    }
    setUploadFile(null);
    setUploadObjectUrl('');
    setUploadTitle('');
    setUploadDurationSec(0);
    setUploadError(null);
    if (!keepSuccess) setUploadSuccess(null);
    setRightsConfirmed(false);
    setHasTestedAudio(false);
    setListenedSeconds(0);
    setPreviewPlayError(null);
    lastPreviewTimeRef.current = 0;
    hasStartedPreviewRef.current = false;
  };

  const handleUploadFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    clearPendingUpload();
    setIsValidatingUpload(true);
    setUploadError(null);

    const validation = await validateCustomAudioFile(file, { isAdmin: isAdminUser });
    setIsValidatingUpload(false);

    if (!validation.valid) {
      setUploadError(validation.error || 'Invalid audio file.');
      return;
    }

    const objUrl = URL.createObjectURL(file);
    const cleanTitle =
      file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'My Original Audio';
    setUploadFile(file);
    setUploadObjectUrl(objUrl);
    setUploadTitle(cleanTitle);
    setUploadDurationSec(validation.durationSec);
    setRightsConfirmed(false);
    setHasTestedAudio(false);
    setListenedSeconds(0);
    setPreviewPlayError(null);
  };

  const handlePreviewPlayStart = () => {
    realAudioPlayer.stop();
    hasStartedPreviewRef.current = true;
    setPreviewPlayError(null);
    lastPreviewTimeRef.current = previewAudioRef.current?.currentTime || 0;
  };

  const handlePreviewTimeUpdate = (e: React.SyntheticEvent<HTMLAudioElement>) => {
    const el = e.currentTarget;
    if (el.paused || !hasStartedPreviewRef.current) return;
    const now = el.currentTime;
    const delta = now - lastPreviewTimeRef.current;
    lastPreviewTimeRef.current = now;
    // Ignore large jumps (scrubbing forward does not bypass listen-test)
    if (delta > 0 && delta <= 1.5) {
      setListenedSeconds((prev) => {
        const next = Number((prev + delta).toFixed(2));
        if (next >= requiredListenSeconds) {
          setHasTestedAudio(true);
        }
        return next;
      });
    }
  };

  const handlePreviewEnded = () => {
    if (hasStartedPreviewRef.current) {
      setHasTestedAudio(true);
      setListenedSeconds((prev) => Math.max(prev, requiredListenSeconds));
    }
  };

  const handlePreviewError = () => {
    setHasTestedAudio(false);
    setPreviewPlayError(
      'Ye audio file browser mein play nahi ho rahi. Kripya sahi MP3/WAV/M4A file select karein.'
    );
  };

  const canFinalizeUpload = Boolean(
    uploadFile && uploadObjectUrl && hasTestedAudio && rightsConfirmed && !previewPlayError
  );

  const handleAttachUploadedAudio = () => {
    if (!canFinalizeUpload || !uploadFile) return;
    realAudioPlayer.stop();

    const stableUrl = URL.createObjectURL(uploadFile);
    const trackId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const newTrack: RealAudioTrack = {
      id: trackId,
      title: uploadTitle.trim() || 'My Original Audio',
      artist: 'My Upload (This Session)',
      language: uploadLanguage,
      category: uploadLanguage,
      duration: uploadDurationSec > 0 ? formatAudioDuration(uploadDurationSec) : 'Custom',
      durationSeconds: uploadDurationSec || 30,
      previewUrl: stableUrl,
      coverUrl:
        uploadLanguage === 'Bhojpuri'
          ? SAMPLE_COVER_ASSETS.bhojpuriFolk
          : SAMPLE_COVER_ASSETS.hindiRomantic,
      source: 'User Upload',
      licenseLabel: 'Licensed / Original',
      isRoyaltyFree: true,
      isCustomUpload: true,
      rightsConfirmed: true,
      previewTested: true,
      file: uploadFile,
      tags: ['my audio', 'original', 'licensed', uploadLanguage.toLowerCase()],
    };

    addSessionAudioTrack(newTrack);
    handleSelect(newTrack);
    clearPendingUpload();
  };

  const handlePublishToLibrary = async () => {
    if (!canFinalizeUpload || !uploadFile || isPublishingUpload) return;
    if (!isSignedIn) {
      setUploadError('Audio library mein publish karne ke liye pehle Google se sign in karein.');
      return;
    }

    realAudioPlayer.stop();
    setIsPublishingUpload(true);
    setUploadError(null);
    setUploadSuccess(null);

    const result = await uploadVerifiedAudioTrack({
      file: uploadFile,
      title: uploadTitle.trim() || 'Original Audio',
      language: uploadLanguage,
      durationSeconds: uploadDurationSec,
      rightsConfirmed,
      previewTested: hasTestedAudio,
    });

    setIsPublishingUpload(false);

    if (!result.success) {
      setUploadError(result.error || 'Audio publish failed.');
      return;
    }

    // Refresh library so admin's approved MP3 or user's pending_review entry appears cleanly
    try {
      await fetchVerifiedSupabaseAudioTracks(true);
    } catch {}
    setSessionVersion((v) => v + 1);

    const statusMsg =
      result.status === 'approved'
        ? `"${result.track?.title || uploadTitle}" Verified Audio Library mein live ho gaya hai!`
        : `"${result.track?.title || uploadTitle}" review ke liye submit ho gaya hai. Admin approval ke baad library mein live hoga.`;

    clearPendingUpload(true);
    setUploadSuccess(statusMsg);
  };

  const handleRemoveSessionTrack = (trackId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (previewingTrackId === trackId) {
      realAudioPlayer.stop();
    }
    removeSessionAudioTrack(trackId);
  };

  if (!isOpen && !isInline) return null;

  const verifiedSafeTracks = tracks.filter(
    (track) =>
      !track.isCustomUpload &&
      track.source === 'Supabase Storage' &&
      track.status !== 'pending_review'
  );
  const myAudioTracks = tracks.filter(
    (track) => Boolean(track.isCustomUpload) || track.status === 'pending_review'
  );

  const renderTrackRow = (track: RealAudioTrack) => {
    const isPlaying = previewingTrackId === track.id;
    const isSelected =
      selectedTrackId === track.id ||
      (currentTrackTitle &&
        currentTrackTitle.toLowerCase().trim() === track.title.toLowerCase().trim());
    const displayLang = track.language || track.category;

    return (
      <div
        key={track.id}
        id={`audio-track-${track.id}`}
        onClick={(e) => handleTogglePlay(track, e)}
        className={`group flex items-center justify-between p-2 sm:p-2.5 rounded-xl border transition cursor-pointer ${
          isPlaying
            ? 'bg-emerald-500/10 dark:bg-neutral-800 border-emerald-500/60 ring-1 ring-emerald-500/35'
            : isSelected
            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-500 shadow-xs'
            : 'bg-white dark:bg-neutral-800/60 border-neutral-200/80 dark:border-neutral-700/60 hover:bg-neutral-100 dark:hover:bg-neutral-800'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 pr-2">
          <button
            type="button"
            onClick={(e) => handleTogglePlay(track, e)}
            className="relative w-11 h-11 rounded-xl overflow-hidden flex-shrink-0 border border-neutral-200/60 dark:border-neutral-700 cursor-pointer"
            title={isPlaying ? 'Pause preview' : 'Play preview'}
            aria-label={isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          >
            <img
              src={track.coverUrl}
              alt={track.title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white">
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-white" />
              ) : (
                <Play className="w-4 h-4 fill-white ml-0.5" />
              )}
            </span>
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h4 className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-white truncate max-w-[160px] sm:max-w-[200px]">
                {track.title}
              </h4>
              {track.status === 'pending_review' ? (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[9px] font-bold whitespace-nowrap flex-shrink-0">
                  Pending Review
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[9px] font-bold whitespace-nowrap flex-shrink-0">
                  <ShieldCheck className="w-2.5 h-2.5" />
                  Licensed / Original
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
              <span className="truncate">{track.artist}</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex-shrink-0">
                {displayLang}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums flex-shrink-0">{track.duration}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          {track.isCustomUpload && track.previewUrl?.startsWith('blob:') && (
            <button
              type="button"
              onClick={(e) => handleRemoveSessionTrack(track.id, e)}
              className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-500 hover:bg-neutral-200 dark:hover:bg-neutral-700 cursor-pointer"
              title="Remove session audio"
              aria-label={`Remove ${track.title}`}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            id={`use-audio-track-${track.id}`}
            onClick={(e) => {
              e.stopPropagation();
              handleSelect(track);
            }}
            className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-bold transition active:scale-95 cursor-pointer flex items-center gap-1 whitespace-nowrap ${
              isSelected
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white hover:opacity-95'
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
  };

  const showBothSections =
    selectedCategory === AUDIO_DEFAULT_FILTER || selectedCategory === 'All';

  const content = (
    <div
      id="reels-audio-selector"
      className={`flex flex-col ${
        isInline
          ? 'w-full bg-neutral-50 dark:bg-neutral-900/90 rounded-2xl p-3 sm:p-4 border border-neutral-200 dark:border-neutral-800'
          : 'bg-neutral-900 text-white border-t border-neutral-800 rounded-t-3xl sm:rounded-2xl p-4 sm:p-5 max-h-[88vh] sm:max-h-[82vh] w-full max-w-lg mx-auto shadow-2xl overflow-hidden'
      }`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".mp3,.wav,.m4a,.ogg,.webm,audio/mpeg,audio/mp3,audio/wav,audio/mp4,audio/x-m4a,audio/ogg,audio/webm"
        className="hidden"
        onChange={handleUploadFileChange}
      />

      {/* Header */}
      <div className="flex items-center justify-between pb-2.5 border-b border-neutral-200/60 dark:border-neutral-800 flex-shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-sky-500 flex items-center justify-center text-white shadow-xs flex-shrink-0">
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

      {/* Primary Mode Tabs: Library vs My Audio / Upload File */}
      <div className="grid grid-cols-2 gap-1.5 my-2.5 p-1 rounded-xl bg-neutral-200/70 dark:bg-neutral-800/80 flex-shrink-0">
        <button
          id="audio-tab-library"
          type="button"
          onClick={() => {
            realAudioPlayer.stop();
            setActiveTab('library');
          }}
          className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
            activeTab === 'library'
              ? 'bg-white dark:bg-neutral-950 text-neutral-900 dark:text-white shadow-xs'
              : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
          <span>Licensed Library</span>
        </button>
        <button
          id="audio-tab-upload"
          type="button"
          onClick={() => {
            realAudioPlayer.stop();
            setActiveTab('upload');
          }}
          className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
            activeTab === 'upload'
              ? 'bg-white dark:bg-neutral-950 text-neutral-900 dark:text-white shadow-xs'
              : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
          }`}
        >
          <Upload className="w-3.5 h-3.5 text-amber-500" />
          <span>My Audio / Upload File</span>
        </button>
      </div>

      {activeTab === 'library' ? (
        <>
          {/* Search Bar */}
          <div className="relative mb-2 flex-shrink-0">
            <div className="flex items-center bg-white dark:bg-neutral-800 rounded-xl px-3 py-2 border border-neutral-200 dark:border-neutral-700/80 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20 shadow-xs transition">
              {isLoading ? (
                <Loader2 className="w-4 h-4 text-emerald-500 mr-2 animate-spin flex-shrink-0" />
              ) : (
                <Search className="w-4 h-4 text-neutral-400 mr-2 flex-shrink-0" />
              )}
              <input
                ref={searchInputRef}
                id="reels-audio-search-input"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search verified Hindi, Bhojpuri, or My Audio..."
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

          {/* Language & Category Filter Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 mb-1.5 border-b border-neutral-200/50 dark:border-neutral-800/80 flex-shrink-0">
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
                      ? 'bg-emerald-600 text-white shadow-xs'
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
            <div className="mb-2 p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between text-xs flex-shrink-0">
              <div className="flex items-center gap-2 truncate">
                <Disc className="w-4 h-4 text-emerald-500 animate-spin flex-shrink-0" />
                <span className="text-neutral-800 dark:text-neutral-200 truncate">
                  Selected:{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {currentTrackTitle || 'Selected Audio'}
                  </strong>
                </span>
              </div>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30 flex-shrink-0">
                Licensed / Original
              </span>
            </div>
          )}

          {/* Track List Grouped into Verified Safe & My Audio */}
          <div className="flex-1 overflow-y-auto space-y-3 pr-1 min-h-[160px] max-h-[360px] sm:max-h-[420px]">
            {tracks.length === 0 && !isLoading ? (
              <div className="py-8 px-4 text-center text-xs text-neutral-400 space-y-2">
                <ShieldCheck className="w-8 h-8 text-emerald-500/70 mx-auto" />
                <p className="font-semibold text-neutral-800 dark:text-neutral-200">
                  {searchQuery
                    ? `No verified tracks found for "${searchQuery}"`
                    : selectedCategory === 'My Audio'
                    ? 'No uploaded audio in this session yet'
                    : 'No verified tracks available in this filter yet'}
                </p>
                <p className="text-[11px] text-neutral-500 max-w-xs mx-auto leading-relaxed">
                  Only Licensed / Original tracks from Supabase Storage and audio you upload in this session are shown.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {(searchQuery || selectedCategory !== AUDIO_DEFAULT_FILTER) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedCategory(AUDIO_DEFAULT_FILTER);
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200 bg-neutral-200 dark:bg-neutral-800 rounded-lg hover:bg-neutral-300 dark:hover:bg-neutral-700 transition cursor-pointer"
                    >
                      Reset Filter
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('upload')}
                    className="px-3 py-1.5 text-xs font-bold text-white bg-amber-600 hover:bg-amber-500 rounded-lg transition cursor-pointer flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload My Audio</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {(verifiedSafeTracks.length > 0 ||
                  (showBothSections && !isLoading)) && (
                  <section aria-label="Verified Safe" className="space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <div className="flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                        <h4 className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                          Verified Safe
                        </h4>
                        <span className="text-[10px] text-neutral-500 dark:text-neutral-400 hidden sm:inline">
                          Supabase Storage
                        </span>
                      </div>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 tabular-nums">
                        {verifiedSafeTracks.length}
                      </span>
                    </div>
                    {verifiedSafeTracks.length > 0 ? (
                      <div className="space-y-1.5">
                        {verifiedSafeTracks.map(renderTrackRow)}
                      </div>
                    ) : (
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 px-2.5 py-2 rounded-xl border border-dashed border-neutral-200 dark:border-neutral-700/80">
                        No approved tracks found in Supabase Storage yet.
                      </p>
                    )}
                  </section>
                )}

                {(myAudioTracks.length > 0 ||
                  (showBothSections && !isLoading)) && (
                  <section aria-label="My Audio" className="space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <div className="flex items-center gap-1.5">
                        <Upload className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                        <h4 className="text-[11px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                          My Audio
                        </h4>
                        <span className="text-[10px] text-neutral-500 dark:text-neutral-400 hidden sm:inline">
                          Uploaded this session
                        </span>
                      </div>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 tabular-nums">
                        {myAudioTracks.length}
                      </span>
                    </div>
                    {myAudioTracks.length > 0 ? (
                      <div className="space-y-1.5">
                        {myAudioTracks.map(renderTrackRow)}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-dashed border-neutral-200 dark:border-neutral-700/80">
                        <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          No audio uploaded in this session yet.
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveTab('upload')}
                          className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap cursor-pointer"
                        >
                          Upload file
                        </button>
                      </div>
                    )}
                  </section>
                )}
              </>
            )}
          </div>

          <div className="mt-2 pt-2 border-t border-neutral-200/60 dark:border-neutral-800/80 flex items-center justify-between text-[11px] text-neutral-400 flex-shrink-0">
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-emerald-500" />
              Supabase Storage & session uploads only
            </span>
            <span className="tabular-nums">{tracks.length} tracks</span>
          </div>
        </>
      ) : (
        /* MY AUDIO / UPLOAD FILE TAB */
        <div className="space-y-3 overflow-y-auto max-h-[460px] pr-0.5">
          {/* Role-aware upload duration limit badge */}
          <div
            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-[11px] font-semibold ${
              isAdminUser
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                : 'bg-sky-500/10 border-sky-500/30 text-sky-800 dark:text-sky-200'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
              {isAdminUser
                ? 'Admin Direct MP3: 3–4 min (max 4:00)'
                : 'Creator Audio: 1–2 min (max 2:00)'}
            </span>
            <span className="text-[10px] opacity-85 tabular-nums flex-shrink-0">
              Max 25 MB
            </span>
          </div>

          <button
            id="audio-upload-choose-file-btn"
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isValidatingUpload || isPublishingUpload}
            className="w-full p-4 rounded-2xl border-2 border-dashed border-neutral-300 dark:border-neutral-700 hover:border-amber-500 bg-white dark:bg-neutral-800/50 transition flex flex-col items-center justify-center gap-2 text-center cursor-pointer disabled:opacity-60"
          >
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
              {isValidatingUpload ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Upload className="w-5 h-5" />
              )}
            </div>
            <div>
              <p className="text-xs font-bold text-neutral-900 dark:text-white">
                {isValidatingUpload ? 'Checking audio file...' : 'Choose MP3 / Audio File'}
              </p>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                MP3, WAV, M4A, OGG, or WebM • Max 25 MB • Max {maxDurationLabel}
              </p>
              <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1 font-medium">
                File seedha live nahi hogi — pehle sun kar test karna zaroori hai.
              </p>
            </div>
          </button>

          <p
            id="audio-upload-policy-note"
            className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] leading-snug text-amber-900 dark:text-amber-200"
          >
            <AlertCircle className="w-3.5 h-3.5 text-amber-500 flex-shrink-0 mt-0.5" />
            <span>{AUDIO_UPLOAD_POLICY_NOTE}</span>
          </p>

          {uploadSuccess && (
            <div
              role="status"
              className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-200 text-xs flex items-start gap-2"
            >
              <Check className="w-4 h-4 flex-shrink-0 mt-0.5 text-emerald-500" />
              <span>{uploadSuccess}</span>
            </div>
          )}

          {uploadError && (
            <div
              role="alert"
              className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700/60 text-rose-700 dark:text-rose-200 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-500" />
              <span>{uploadError}</span>
            </div>
          )}

          {uploadFile && (
            <div className="space-y-3 p-3 rounded-2xl bg-white dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-bold text-neutral-900 dark:text-white truncate max-w-[200px]">
                      {uploadFile.name}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-200 text-[9px] font-bold flex-shrink-0">
                      Draft Preview
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums mt-0.5">
                    {formatBytes(uploadFile.size)}
                    {uploadDurationSec > 0 ? ` • ${formatAudioDuration(uploadDurationSec)}` : ''}
                    {` • Limit ${formatAudioDuration(maxDurationSec)}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => clearPendingUpload()}
                  disabled={isPublishingUpload}
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-500 hover:bg-neutral-100 dark:hover:bg-neutral-700 cursor-pointer disabled:opacity-50"
                  aria-label="Clear uploaded audio"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {/* Mandatory Listen & Test Preview Player */}
              <div
                className={`p-2.5 rounded-xl border space-y-2 ${
                  hasTestedAudio
                    ? 'bg-emerald-500/10 border-emerald-500/35'
                    : 'bg-amber-500/10 border-amber-500/35'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                  <span className="flex items-center gap-1.5 text-neutral-800 dark:text-neutral-100">
                    <Headphones className={`w-3.5 h-3.5 ${hasTestedAudio ? 'text-emerald-500' : 'text-amber-500'}`} />
                    {hasTestedAudio
                      ? 'Audio sun kar test ho gaya ✓'
                      : `Step 1: Audio sun kar test karein (${Math.min(listenedSeconds, requiredListenSeconds).toFixed(0)}/${Math.ceil(requiredListenSeconds)}s)`}
                  </span>
                  {hasTestedAudio && (
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      Verified
                    </span>
                  )}
                </div>

                <audio
                  ref={previewAudioRef}
                  src={uploadObjectUrl}
                  controls
                  preload="auto"
                  onPlay={handlePreviewPlayStart}
                  onTimeUpdate={handlePreviewTimeUpdate}
                  onEnded={handlePreviewEnded}
                  onError={handlePreviewError}
                  className="w-full h-9"
                />

                {!hasTestedAudio && !previewPlayError && (
                  <div className="h-1.5 rounded-full bg-neutral-200 dark:bg-neutral-700 overflow-hidden">
                    <div
                      className="h-full bg-amber-500 transition-all duration-200"
                      style={{
                        width: `${Math.min(100, (listenedSeconds / requiredListenSeconds) * 100)}%`,
                      }}
                    />
                  </div>
                )}

                {previewPlayError && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-300">
                    {previewPlayError}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 mb-1">
                    Track Title
                  </label>
                  <input
                    type="text"
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    placeholder="My Original Audio"
                    maxLength={140}
                    className="w-full rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 px-2.5 py-1.5 text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 mb-1">
                    Language
                  </label>
                  <select
                    value={uploadLanguage}
                    onChange={(e) => setUploadLanguage(e.target.value)}
                    className="w-full rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 px-2 py-1.5 text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-amber-500"
                  >
                    {UPLOAD_LANGUAGES.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Mandatory Rights Confirmation Checkbox */}
              <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-neutral-800 dark:text-amber-100 cursor-pointer select-none">
                <input
                  id="audio-upload-rights-checkbox"
                  type="checkbox"
                  checked={rightsConfirmed}
                  onChange={(e) => setRightsConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-emerald-600 rounded flex-shrink-0 cursor-pointer"
                />
                <span className="leading-snug font-medium">
                  Step 2: {AUDIO_RIGHTS_CONFIRMATION_TEXT}
                </span>
              </label>

              {/* Action buttons locked until preview test AND rights confirmation */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  id="audio-upload-publish-btn"
                  type="button"
                  disabled={!canFinalizeUpload || isPublishingUpload || !isSignedIn}
                  onClick={handlePublishToLibrary}
                  title={
                    !isSignedIn
                      ? 'Sign in with Google to publish audio to library'
                      : !hasTestedAudio
                      ? 'Listen and test your audio preview first'
                      : !rightsConfirmed
                      ? 'Tick the rights/copyright confirmation checkbox first'
                      : undefined
                  }
                  className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  {isPublishingUpload ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Publishing...</span>
                    </>
                  ) : (
                    <>
                      <CloudUpload className="w-4 h-4" />
                      <span>
                        {isAdminUser ? 'Publish Live (MP3)' : 'Submit for Review'}
                      </span>
                    </>
                  )}
                </button>

                <button
                  id="audio-upload-attach-btn"
                  type="button"
                  disabled={!canFinalizeUpload || isPublishingUpload}
                  onClick={handleAttachUploadedAudio}
                  className="w-full py-2.5 px-3 rounded-xl bg-neutral-900 dark:bg-neutral-100 hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed text-white dark:text-neutral-900 font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Use in Reel</span>
                </button>
              </div>

              {!isSignedIn && (
                <p className="text-[10px] text-neutral-500 dark:text-neutral-400 text-center">
                  Library mein direct publish karne ke liye Google se sign in karein.
                </p>
              )}
            </div>
          )}
        </div>
      )}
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
