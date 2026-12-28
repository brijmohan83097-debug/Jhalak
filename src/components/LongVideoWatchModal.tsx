import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  Heart,
  Bookmark,
  Send,
  BadgeCheck,
  Gauge,
  Gift,
  Music,
  Clock,
} from 'lucide-react';
import { Post } from '../types';
import { formatVideoDurationBadge } from '../utils/videoCompressor';
import { formatPremiereCountdown } from '../utils/premiere';
import { pauseAllMedia } from '../utils/mediaCoordinator';
import { ADMOB_CONFIG, adMobService } from '../services/adMobService';
import { recordLocalLongWatchSeconds } from '../services/monetizationService';
import { auth, recordCreatorCoinEvent } from '../services/supabaseService';
import { UpiShagunSheet } from './UpiShagunSheet';

interface LongVideoWatchModalProps {
  post: Post | null;
  onClose: () => void;
  onToggleLike?: (postId: string) => void;
  onToggleSave?: (postId: string) => void;
  onShare?: (post: Post) => void;
  onViewUser?: (username: string) => void;
  onOpenAudio?: (post: Post) => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2];

export const LongVideoWatchModal: React.FC<LongVideoWatchModalProps> = ({
  post,
  onClose,
  onToggleLike,
  onToggleSave,
  onShare,
  onViewUser,
  onOpenAudio,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const hideControlsTimerRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [expandDescription, setExpandDescription] = useState(false);
  const [showShagunSheet, setShowShagunSheet] = useState(false);

  // Non-intrusive Pre-roll / Mid-roll Ad Slot state
  const [activeAdSlot, setActiveAdSlot] = useState<{
    id: string;
    placement: 'preroll' | 'midroll';
    advertiser: string;
    headline: string;
    ctaText: string;
    destinationUrl: string;
    skipAfterSeconds: number;
  } | null>(null);
  const [adSecondsLeft, setAdSecondsLeft] = useState(0);
  const midrollCountRef = useRef(0);
  const lastMidrollAtRef = useRef(0);
  const lastWatchTickRef = useRef<number | null>(null);
  const coinWatchCreditedRef = useRef(false);

  useEffect(() => {
    if (!post) return;
    pauseAllMedia();
    setCurrentTime(0);
    setDuration(post.durationSeconds || 0);
    setPlaybackSpeed(1);
    setShowSpeedMenu(false);
    setShowControls(true);
    setExpandDescription(false);
    setIsMuted(false);
    midrollCountRef.current = 0;
    lastMidrollAtRef.current = 0;
    lastWatchTickRef.current = null;
    coinWatchCreditedRef.current = false;

    if (ADMOB_CONFIG.LONG_VIDEO_PREROLL_ENABLED) {
      const slot = adMobService.getWatchPlayerAdSlot('preroll');
      setActiveAdSlot(slot);
      setAdSecondsLeft(slot.skipAfterSeconds);
    } else {
      setActiveAdSlot(null);
      setAdSecondsLeft(0);
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        onClose();
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlayPause();
      }
    };
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
      if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current);
    };
  }, [post?.id]);

  // Countdown timer for active skippable ad slot
  useEffect(() => {
    if (!activeAdSlot) return;
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
    const timer = window.setInterval(() => {
      setAdSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeAdSlot?.id]);

  if (!post) return null;

  const handleDismissAdSlot = () => {
    setActiveAdSlot(null);
    setAdSecondsLeft(0);
    const vid = videoRef.current;
    if (vid) {
      vid.play().then(() => setIsPlaying(true)).catch(() => {});
    }
  };

  const videoSrc = post.downloadURL || post.mediaUrl || '';
  const displayTitle = post.title || post.caption?.split('\n')[0] || 'Long Video';
  const displayDescription =
    post.description ||
    (post.caption && post.caption.includes('\n')
      ? post.caption.split(/\n{2,}/).slice(1).join('\n\n').trim()
      : '');

  const scheduleHideControls = () => {
    if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current);
    hideControlsTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setShowControls(false);
        setShowSpeedMenu(false);
      }
    }, 2800);
  };

  const revealControls = () => {
    setShowControls(true);
    scheduleHideControls();
  };

  const togglePlayPause = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().then(() => {
        setIsPlaying(true);
        scheduleHideControls();
      }).catch(() => {
        vid.muted = true;
        setIsMuted(true);
        vid.play().then(() => {
          setIsPlaying(true);
          scheduleHideControls();
        }).catch(() => {});
      });
    } else {
      vid.pause();
      setIsPlaying(false);
      setShowControls(true);
    }
  };

  const handleToggleMute = () => {
    const vid = videoRef.current;
    const next = !isMuted;
    setIsMuted(next);
    if (vid) {
      vid.muted = next;
      if (!next) vid.volume = 1;
    }
    revealControls();
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setCurrentTime(val);
    if (videoRef.current) {
      videoRef.current.currentTime = val;
    }
    revealControls();
  };

  const handleSelectSpeed = (spd: number) => {
    setPlaybackSpeed(spd);
    if (videoRef.current) {
      videoRef.current.playbackRate = spd;
    }
    setShowSpeedMenu(false);
    revealControls();
  };

  const handleToggleFullscreen = async () => {
    const container = playerContainerRef.current;
    const vid = videoRef.current as any;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (container?.requestFullscreen) {
        await container.requestFullscreen();
      } else if (vid?.webkitEnterFullscreen) {
        vid.webkitEnterFullscreen();
      }
    } catch {
      try {
        vid?.webkitEnterFullscreen?.();
      } catch {}
    }
    revealControls();
  };

  const safeDuration = duration > 0 ? duration : post.durationSeconds || 0;

  return (
    <div
      id="long-video-watch-modal"
      className="fixed inset-0 z-50 bg-black flex flex-col overflow-hidden animate-in fade-in duration-150"
    >
      {/* Top Bar */}
      <div className="shrink-0 flex items-center justify-between px-4 py-2.5 bg-neutral-950 border-b border-white/10">
        <span className="text-xs font-bold text-white/90 truncate pr-3">
          {displayTitle}
        </span>
        <button
          id="long-video-watch-close-btn"
          type="button"
          onClick={onClose}
          aria-label="Close video player"
          className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Main Scrollable Content (Player + Details) */}
      <div className="flex-1 overflow-y-auto bg-neutral-950 text-white">
        <div className="max-w-4xl mx-auto">
          {/* 16:9 Custom Watch Player */}
          <div
            ref={playerContainerRef}
            onMouseMove={revealControls}
            onClick={revealControls}
            className="relative w-full aspect-video bg-black flex items-center justify-center overflow-hidden select-none"
          >
            <video
              ref={videoRef}
              src={videoSrc}
              poster={post.thumbnailUrl || undefined}
              preload="auto"
              playsInline
              webkit-playsinline="true"
              autoPlay={!activeAdSlot}
              muted={isMuted}
              onClick={(e) => {
                e.stopPropagation();
                if (!showControls) {
                  revealControls();
                } else {
                  togglePlayPause();
                }
              }}
              onLoadedMetadata={(e) => {
                const vid = e.currentTarget;
                if (Number.isFinite(vid.duration) && vid.duration > 0) {
                  setDuration(vid.duration);
                }
                vid.playbackRate = playbackSpeed;
              }}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime || 0;
                setCurrentTime(t);

                // Accumulate local watch-seconds preview (server verifies real heartbeats for payout)
                const nowMs = Date.now();
                if (lastWatchTickRef.current !== null && !activeAdSlot) {
                  const deltaSec = (nowMs - lastWatchTickRef.current) / 1000;
                  if (deltaSec >= 5 && deltaSec <= 20 && post.userId) {
                    recordLocalLongWatchSeconds(post.userId, Math.round(deltaSec));
                    lastWatchTickRef.current = nowMs;
                  }
                } else {
                  lastWatchTickRef.current = nowMs;
                }

                // Idempotent creator coin credit after >= 10s real playback
                if (!coinWatchCreditedRef.current && !activeAdSlot && t >= 10 && post.userId) {
                  coinWatchCreditedRef.current = true;
                  const viewerUid = auth.currentUser?.uid || '';
                  if (!viewerUid || viewerUid !== post.userId) {
                    const cleanPostId = String(post.id || '').replace(/^(?:reel|post)-/i, '').trim();
                    const dayBucket = new Date().toISOString().slice(0, 10);
                    recordCreatorCoinEvent({
                      creatorUserId: post.userId,
                      actorUserId: viewerUid || undefined,
                      postId: cleanPostId || post.id,
                      eventType: 'watch',
                      videoType: 'video',
                      videoTitle: (post.title || post.caption || '').slice(0, 120),
                      thumbnailUrl: post.thumbnailUrl,
                      idempotencyKey: `watch:${viewerUid || 'viewer'}:${cleanPostId || post.id}:${dayBucket}`,
                    }).catch(() => {});
                  }
                }

                // Frequency-capped mid-roll slot ONLY for long videos >= 8 min
                const totalDur = e.currentTarget.duration || post.durationSeconds || 0;
                if (
                  !activeAdSlot &&
                  totalDur >= ADMOB_CONFIG.LONG_VIDEO_MIDROLL_MIN_DURATION_SECONDS &&
                  midrollCountRef.current < ADMOB_CONFIG.LONG_VIDEO_MAX_MIDROLLS_PER_WATCH &&
                  t - lastMidrollAtRef.current >= ADMOB_CONFIG.LONG_VIDEO_MIDROLL_INTERVAL_SECONDS
                ) {
                  midrollCountRef.current += 1;
                  lastMidrollAtRef.current = t;
                  const midSlot = adMobService.getWatchPlayerAdSlot('midroll');
                  e.currentTarget.pause();
                  setActiveAdSlot(midSlot);
                  setAdSecondsLeft(midSlot.skipAfterSeconds);
                }
              }}
              className="w-full h-full object-contain bg-black"
            />

            {/* Non-intrusive Pre-roll / Mid-roll Ad Slot Overlay */}
            {activeAdSlot && (
              <div
                id={`watch-player-ad-slot-${activeAdSlot.placement}`}
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-0 z-30 bg-neutral-950/95 flex flex-col justify-between p-4 sm:p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-400 text-black text-[10px] font-extrabold uppercase tracking-wide">
                    <span>Ad</span>
                    <span>•</span>
                    <span>{activeAdSlot.placement === 'preroll' ? 'Pre-roll' : 'Mid-roll'}</span>
                  </span>
                  <button
                    id="watch-player-skip-ad-btn"
                    type="button"
                    disabled={adSecondsLeft > 0}
                    onClick={handleDismissAdSlot}
                    className={`px-3 py-1 rounded-full text-xs font-bold border transition ${
                      adSecondsLeft > 0
                        ? 'bg-white/10 text-white/75 border-white/20 cursor-default'
                        : 'bg-white text-black border-white hover:bg-neutral-200 cursor-pointer'
                    }`}
                  >
                    {adSecondsLeft > 0 ? `Skip in ${adSecondsLeft}s` : 'Skip Ad'}
                  </button>
                </div>

                <div className="my-auto text-center max-w-md mx-auto space-y-2">
                  <p className="text-[11px] font-semibold text-amber-300 uppercase tracking-wider">
                    {activeAdSlot.advertiser}
                  </p>
                  <h3 className="text-base sm:text-xl font-bold text-white leading-snug">
                    {activeAdSlot.headline}
                  </h3>
                  <p className="text-[11px] text-neutral-400">
                    Sponsored placement supports Jhalak Reels creators
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <a
                    href={activeAdSlot.destinationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 rounded-full bg-sky-500 hover:bg-sky-400 text-white text-xs font-bold transition"
                  >
                    {activeAdSlot.ctaText}
                  </a>
                </div>
              </div>
            )}

            {/* Center Play/Pause Overlay Button */}
            {showControls && !activeAdSlot && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  togglePlayPause();
                }}
                aria-label={isPlaying ? 'Pause video' : 'Play video'}
                className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-md border border-white/25 text-white flex items-center justify-center shadow-2xl transition active:scale-95 cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="w-8 h-8 fill-white" />
                ) : (
                  <Play className="w-8 h-8 fill-white ml-1" />
                )}
              </button>
            )}

            {/* Bottom Control Bar: Seek, Play/Pause, Time, Mute, Speed (1x-2x), Fullscreen */}
            <div
              onClick={(e) => e.stopPropagation()}
              className={`absolute inset-x-0 bottom-0 px-3 sm:px-4 pt-8 pb-2.5 bg-gradient-to-t from-black/95 via-black/65 to-transparent transition-opacity duration-200 ${
                showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              {/* Seek Bar */}
              <div className="flex items-center gap-2 mb-1.5">
                <input
                  id="long-video-seek-bar"
                  type="range"
                  min={0}
                  max={Math.max(1, safeDuration)}
                  step={0.1}
                  value={Math.min(currentTime, Math.max(1, safeDuration))}
                  onChange={handleSeek}
                  aria-label="Seek video"
                  className="w-full h-1.5 accent-rose-500 cursor-pointer"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 sm:gap-3">
                  <button
                    id="long-video-play-btn"
                    type="button"
                    onClick={togglePlayPause}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="p-1.5 rounded-lg hover:bg-white/15 text-white transition cursor-pointer"
                  >
                    {isPlaying ? (
                      <Pause className="w-5 h-5 fill-white" />
                    ) : (
                      <Play className="w-5 h-5 fill-white" />
                    )}
                  </button>

                  <button
                    id="long-video-mute-btn"
                    type="button"
                    onClick={handleToggleMute}
                    aria-label={isMuted ? 'Unmute' : 'Mute'}
                    className="p-1.5 rounded-lg hover:bg-white/15 text-white transition cursor-pointer"
                  >
                    {isMuted ? <VolumeX className="w-5 h-5 text-rose-400" /> : <Volume2 className="w-5 h-5" />}
                  </button>

                  <span className="text-[11px] sm:text-xs font-mono text-white/90">
                    {formatVideoDurationBadge(currentTime)} / {formatVideoDurationBadge(safeDuration)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 relative">
                  {/* Speed Selector (1x–2x) */}
                  <div className="relative">
                    <button
                      id="long-video-speed-btn"
                      type="button"
                      onClick={() => setShowSpeedMenu((s) => !s)}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
                    >
                      <Gauge className="w-3.5 h-3.5" />
                      <span>{playbackSpeed}x</span>
                    </button>
                    {showSpeedMenu && (
                      <div className="absolute bottom-9 right-0 bg-neutral-900/95 border border-white/15 rounded-xl py-1 shadow-2xl min-w-[78px] z-20">
                        {SPEED_OPTIONS.map((spd) => (
                          <button
                            key={spd}
                            type="button"
                            onClick={() => handleSelectSpeed(spd)}
                            className={`w-full px-3 py-1.5 text-left text-xs font-semibold hover:bg-white/10 transition cursor-pointer ${
                              playbackSpeed === spd ? 'text-rose-400 font-bold' : 'text-white'
                            }`}
                          >
                            {spd}x
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Fullscreen Toggle */}
                  <button
                    id="long-video-fullscreen-btn"
                    type="button"
                    onClick={handleToggleFullscreen}
                    aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                    className="p-1.5 rounded-lg hover:bg-white/15 text-white transition cursor-pointer"
                  >
                    {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Video Details Section */}
          <div className="p-4 sm:p-5 space-y-4">
            <div>
              <h1 className="text-base sm:text-xl font-bold text-white leading-snug">
                {displayTitle}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400 mt-1.5">
                {post.language && (
                  <span className="px-2 py-0.5 rounded-full bg-white/10 text-white/80 font-semibold">
                    {post.language}
                  </span>
                )}
                {post.category && <span>{post.category}</span>}
                <span>•</span>
                <span>{post.timestamp || 'Just now'}</span>
                {safeDuration > 0 && (
                  <>
                    <span>•</span>
                    <span>{formatVideoDurationBadge(safeDuration)}</span>
                  </>
                )}
                {(() => {
                  const prem = formatPremiereCountdown(post.premiereAt);
                  if (!prem) return null;
                  return (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        prem.isUpcoming
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      }`}
                    >
                      <Clock className="w-3 h-3" />
                      <span>{prem.label}</span>
                    </span>
                  );
                })()}
              </div>
              {onOpenAudio && (
                <button
                  type="button"
                  id="long-video-audio-pill"
                  onClick={() => {
                    onClose();
                    onOpenAudio(post);
                  }}
                  className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-white transition cursor-pointer max-w-full"
                >
                  <Music className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span className="truncate font-semibold">
                    {post.audioTitle || 'Original Audio'}
                    {post.audioArtist ? ` · ${post.audioArtist}` : ''}
                  </span>
                  <span className="text-[10px] font-bold text-amber-300 shrink-0">
                    Use Audio / Remix
                  </span>
                </button>
              )}
            </div>

            {/* Creator + Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-white/10">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewUser?.(post.username);
                }}
                className="flex items-center gap-3 text-left cursor-pointer group"
              >
                <img
                  src={post.userAvatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=200&auto=format&fit=crop&q=80'}
                  alt={post.username}
                  className="w-10 h-10 rounded-full object-cover border border-white/20"
                />
                <div>
                  <p className="text-sm font-bold text-white flex items-center gap-1 group-hover:text-rose-400 transition">
                    <span>@{post.username}</span>
                    {post.isVerified && <BadgeCheck className="w-4 h-4 text-sky-400 fill-sky-400/20" />}
                  </p>
                  <p className="text-[11px] text-neutral-400">Creator on Jhalak Reels</p>
                </div>
              </button>

              <div className="flex items-center gap-2">
                {onToggleLike && (
                  <button
                    type="button"
                    onClick={() => onToggleLike(post.id)}
                    className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                      post.isLiked
                        ? 'bg-rose-500/20 border-rose-500/50 text-rose-400'
                        : 'bg-white/10 border-white/10 text-white hover:bg-white/15'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${post.isLiked ? 'fill-rose-500 text-rose-500' : ''}`} />
                    <span>{post.likesCount || 0}</span>
                  </button>
                )}
                {onToggleSave && (
                  <button
                    type="button"
                    onClick={() => onToggleSave(post.id)}
                    className={`p-2 rounded-full border transition cursor-pointer ${
                      post.isSaved
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                        : 'bg-white/10 border-white/10 text-white hover:bg-white/15'
                    }`}
                    aria-label={post.isSaved ? 'Remove bookmark' : 'Save video'}
                  >
                    <Bookmark className={`w-4 h-4 ${post.isSaved ? 'fill-amber-300' : ''}`} />
                  </button>
                )}
                {onShare && (
                  <button
                    type="button"
                    onClick={() => onShare(post)}
                    className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>Share</span>
                  </button>
                )}
                <button
                  type="button"
                  id="long-video-shagun-btn"
                  onClick={() => setShowShagunSheet(true)}
                  className="px-3.5 py-2 rounded-full bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Gift className="w-4 h-4" />
                  <span>Shagun</span>
                </button>
              </div>
            </div>

            {/* Expandable Description */}
            {displayDescription && (
              <div className="p-3.5 rounded-2xl bg-neutral-900 border border-white/10 text-xs sm:text-sm text-neutral-300 leading-relaxed whitespace-pre-wrap">
                <p className={expandDescription ? '' : 'line-clamp-3'}>
                  {displayDescription}
                </p>
                {displayDescription.length > 140 && (
                  <button
                    type="button"
                    onClick={() => setExpandDescription((v) => !v)}
                    className="mt-1.5 text-xs font-bold text-white hover:text-rose-400 cursor-pointer"
                  >
                    {expandDescription ? 'Show less' : 'Show more'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Shagun / QR Tips Sheet */}
      <UpiShagunSheet
        isOpen={showShagunSheet}
        onClose={() => setShowShagunSheet(false)}
        creator={{
          username: post.username,
          name: post.username,
          avatar: post.userAvatar,
        }}
      />
    </div>
  );
};
