import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  Music,
  Play,
  Pause,
  Clapperboard,
  Bookmark,
  Share2,
  ArrowLeft,
  Check,
  Eye,
  Volume2,
} from 'lucide-react';
import { Reel } from '../types';
import { BHOJPURI_MUSIC_LIBRARY } from '../data/bhojpuriMusic';
import {
  HINDI_BHOJPURI_SAMPLE_TRACKS,
  SampleAudioTrack,
} from '../data/sampleAudioTracks';
import {
  CURATED_ROYALTY_FREE_TRACKS,
  realAudioPlayer,
} from '../services/audioApiService';
import { pauseAllMedia } from '../utils/mediaCoordinator';
import { getVideoPlaybackCandidates } from '../utils/persistentMediaStore';

interface AudioDetailSheetProps {
  isOpen: boolean;
  onClose: () => void;
  audioTitle: string;
  audioArtist?: string;
  audioCoverUrl?: string;
  audioUrl?: string;
  currentReelId?: string;
  allReels: Reel[];
  reelViewsMap?: Record<string, number>;
  onUseAudio: (
    audioTitle: string,
    audioArtist?: string,
    audioUrl?: string,
    audioCover?: string
  ) => void;
  onSelectReel?: (reelId: string) => void;
}

const SAVED_AUDIO_STORAGE_KEY = 'jhalak_saved_audios_v1';

function normalizeAudioName(raw?: string): string {
  if (!raw) return '';
  return raw.split('•')[0].split('—')[0].trim().toLowerCase();
}

function formatCompactCount(count?: number): string {
  const val = typeof count === 'number' && count >= 0 ? count : 0;
  if (val >= 1_000_000) {
    return `${(val / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (val >= 1_000) {
    return `${(val / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return `${val}`;
}

function formatSeconds(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const whole = Math.floor(sec);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function isImageUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  return (
    url.startsWith('data:image/') ||
    /\.(jpg|jpeg|png|webp|gif|avif)(\?|$)/i.test(url)
  );
}

export const AudioDetailSheet: React.FC<AudioDetailSheetProps> = ({
  isOpen,
  onClose,
  audioTitle,
  audioArtist,
  audioCoverUrl,
  audioUrl,
  currentReelId,
  allReels,
  reelViewsMap = {},
  onUseAudio,
  onSelectReel,
}) => {
  const safeTitle = (audioTitle || 'Original Audio').trim();
  const cleanTitle = safeTitle.includes('•')
    ? safeTitle.split('•')[0].trim()
    : safeTitle.includes('—')
    ? safeTitle.split('—')[0].trim()
    : safeTitle;
  const cleanArtist =
    audioArtist ||
    (safeTitle.includes('•')
      ? safeTitle.split('•')[1]?.trim()
      : safeTitle.includes('—')
      ? safeTitle.split('—')[1]?.trim()
      : 'Original Audio');

  const audioStorageKey = `${cleanTitle.toLowerCase()}::${(cleanArtist || '').toLowerCase()}`;

  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [previewCurrentTime, setPreviewCurrentTime] = useState(0);
  const [previewDuration, setPreviewDuration] = useState(30);
  const [coverImgFailed, setCoverImgFailed] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [languageFilter, setLanguageFilter] = useState<
    'All' | 'Hindi' | 'Bhojpuri' | 'Bhakti' | 'Romantic'
  >('All');
  const [playingSampleTrackId, setPlayingSampleTrackId] = useState<string | null>(null);
  const [isSavedAudio, setIsSavedAudio] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(SAVED_AUDIO_STORAGE_KEY);
      if (!raw) return false;
      const list = JSON.parse(raw);
      return Array.isArray(list) && list.includes(audioStorageKey);
    } catch {
      return false;
    }
  });

  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const synthIntervalRef = useRef<number | null>(null);
  const synthProgressIntervalRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Sync saved state when track changes
  useEffect(() => {
    setCoverImgFailed(false);
    try {
      const raw = localStorage.getItem(SAVED_AUDIO_STORAGE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      setIsSavedAudio(Array.isArray(list) && list.includes(audioStorageKey));
    } catch {
      setIsSavedAudio(false);
    }
  }, [audioStorageKey]);

  // Subscribe to sample track audio player updates
  useEffect(() => {
    if (!isOpen) return;
    realAudioPlayer.setListener((isPlaying, activeId) => {
      setPlayingSampleTrackId(isPlaying ? activeId : null);
    });
    return () => {
      realAudioPlayer.stop();
    };
  }, [isOpen]);

  // Filtered Hindi, Bhojpuri, Bhakti & Romantic audio shelf tracks
  const filteredSampleTracks = useMemo(() => {
    if (languageFilter === 'All') return HINDI_BHOJPURI_SAMPLE_TRACKS;
    if (languageFilter === 'Bhakti' || languageFilter === 'Romantic') {
      const target = languageFilter.toLowerCase();
      return HINDI_BHOJPURI_SAMPLE_TRACKS.filter(
        (t) =>
          t.mood === languageFilter ||
          t.category.toLowerCase() === target ||
          t.tags.some((tag) => tag.toLowerCase() === target)
      );
    }
    return HINDI_BHOJPURI_SAMPLE_TRACKS.filter((t) => t.language === languageFilter);
  }, [languageFilter]);

  // Match reels using this audio track
  const matchingReels = useMemo(() => {
    const targetNorm = normalizeAudioName(safeTitle);
    const exactMatches = allReels.filter((r) => {
      const rNorm = normalizeAudioName(r.audioTitle);
      if (!targetNorm) return r.id === currentReelId;
      return (
        r.audioTitle?.toLowerCase().trim() === safeTitle.toLowerCase().trim() ||
        (rNorm && rNorm === targetNorm) ||
        r.id === currentReelId
      );
    });

    if (!currentReelId) return exactMatches;
    const currentItem = exactMatches.find((r) => r.id === currentReelId);
    if (!currentItem) return exactMatches;
    return [currentItem, ...exactMatches.filter((r) => r.id !== currentReelId)];
  }, [allReels, safeTitle, currentReelId]);

  const totalViewsAcrossReels = useMemo(() => {
    return matchingReels.reduce((sum, r) => {
      const v = reelViewsMap[r.id] ?? r.viewsCount ?? 0;
      return sum + (typeof v === 'number' && v >= 0 ? v : 0);
    }, 0);
  }, [matchingReels, reelViewsMap]);

  // Resolve playable preview source (direct audioUrl -> sample/curated library -> Bhojpuri synth -> reel video audio)
  const resolvedPreview = useMemo(() => {
    const norm = normalizeAudioName(safeTitle);
    const sampleMatch = HINDI_BHOJPURI_SAMPLE_TRACKS.find(
      (t) =>
        t.title.toLowerCase().includes(norm) ||
        norm.includes(t.title.toLowerCase())
    );
    const curatedMatch = CURATED_ROYALTY_FREE_TRACKS.find(
      (t) =>
        t.title.toLowerCase().includes(norm) ||
        norm.includes(t.title.toLowerCase())
    );
    const bhojpuriMatch = BHOJPURI_MUSIC_LIBRARY.find(
      (t) =>
        t.title.toLowerCase().includes(norm) ||
        norm.includes(t.title.toLowerCase())
    );

    const directAudioUrl =
      audioUrl ||
      sampleMatch?.audioUrl ||
      curatedMatch?.previewUrl ||
      bhojpuriMatch?.audioUrl ||
      matchingReels.find((r) => r.audioUrl)?.audioUrl ||
      '';

    const firstReelWithVideo = matchingReels.find((r) => r.downloadURL || r.videoUrl);
    const reelVideoFallback = firstReelWithVideo
      ? getVideoPlaybackCandidates({
          id: firstReelWithVideo.id,
          videoUrl: firstReelWithVideo.videoUrl,
          downloadURL: firstReelWithVideo.downloadURL,
        })[0]
      : '';

    return {
      url: directAudioUrl || reelVideoFallback,
      isDirectAudio: Boolean(directAudioUrl),
      notes: sampleMatch?.notes || bhojpuriMatch?.notes || [392, 440, 523, 587, 523, 440, 392, 330],
      tempo: sampleMatch?.tempo || bhojpuriMatch?.tempo || 120,
      cover:
        audioCoverUrl ||
        sampleMatch?.coverUrl ||
        curatedMatch?.coverUrl ||
        matchingReels[0]?.audioCover ||
        matchingReels[0]?.userAvatar ||
        '',
    };
  }, [safeTitle, audioUrl, audioCoverUrl, matchingReels]);

  const stopSynthPreview = useCallback(() => {
    if (synthIntervalRef.current) {
      window.clearInterval(synthIntervalRef.current);
      synthIntervalRef.current = null;
    }
    if (synthProgressIntervalRef.current) {
      window.clearInterval(synthProgressIntervalRef.current);
      synthProgressIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {}
      audioCtxRef.current = null;
    }
  }, []);

  const stopHeroPreview = useCallback(() => {
    stopSynthPreview();
    const el = mediaRef.current;
    if (el) {
      try {
        el.pause();
        el.currentTime = 0;
      } catch {}
    }
    setIsPlayingPreview(false);
    setPreviewCurrentTime(0);
  }, [stopSynthPreview]);

  const stopAllPreview = useCallback(() => {
    stopHeroPreview();
    realAudioPlayer.stop();
    setPlayingSampleTrackId(null);
  }, [stopHeroPreview]);

  const startSynthPreview = useCallback(() => {
    stopSynthPreview();
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        setIsPlayingPreview(false);
        return;
      }
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const notes = resolvedPreview.notes;
      const stepMs = Math.max(180, Math.round((60 / resolvedPreview.tempo) * 500));
      let step = 0;
      const playStep = () => {
        if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') return;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = notes[step % notes.length];
        gain.gain.setValueAtTime(0.06, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + stepMs / 1000);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + stepMs / 1000);
        step += 1;
      };
      playStep();
      synthIntervalRef.current = window.setInterval(playStep, stepMs);
      setPreviewDuration(30);
      synthProgressIntervalRef.current = window.setInterval(() => {
        setPreviewCurrentTime((prev) => (prev + 0.25 >= 30 ? 0 : prev + 0.25));
      }, 250);
      setIsPlayingPreview(true);
    } catch {
      setIsPlayingPreview(false);
    }
  }, [resolvedPreview.notes, resolvedPreview.tempo, stopSynthPreview]);

  // Pause background feed reels when opening the Audio/Song page & clean up on close
  useEffect(() => {
    if (!isOpen) {
      stopAllPreview();
      return;
    }
    pauseAllMedia();
    setPreviewCurrentTime(0);

    const el = mediaRef.current;
    if (el && resolvedPreview.url) {
      el.currentTime = 0;
      el.muted = false;
      el.volume = 0.85;
      const p = el.play();
      if (p !== undefined) {
        p.then(() => setIsPlayingPreview(true)).catch(() => {
          setIsPlayingPreview(false);
        });
      }
    }

    return () => {
      stopAllPreview();
    };
  }, [isOpen, resolvedPreview.url, stopAllPreview]);

  const handleTogglePreview = useCallback(() => {
    // Pause any sample song currently playing before toggling hero preview
    realAudioPlayer.stop();
    setPlayingSampleTrackId(null);

    const el = mediaRef.current;
    if (isPlayingPreview) {
      stopSynthPreview();
      if (el && !el.paused) {
        el.pause();
      }
      setIsPlayingPreview(false);
      return;
    }

    if (el && resolvedPreview.url) {
      el.muted = false;
      el.volume = 0.85;
      el.play()
        .then(() => {
          setIsPlayingPreview(true);
        })
        .catch(() => {
          startSynthPreview();
        });
    } else {
      startSynthPreview();
    }
  }, [isPlayingPreview, resolvedPreview.url, startSynthPreview, stopSynthPreview]);

  const handleToggleSampleTrack = useCallback(
    (track: SampleAudioTrack) => {
      // Pause top hero audio preview so two tracks never overlap
      stopHeroPreview();
      realAudioPlayer.playTrack({
        id: track.id,
        previewUrl: track.audioUrl,
        notes: track.notes,
        tempo: track.tempo,
      });
    },
    [stopHeroPreview]
  );

  const handleSeekPreview = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTime = Number(e.target.value);
    setPreviewCurrentTime(nextTime);
    if (mediaRef.current && isFinite(mediaRef.current.duration)) {
      mediaRef.current.currentTime = nextTime;
    }
  };

  const handleToggleSaveAudio = () => {
    setIsSavedAudio((prev) => {
      const next = !prev;
      try {
        const raw = localStorage.getItem(SAVED_AUDIO_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        const list: string[] = Array.isArray(parsed) ? parsed : [];
        const updated = next
          ? Array.from(new Set([...list, audioStorageKey]))
          : list.filter((k) => k !== audioStorageKey);
        localStorage.setItem(SAVED_AUDIO_STORAGE_KEY, JSON.stringify(updated));
      } catch {}
      return next;
    });
  };

  const handleShareAudio = () => {
    const shareTitle = `${cleanTitle} — ${cleanArtist}`;
    const url = typeof window !== 'undefined' ? window.location.href : '';
    if (navigator.share) {
      navigator.share({ title: shareTitle, text: `Listen to ${shareTitle} on Jhalak`, url }).catch(() => {});
    } else {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).catch(() => {});
        }
      } catch {}
    }
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  if (!isOpen) return null;

  const progressPct =
    previewDuration > 0 ? Math.min(100, Math.max(0, (previewCurrentTime / previewDuration) * 100)) : 0;

  return (
    <div
      id="audio-song-page"
      className="fixed inset-0 z-50 bg-neutral-950 text-white flex flex-col overflow-hidden select-none animate-in fade-in duration-200"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Hidden Real Media Element for Hero Audio/Video Track Preview */}
      {resolvedPreview.url && (
        <video
          ref={mediaRef}
          src={resolvedPreview.url}
          crossOrigin={
            resolvedPreview.isDirectAudio && /^https?:\/\//i.test(resolvedPreview.url)
              ? 'anonymous'
              : undefined
          }
          playsInline
          loop
          preload="metadata"
          className="hidden"
          onLoadedMetadata={(e) => {
            const dur = e.currentTarget.duration;
            if (isFinite(dur) && dur > 0) {
              setPreviewDuration(Math.min(dur, 60));
            }
          }}
          onTimeUpdate={(e) => {
            setPreviewCurrentTime(e.currentTarget.currentTime || 0);
          }}
          onError={(e) => {
            const el = e.currentTarget;
            if (el.hasAttribute('crossorigin')) {
              el.removeAttribute('crossorigin');
              el.src = resolvedPreview.url;
              el.load();
              if (isPlayingPreview) {
                el.play().catch(() => startSynthPreview());
              }
              return;
            }
            if (isPlayingPreview) {
              startSynthPreview();
            }
          }}
        />
      )}

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between px-3 sm:px-6 h-14 bg-neutral-950/90 backdrop-blur-md border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            id="audio-page-back-btn"
            onClick={() => {
              stopAllPreview();
              onClose();
            }}
            aria-label="Back to Reels"
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 text-white flex items-center justify-center transition cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="font-brand-sans font-bold text-base sm:text-lg tracking-tight truncate">
            Audio
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            id="save-audio-btn"
            onClick={handleToggleSaveAudio}
            aria-label={isSavedAudio ? 'Remove saved audio' : 'Save audio'}
            title={isSavedAudio ? 'Saved' : 'Save audio'}
            className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition cursor-pointer ${
              isSavedAudio
                ? 'bg-amber-500/20 text-amber-400'
                : 'hover:bg-white/10 text-neutral-300'
            }`}
          >
            <Bookmark className={`w-5 h-5 ${isSavedAudio ? 'fill-amber-400' : ''}`} />
          </button>

          <button
            type="button"
            id="share-audio-btn"
            onClick={handleShareAudio}
            aria-label="Share audio"
            title="Share audio"
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 text-neutral-300 flex items-center justify-center transition cursor-pointer"
          >
            {copiedLink ? (
              <Check className="w-5 h-5 text-emerald-400" />
            ) : (
              <Share2 className="w-5 h-5" />
            )}
          </button>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto no-scrollbar">
        <div className="max-w-3xl mx-auto w-full px-4 sm:px-6 pt-5 pb-28 space-y-6">
          {/* Song Cover + Title + Play/Pause Preview Player */}
          <section className="rounded-2xl bg-neutral-900/90 border border-white/10 p-4 sm:p-5 space-y-4">
            <div className="flex items-start gap-4">
              {/* Song Cover Artwork with Play/Pause Toggle */}
              <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-2xl overflow-hidden bg-gradient-to-br from-rose-600/30 via-neutral-800 to-amber-500/20 border border-white/15 flex-shrink-0 shadow-xl">
                {resolvedPreview.cover && !coverImgFailed ? (
                  <img
                    src={resolvedPreview.cover}
                    alt={cleanTitle}
                    referrerPolicy="no-referrer"
                    onError={() => setCoverImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Music className="w-10 h-10 text-rose-400" />
                  </div>
                )}

                <button
                  type="button"
                  id="audio-cover-play-pause-btn"
                  onClick={handleTogglePreview}
                  aria-label={isPlayingPreview ? 'Pause audio preview' : 'Play audio preview'}
                  className="absolute inset-0 bg-black/40 hover:bg-black/55 flex items-center justify-center transition cursor-pointer"
                >
                  <span className="w-11 h-11 rounded-full bg-black/75 border border-white/30 flex items-center justify-center shadow-lg">
                    {isPlayingPreview ? (
                      <Pause className="w-5 h-5 fill-white text-white" />
                    ) : (
                      <Play className="w-5 h-5 fill-white text-white ml-0.5" />
                    )}
                  </span>
                </button>
              </div>

              {/* Track Info */}
              <div className="flex-1 min-w-0 pt-0.5">
                <h1 className="text-lg sm:text-xl font-bold text-white leading-snug line-clamp-2">
                  {cleanTitle}
                </h1>
                <p className="text-sm text-neutral-300 font-medium mt-1 truncate">
                  {cleanArtist}
                </p>

                {/* Unboxed Metadata */}
                <div className="flex flex-wrap items-center gap-2 mt-2.5 text-xs text-neutral-400 tabular-nums">
                  <span>
                    {matchingReels.length}{' '}
                    {matchingReels.length === 1 ? 'reel' : 'reels'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatCompactCount(totalViewsAcrossReels)} views</span>
                  {isSavedAudio && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-400 font-medium">Saved</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Interactive Preview Player Bar */}
            <div className="pt-3 border-t border-white/10 flex items-center gap-3">
              <button
                type="button"
                id="audio-bar-play-pause-btn"
                onClick={handleTogglePreview}
                className="min-w-[44px] min-h-[44px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                {isPlayingPreview ? (
                  <>
                    <Pause className="w-4 h-4 fill-white" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-white" />
                    <span>Preview</span>
                  </>
                )}
              </button>

              <div className="flex-1 min-w-0 flex flex-col gap-1">
                <div className="relative h-2 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-amber-500 via-rose-500 to-fuchsia-500 rounded-full transition-all duration-150"
                    style={{ width: `${progressPct}%` }}
                  />
                  <input
                    type="range"
                    min={0}
                    max={previewDuration || 30}
                    step={0.25}
                    value={Math.min(previewCurrentTime, previewDuration || 30)}
                    onChange={handleSeekPreview}
                    aria-label="Seek audio preview"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-neutral-400 tabular-nums">
                  <span>{formatSeconds(previewCurrentTime)}</span>
                  <span>{formatSeconds(previewDuration)}</span>
                </div>
              </div>
            </div>
          </section>

          {/* Primary Action: Use Audio -> Opens Camera with this audio */}
          <div>
            <button
              type="button"
              id="use-audio-prominent-btn"
              onClick={() => {
                stopAllPreview();
                onUseAudio(
                  cleanTitle,
                  cleanArtist,
                  resolvedPreview.isDirectAudio ? resolvedPreview.url : undefined,
                  resolvedPreview.cover
                );
                onClose();
              }}
              className="w-full min-h-[48px] py-3 px-6 rounded-2xl bg-gradient-to-r from-amber-500 via-rose-500 to-fuchsia-600 hover:opacity-95 active:scale-[0.99] font-bold text-sm sm:text-base text-white shadow-lg shadow-rose-950/40 flex items-center justify-center gap-2.5 transition cursor-pointer"
            >
              <Clapperboard className="w-5 h-5 text-white" />
              <span>Create Reel with Sound</span>
            </button>
          </div>

          {/* 3-Column Grid of Reels Created With This Audio */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                Reels using this audio ({matchingReels.length})
              </h2>
              <span className="text-xs text-neutral-400">Tap to watch</span>
            </div>

            {matchingReels.length === 0 ? (
              <div className="rounded-2xl bg-neutral-900/60 border border-white/10 p-6 text-center">
                <Music className="w-7 h-7 text-neutral-500 mx-auto mb-2" />
                <p className="text-sm font-medium text-neutral-300">
                  Be the first to create a reel with this audio
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5">
                {matchingReels.map((reel, idx) => {
                  const isCurrent = reel.id === currentReelId;
                  const viewsCount = reelViewsMap[reel.id] ?? reel.viewsCount ?? 0;
                  const hasThumbImg = isImageUrl(reel.thumbnailUrl);
                  const videoCandidates = getVideoPlaybackCandidates({
                    id: reel.id,
                    videoUrl: reel.videoUrl,
                    downloadURL: reel.downloadURL,
                  });
                  const videoThumbSrc = videoCandidates[0] || '';

                  return (
                    <button
                      type="button"
                      key={`audio-reel-${reel.id}-${idx}`}
                      id={`audio-reel-card-${reel.id}`}
                      onClick={() => {
                        stopAllPreview();
                        if (onSelectReel) {
                          onSelectReel(reel.id);
                          onClose();
                        }
                      }}
                      className={`group relative rounded-xl overflow-hidden aspect-[9/16] bg-neutral-900 text-left border transition cursor-pointer focus-visible:outline-2 focus-visible:outline-rose-500 ${
                        isCurrent
                          ? 'border-rose-500 ring-2 ring-rose-500/40'
                          : 'border-white/10 hover:border-white/30'
                      }`}
                    >
                      {hasThumbImg && reel.thumbnailUrl ? (
                        <img
                          src={reel.thumbnailUrl}
                          alt={reel.caption || `@${reel.username}'s reel`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          loading="lazy"
                        />
                      ) : videoThumbSrc ? (
                        <video
                          src={`${videoThumbSrc}#t=0.1`}
                          muted
                          playsInline
                          preload="metadata"
                          poster={reel.userAvatar}
                          onError={(e) => {
                            const vid = e.currentTarget;
                            const currIdx = Number(vid.dataset.candidateIdx || '0');
                            const nextIdx = currIdx + 1;
                            if (nextIdx < videoCandidates.length) {
                              vid.dataset.candidateIdx = String(nextIdx);
                              vid.src = `${videoCandidates[nextIdx]}#t=0.1`;
                              vid.load();
                            }
                          }}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 pointer-events-none"
                        />
                      ) : (
                        <img
                          src={reel.userAvatar}
                          alt={`@${reel.username}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          loading="lazy"
                        />
                      )}

                      {/* Contrast Scrim */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent pointer-events-none" />

                      {/* Playing badge on current reel */}
                      {isCurrent && (
                        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-rose-500 text-[10px] font-bold text-white shadow">
                          Playing
                        </span>
                      )}

                      {/* Bottom Views Count */}
                      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-1 text-white pointer-events-none">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums drop-shadow-sm">
                          <Eye className="w-3.5 h-3.5 text-white flex-shrink-0" />
                          <span>{formatCompactCount(viewsCount)}</span>
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Hindi & Bhojpuri Sample Tracks List (Tap song to play/pause, Use audio to open Camera) */}
          <section id="hindi-bhojpuri-tracks-section" className="space-y-3 pt-2 border-t border-white/10">
            <div className="flex flex-col gap-2.5">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-white">
                  Hindi, Bhojpuri, Bhakti &amp; Romantic Shelf
                </h2>
                <p className="text-xs text-neutral-400">
                  Tap song to play/pause • Tap Use Audio / Remix to pre-fill Create flow
                </p>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {(['All', 'Hindi', 'Bhojpuri', 'Bhakti', 'Romantic'] as const).map((filterKey) => {
                  const active = languageFilter === filterKey;
                  return (
                    <button
                      key={filterKey}
                      type="button"
                      id={`audio-page-filter-${filterKey.toLowerCase()}`}
                      onClick={() => setLanguageFilter(filterKey)}
                      className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold transition cursor-pointer shrink-0 ${
                        active
                          ? 'bg-rose-500 text-white shadow-xs'
                          : 'bg-white/10 text-neutral-300 hover:bg-white/20'
                      }`}
                    >
                      {filterKey}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              {filteredSampleTracks.map((track) => {
                const isTrackPlaying = playingSampleTrackId === track.id;

                return (
                  <div
                    key={track.id}
                    id={`audio-page-sample-track-${track.id}`}
                    onClick={() => handleToggleSampleTrack(track)}
                    className={`flex items-center justify-between gap-3 p-2.5 sm:p-3 rounded-2xl border transition cursor-pointer ${
                      isTrackPlaying
                        ? 'bg-rose-500/15 border-rose-500/70'
                        : 'bg-neutral-900/80 border-white/10 hover:bg-neutral-800/80'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-neutral-800 border border-white/15 flex-shrink-0">
                        <img
                          src={track.coverUrl}
                          alt={track.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute inset-0 bg-black/40 flex items-center justify-center">
                          {isTrackPlaying ? (
                            <Pause className="w-4 h-4 fill-white text-white" />
                          ) : (
                            <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                          )}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-bold text-white truncate">
                            {track.title}
                          </h3>
                          {isTrackPlaying && (
                            <Volume2 className="w-3.5 h-3.5 text-rose-400 animate-pulse flex-shrink-0" />
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-neutral-400 truncate mt-0.5">
                          <span className="truncate">{track.artist}</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-400 font-semibold flex-shrink-0">
                            {track.language}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums flex-shrink-0">{track.duration}</span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      id={`audio-page-use-sample-${track.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        stopAllPreview();
                        onUseAudio(track.title, track.artist, track.audioUrl, track.coverUrl);
                        onClose();
                      }}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 via-rose-500 to-fuchsia-600 hover:opacity-95 active:scale-95 text-xs font-bold text-white flex items-center gap-1.5 whitespace-nowrap flex-shrink-0 cursor-pointer transition"
                    >
                      <Clapperboard className="w-3.5 h-3.5" />
                      <span>Use Audio</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
