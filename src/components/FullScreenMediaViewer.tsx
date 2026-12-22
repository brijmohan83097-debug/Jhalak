import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  X,
  Heart,
  MessageCircle,
  Bookmark,
  Share2,
  Volume2,
  VolumeX,
  Play,
  Pause,
  BadgeCheck,
  Music,
  ShoppingBag,
  ChevronUp,
  ChevronDown,
  Sparkles,
  MapPin,
  Check,
  UserPlus,
  MoreVertical,
  Flag,
  Ban,
  Trash2,
  Lock,
  Globe,
} from 'lucide-react';
import { Post, User } from '../types';
import { CommentsBottomSheet } from './CommentsBottomSheet';
import { ProductWhatsAppModal } from './ProductWhatsAppModal';
import {
  createVideoFallbackDataUrl,
  createPhotoFallbackDataUrl,
} from '../utils/imageCompressor';
import { auth } from '../services/supabaseService';
import { isPostOwnedByUser } from '../utils/ownership';
import {
  getActiveMediaBlobUrl,
  resolvePlayableMediaUrl,
  getVideoPlaybackCandidates,
  getBlobFromIndexedDB,
} from '../utils/persistentMediaStore';
import {
  pauseAllMedia,
  getGlobalReelsMuted,
  setGlobalReelsMuted,
  subscribeGlobalReelsMuted,
} from '../utils/mediaCoordinator';

interface FullScreenMediaViewerProps {
  posts: Post[];
  initialPostId: string;
  currentUser: User;
  onClose: () => void;
  onToggleLike: (postId: string) => void;
  onToggleSave: (postId: string) => void;
  onAddComment: (postId: string, text: string, mediaUrl?: string, mediaType?: 'image' | 'gif') => void;
  onShare: (post: Post) => void;
  onViewUser: (username: string, userObj?: User) => void;
  onReportPost?: (post: Post) => void;
  onBlockUser?: (username: string) => void;
  onDeletePost?: (postId: string) => void;
  canDelete?: boolean;
  onUpdatePostPrivacy?: (postId: string, privacy: 'public' | 'private') => void;
  onShowToast?: (message: string) => void;
}

const getCanonicalViewerId = (id?: string) =>
  String(id || '').replace(/^(?:reel|post)-/i, '').trim();

export const FullScreenMediaViewer: React.FC<FullScreenMediaViewerProps> = ({
  posts,
  initialPostId,
  currentUser,
  onClose,
  onToggleLike,
  onToggleSave,
  onAddComment,
  onShare,
  onViewUser,
  onReportPost,
  onBlockUser,
  onDeletePost,
  canDelete = false,
  onUpdatePostPrivacy,
  onShowToast,
}) => {
  // Filter valid posts safely (memoized so references stay stable across renders)
  const safePosts = React.useMemo(
    () => (Array.isArray(posts) ? posts.filter((p): p is Post => Boolean(p && p.id)) : []),
    [posts]
  );

  const findPostIndex = useCallback(
    (targetId: string) => {
      const exact = safePosts.findIndex((p) => p.id === targetId);
      if (exact >= 0) return exact;
      const cleanTarget = getCanonicalViewerId(targetId);
      if (!cleanTarget) return 0;
      const canonicalIdx = safePosts.findIndex((p) => getCanonicalViewerId(p.id) === cleanTarget);
      return canonicalIdx >= 0 ? canonicalIdx : 0;
    },
    [safePosts]
  );

  // Find starting index from initialPostId
  const initialIndex = findPostIndex(initialPostId);

  const [activeIndex, setActiveIndex] = useState<number>(initialIndex);
  const [isMuted, setIsMuted] = useState<boolean>(() => getGlobalReelsMuted());
  const lastInitialPostIdRef = useRef<string>(initialPostId);

  useEffect(() => {
    if (lastInitialPostIdRef.current !== initialPostId) {
      lastInitialPostIdRef.current = initialPostId;
      setActiveIndex(findPostIndex(initialPostId));
    } else if (safePosts.length > 0 && activeIndex >= safePosts.length) {
      setActiveIndex(Math.max(0, safePosts.length - 1));
    }
  }, [initialPostId, findPostIndex, safePosts.length, activeIndex]);

  // Synchronize audio mute state across all reel views
  useEffect(() => {
    return subscribeGlobalReelsMuted((muted) => {
      setIsMuted(muted);
    });
  }, []);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [showHeartBurst, setShowHeartBurst] = useState<boolean>(false);
  const [showOptionsMenu, setShowOptionsMenu] = useState<boolean>(false);
  const [showPlayPauseIcon, setShowPlayPauseIcon] = useState<'play' | 'pause' | null>(null);
  const [expandedCaption, setExpandedCaption] = useState<boolean>(false);
  const [showCommentsSheet, setShowCommentsSheet] = useState<boolean>(false);
  const [showProductModal, setShowProductModal] = useState<boolean>(false);
  const [followedUsers, setFollowedUsers] = useState<Record<string, boolean>>({});
  const [videoProgress, setVideoProgress] = useState<number>(0);
  const [mediaErrors, setMediaErrors] = useState<Record<string, boolean>>({});
  const [resolvedMediaUrls, setResolvedMediaUrls] = useState<Record<string, string>>({});
  const errorCandidateIdxRef = useRef<Record<string, number>>({});
  const checkedIdbRef = useRef<Record<string, boolean>>({});

  const isUserPausedRef = useRef<boolean>(false);

  const safePostsKey = safePosts.map((p) => `${p.id}:${p.mediaUrl || ''}:${p.downloadURL || ''}`).join('|');

  // Asynchronously resolve persistent media stream URLs from IndexedDB or /api/media/<id>.webm fallback
  useEffect(() => {
    let isMounted = true;
    safePosts.forEach(async (p) => {
      const cleanId = getCanonicalViewerId(p.id) || p.id;
      const rawCandidate = p.downloadURL || p.mediaUrl || (p as any).videoUrl || '';
      const candidateUrl =
        !rawCandidate || rawCandidate.startsWith('blob:')
          ? `/api/media/${cleanId}.webm`
          : rawCandidate;
      try {
        const liveUrl = await resolvePlayableMediaUrl(p.id, candidateUrl);
        if (isMounted && liveUrl && liveUrl !== rawCandidate) {
          setResolvedMediaUrls((prev) =>
            prev[p.id] === liveUrl ? prev : { ...prev, [p.id]: liveUrl }
          );
        }
      } catch {
        // safe fallback
      }
    });
    return () => {
      isMounted = false;
    };
  }, [safePostsKey]);

  // Refs for video elements and swipe handling
  const videoRefs = useRef<{ [index: number]: HTMLVideoElement | null }>({});
  const touchStartYRef = useRef<number>(0);
  const touchStartTimeRef = useRef<number>(0);
  const isTransitioningRef = useRef<boolean>(false);
  const lastWheelTimeRef = useRef<number>(0);
  const lastTapTimeRef = useRef<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);

  // Stop all media when unmounting or when external pause event is received
  useEffect(() => {
    const handlePauseAll = (e?: Event) => {
      const customEvent = e as CustomEvent<{ excludeElement?: HTMLMediaElement | null }> | undefined;
      const excludeElement = customEvent?.detail?.excludeElement;

      let pausedActive = false;
      Object.entries(videoRefs.current).forEach(([idxStr, vid]) => {
        if (vid && vid !== excludeElement) {
          try {
            vid.pause();
            if (Number(idxStr) === activeIndex) {
              pausedActive = true;
            }
          } catch {}
        }
      });
      if (!excludeElement || pausedActive) {
        setIsPlaying(false);
      }
    };

    window.addEventListener('app:pause-all-media', handlePauseAll);
    const handleVisibility = () => {
      if (document.hidden) handlePauseAll();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('app:pause-all-media', handlePauseAll);
      document.removeEventListener('visibilitychange', handleVisibility);
      handlePauseAll();
    };
  }, [activeIndex]);

  // Toggle sound and immediately ensure video playback without getting stuck
  const toggleSoundAndPlay = useCallback(() => {
    const nextMuted = !isMuted;
    setGlobalReelsMuted(nextMuted);
    setIsMuted(nextMuted);

    const currentVid = videoRefs.current[activeIndex];
    if (currentVid) {
      currentVid.defaultMuted = false;
      currentVid.muted = nextMuted;
      currentVid.volume = 1.0;

      const playPromise = currentVid.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => setIsPlaying(true))
          .catch((err) => {
            console.warn('Playback error on sound toggle, falling back to muted play:', err);
            if (!nextMuted) {
              currentVid.muted = true;
              currentVid.play().then(() => setIsPlaying(true)).catch(() => {});
            }
          });
      }
    }
  }, [activeIndex, isMuted]);

  const currentPost: Post | undefined = safePosts[activeIndex] || safePosts[0];

  const isOwner = Boolean(
    currentPost &&
      isPostOwnedByUser(
        currentPost,
        currentUser,
        auth.currentUser?.uid,
        auth.currentUser?.email
      )
  );

  // Navigation handlers
  const goToNext = useCallback(() => {
    if (activeIndex < safePosts.length - 1 && !isTransitioningRef.current) {
      isTransitioningRef.current = true;
      isUserPausedRef.current = false;
      setActiveIndex((prev) => prev + 1);
      setExpandedCaption(false);
      setVideoProgress(0);
      setTimeout(() => {
        isTransitioningRef.current = false;
      }, 350);
    }
  }, [activeIndex, safePosts.length]);

  const goToPrev = useCallback(() => {
    if (activeIndex > 0 && !isTransitioningRef.current) {
      isTransitioningRef.current = true;
      isUserPausedRef.current = false;
      setActiveIndex((prev) => prev - 1);
      setExpandedCaption(false);
      setVideoProgress(0);
      setTimeout(() => {
        isTransitioningRef.current = false;
      }, 350);
    }
  }, [activeIndex]);

  // Video autoplay & state management whenever activeIndex changes
  useEffect(() => {
    isUserPausedRef.current = false;
    Object.entries(videoRefs.current).forEach(([idxStr, vid]) => {
      const idx = Number(idxStr);
      if (!vid) return;
      if (idx === activeIndex) {
        pauseAllMedia(vid);
        vid.defaultMuted = false;
        vid.muted = isMuted;
        vid.volume = 1.0;
        const playPromise = vid.play();
        if (playPromise !== undefined) {
          playPromise
            .then(() => setIsPlaying(true))
            .catch(() => {
              vid.muted = true;
              vid.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
            });
        }
      } else {
        vid.pause();
        vid.currentTime = 0;
      }
    });
  }, [activeIndex]);

  // Keep mute state synced
  useEffect(() => {
    const currentVideo = videoRefs.current[activeIndex];
    if (currentVideo) {
      currentVideo.muted = isMuted;
    }
  }, [isMuted, activeIndex]);

  // Keyboard navigation & controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (showCommentsSheet || showProductModal) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        goToNext();
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        goToPrev();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        toggleSoundAndPlay();
      } else if (e.key === ' ' && currentPost?.mediaType === 'video') {
        e.preventDefault();
        const vid = videoRefs.current[activeIndex];
        if (vid) {
          if (vid.paused) {
            vid.play().then(() => {
              setIsPlaying(true);
              setShowPlayPauseIcon('play');
            }).catch(() => {
              vid.muted = true;
              vid.play().then(() => {
                setIsPlaying(true);
                setShowPlayPauseIcon('play');
              }).catch(() => setIsPlaying(false));
            });
          } else {
            vid.pause();
            setIsPlaying(false);
            setShowPlayPauseIcon('pause');
          }
          setTimeout(() => setShowPlayPauseIcon(null), 600);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeIndex, currentPost, goToNext, goToPrev, onClose, showCommentsSheet, showProductModal, toggleSoundAndPlay]);

  // Touch Swipe Handlers (TikTok / Reels vertical swipe gestures)
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartYRef.current = e.touches[0].clientY;
    touchStartTimeRef.current = Date.now();
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const endY = e.changedTouches[0].clientY;
    const diffY = touchStartYRef.current - endY;
    const duration = Date.now() - touchStartTimeRef.current;

    // Minimum distance for swipe threshold: 45px or quick flick
    if (Math.abs(diffY) > 45 || (Math.abs(diffY) > 25 && duration < 250)) {
      if (diffY > 0) {
        // Swiped UP -> Next post
        goToNext();
      } else {
        // Swiped DOWN -> Previous post
        goToPrev();
      }
    }
  };

  // Mouse Wheel scroll support with debounce
  const handleWheel = (e: React.WheelEvent) => {
    const now = Date.now();
    if (now - lastWheelTimeRef.current < 400) return;

    if (Math.abs(e.deltaY) > 30) {
      lastWheelTimeRef.current = now;
      if (e.deltaY > 0) {
        goToNext();
      } else {
        goToPrev();
      }
    }
  };

  // Tap handler on media:
  // - Double-tap: likes post with heart burst animation
  // - Single-tap on video: toggles Play / Pause directly with momentary indicator
  const handleMediaTap = () => {
    const now = Date.now();
    const DOUBLE_TAP_THRESHOLD = 280;

    if (now - lastTapTimeRef.current < DOUBLE_TAP_THRESHOLD) {
      // Double tap detected -> Like post
      if (currentPost && !currentPost.isLiked) {
        onToggleLike(currentPost.id);
      }
      setShowHeartBurst(true);
      setTimeout(() => setShowHeartBurst(false), 800);
      lastTapTimeRef.current = 0;
      return;
    }

    lastTapTimeRef.current = now;

    // Single screen tap on video toggles Play / Pause directly with momentary indicator
    if (currentPost?.mediaType === 'video') {
      const vid = videoRefs.current[activeIndex];
      if (vid) {
        if (vid.paused) {
          isUserPausedRef.current = false;
          pauseAllMedia(vid);
          vid.play().then(() => {
            setIsPlaying(true);
            setShowPlayPauseIcon('play');
          }).catch(() => {
            vid.muted = true;
            vid.play().then(() => {
              setIsPlaying(true);
              setShowPlayPauseIcon('play');
            }).catch(() => {});
          });
        } else {
          isUserPausedRef.current = true;
          vid.pause();
          setIsPlaying(false);
          setShowPlayPauseIcon('pause');
        }
        setTimeout(() => setShowPlayPauseIcon(null), 650);
      }
    }
  };

  const handleTimeUpdate = (index: number) => {
    if (index !== activeIndex) return;
    const vid = videoRefs.current[index];
    if (vid && vid.duration) {
      setVideoProgress((vid.currentTime / vid.duration) * 100);
    }
  };

  const toggleFollow = (username: string) => {
    setFollowedUsers((prev) => ({
      ...prev,
      [username]: !prev[username],
    }));
  };

  if (!currentPost) return null;

  return (
    <div
      id="fullscreen-media-viewer"
      className="fixed inset-0 z-[100] bg-black text-white flex flex-col items-center justify-center overflow-hidden select-none"
      onWheel={handleWheel}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      role="dialog"
      aria-modal="true"
      aria-label="Full-screen media viewer"
    >
      {/* 1. TOP HEADER OVERLAY */}
      <header className="absolute top-0 left-0 right-0 z-30 flex items-center justify-between p-4 sm:p-6 bg-gradient-to-b from-black/85 via-black/40 to-transparent pointer-events-auto">
        {/* Left: Close Button & Brand / Post Index */}
        <div className="flex items-center gap-3">
          <button
            id="fullscreen-viewer-close-btn"
            onClick={() => {
              pauseAllMedia();
              onClose();
            }}
            aria-label="Close full-screen viewer"
            className="w-10 h-10 rounded-full bg-black/60 hover:bg-black/90 active:scale-95 border border-white/20 text-white flex items-center justify-center backdrop-blur-md transition shadow-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex flex-col">
            <span className="text-xs font-semibold tracking-wide text-white/90">
              {activeIndex + 1} / {safePosts.length}
            </span>
            <span className="text-[10px] text-white/60 hidden sm:inline">
              Swipe or use ↑ ↓ keys
            </span>
          </div>
        </div>

        {/* Center: Post Category or City if present */}
        {currentPost.category && (
          <div className="hidden md:flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/50 border border-white/15 backdrop-blur-md text-xs font-medium text-amber-300">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>{currentPost.category}</span>
          </div>
        )}

        {/* Right: Sound controls & Fullscreen indicator */}
        <div className="flex items-center gap-2">
          {currentPost.mediaType === 'video' && (
            <button
              id="fullscreen-viewer-mute-toggle"
              onClick={(e) => {
                e.stopPropagation();
                toggleSoundAndPlay();
              }}
              aria-label={isMuted ? 'Unmute video' : 'Mute video'}
              className="px-3 py-1.5 rounded-full bg-black/60 hover:bg-black/90 active:scale-95 border border-white/20 text-white flex items-center gap-1.5 backdrop-blur-md transition text-xs font-semibold"
            >
              {isMuted ? (
                <>
                  <VolumeX className="w-4 h-4 text-rose-400" />
                  <span className="hidden sm:inline">Muted</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4 text-emerald-400 animate-pulse" />
                  <span className="hidden sm:inline">Sound On</span>
                </>
              )}
            </button>
          )}

          <button
            id="fullscreen-viewer-share-top-btn"
            onClick={() => onShare(currentPost)}
            aria-label="Share post"
            className="w-10 h-10 rounded-full bg-black/60 hover:bg-black/90 active:scale-95 border border-white/20 text-white flex items-center justify-center backdrop-blur-md transition shadow-lg cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
          </button>

          <button
            id="fullscreen-viewer-more-btn"
            onClick={() => setShowOptionsMenu(true)}
            aria-label="More options"
            className="w-10 h-10 rounded-full bg-black/60 hover:bg-black/90 active:scale-95 border border-white/20 text-white flex items-center justify-center backdrop-blur-md transition shadow-lg cursor-pointer"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* 2. MAIN MEDIA STAGE (Vertical Snap Carousel) */}
      <div
        ref={containerRef}
        className="relative w-full h-full flex items-center justify-center overflow-hidden"
      >
        {safePosts.map((post, index) => {
          const isCurrent = index === activeIndex;

          // Render only current and immediate neighbors for optimal memory & performance
          const isNearby = Math.abs(index - activeIndex) <= 1;
          if (!isNearby) return null;

          const isAbove = index < activeIndex;
          const isBelow = index > activeIndex;

          let transformClass = 'translate-y-0 opacity-100 scale-100 z-10';
          if (isAbove) transformClass = '-translate-y-full opacity-0 pointer-events-none z-0';
          if (isBelow) transformClass = 'translate-y-full opacity-0 pointer-events-none z-0';

          return (
            <div
              key={post.id}
              className={`absolute inset-0 w-full h-full flex items-center justify-center transition-all duration-350 ease-out ${transformClass}`}
            >
              {/* Subtle ambient colored blur background for photos and videos */}
              <div
                className="absolute inset-0 bg-cover bg-center filter blur-3xl opacity-20 scale-125 pointer-events-none transition-opacity duration-700"
                style={{
                  backgroundImage:
                    post.thumbnailUrl && !post.thumbnailUrl.startsWith('blob:')
                      ? `url(${post.thumbnailUrl})`
                      : post.mediaUrl && !post.mediaUrl.startsWith('blob:') && post.mediaType !== 'video'
                      ? `url(${post.mediaUrl})`
                      : undefined,
                }}
              />

              {/* Media Content Container */}
              <div
                className="relative w-full h-full flex items-center justify-center cursor-pointer"
                onClick={handleMediaTap}
              >
                {post.mediaType === 'video' ? (
                  mediaErrors[post.id] ? (
                    <div className="relative w-full h-full flex items-center justify-center">
                      <img
                        src={
                          post.thumbnailUrl && !post.thumbnailUrl.startsWith('blob:')
                            ? post.thumbnailUrl
                            : createVideoFallbackDataUrl(post.caption)
                        }
                        alt={post.caption || 'Video preview'}
                        className={`w-full h-full object-cover ${post.filter || ''}`}
                        onError={(e) => {
                          const target = e.currentTarget;
                          target.src = createVideoFallbackDataUrl(post.caption);
                        }}
                      />
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/45 p-4 text-center gap-3">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const cleanId = getCanonicalViewerId(post.id) || post.id;
                            const fallbackWebm = `/api/media/${cleanId}.webm`;
                            errorCandidateIdxRef.current[post.id] = 0;
                            setResolvedMediaUrls((prev) => ({ ...prev, [post.id]: fallbackWebm }));
                            setMediaErrors((prev) => ({ ...prev, [post.id]: false }));
                          }}
                          className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 transition flex items-center justify-center shadow-2xl border border-white/25 cursor-pointer"
                          aria-label="Retry video playback"
                        >
                          <Play className="w-8 h-8 fill-white ml-1 text-white" />
                        </button>
                        <span className="text-xs font-semibold px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/20 text-white shadow-lg">
                          Video load nahi ho paaya — tap karke retry karein
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="relative w-full h-full flex items-center justify-center">
                        {(() => {
                          const activeBlob = getActiveMediaBlobUrl(post.id);
                          const cleanId = getCanonicalViewerId(post.id) || post.id;
                          const candidates = getVideoPlaybackCandidates({
                            id: post.id,
                            mediaUrl: post.mediaUrl,
                            videoUrl: (post as any).videoUrl,
                            downloadURL: post.downloadURL,
                          });
                          const videoSrc =
                            resolvedMediaUrls[post.id] ||
                            activeBlob ||
                            candidates[0] ||
                            `/api/media/${cleanId}.webm`;

                          return (
                            <video
                              ref={(el) => {
                                videoRefs.current[index] = el;
                              }}
                              src={videoSrc}
                              controls
                              controlsList="nodownload"
                              playsInline
                              webkit-playsinline="true"
                              preload="auto"
                              autoPlay={isCurrent}
                              loop
                              poster={post.thumbnailUrl && !post.thumbnailUrl.startsWith('blob:') ? post.thumbnailUrl : ''}
                              muted={isMuted}
                              onCanPlay={(e) => {
                                if (isCurrent && !isUserPausedRef.current && e.currentTarget.paused) {
                                  const vid = e.currentTarget;
                                  pauseAllMedia(vid);
                                  const p = vid.play();
                                  if (p !== undefined) {
                                    p.then(() => setIsPlaying(true)).catch(() => {
                                      vid.muted = true;
                                      vid.play().then(() => setIsPlaying(true)).catch(() => {});
                                    });
                                  }
                                }
                              }}
                              onError={async (e) => {
                                const vid = e.currentTarget;
                                const currentAttr = vid.getAttribute('src') || '';
                                console.warn('[FullScreenMediaViewer] Video source failed, resolving fallback:', {
                                  postId: post.id,
                                  failedSrc: currentAttr,
                                  errorCode: vid.error?.code,
                                });

                                if (!checkedIdbRef.current[post.id]) {
                                  checkedIdbRef.current[post.id] = true;
                                  try {
                                    const cachedBlob = await getBlobFromIndexedDB(post.id);
                                    if (cachedBlob) {
                                      const freshUrl = URL.createObjectURL(cachedBlob);
                                      setResolvedMediaUrls((prev) => ({ ...prev, [post.id]: freshUrl }));
                                      vid.src = freshUrl;
                                      vid.load();
                                      vid.play().catch(() => {});
                                      return;
                                    }
                                  } catch {}
                                }

                                const list = getVideoPlaybackCandidates({
                                  id: post.id,
                                  mediaUrl: post.mediaUrl,
                                  videoUrl: (post as any).videoUrl,
                                  downloadURL: post.downloadURL,
                                });
                                let nextIdx = (errorCandidateIdxRef.current[post.id] ?? 0) + 1;
                                let nextUrl = '';
                                while (nextIdx < list.length) {
                                  const candidate = list[nextIdx];
                                  if (candidate && candidate !== currentAttr && candidate !== resolvedMediaUrls[post.id]) {
                                    nextUrl = candidate;
                                    break;
                                  }
                                  nextIdx += 1;
                                }
                                if (nextUrl) {
                                  errorCandidateIdxRef.current[post.id] = nextIdx;
                                  setResolvedMediaUrls((prev) => ({ ...prev, [post.id]: nextUrl }));
                                  vid.src = nextUrl;
                                  vid.load();
                                  vid.play().catch(() => {});
                                  return;
                                }

                                console.error('[FullScreenMediaViewer] All video fallback candidates failed:', {
                                  postId: post.id,
                                  candidates: list,
                                });
                                onShowToast?.('Video file load nahi ho saki — fallback failed ⚠️');
                                setMediaErrors((prev) => ({ ...prev, [post.id]: true }));
                              }}
                              onTimeUpdate={() => handleTimeUpdate(index)}
                              className={`w-full h-full object-cover ${post.filter || ''}`}
                            />
                          );
                        })()}
                      {/* Play overlay indicator when paused */}
                      {!isPlaying && isCurrent && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
                          <div className="w-16 h-16 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center border border-white/20 text-white shadow-2xl animate-pulse">
                            <Play className="w-8 h-8 fill-white ml-1" />
                          </div>
                        </div>
                      )}
                    </div>
                  )
                ) : (
                  <img
                    src={post.mediaUrl}
                    alt={post.caption}
                    onError={(e) => {
                      const target = e.currentTarget;
                      target.src = createPhotoFallbackDataUrl(post.caption);
                    }}
                    className={`w-full h-full object-cover ${post.filter || ''} select-none`}
                    loading={isCurrent ? 'eager' : 'lazy'}
                  />
                )}
              </div>
            </div>
          );
        })}

        {/* Momentary Double-Tap Heart Burst Animation */}
        {showHeartBurst && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-40 animate-ping duration-700">
            <Heart className="w-28 h-28 text-rose-500 fill-rose-500 drop-shadow-[0_0_25px_rgba(244,63,94,0.9)]" />
          </div>
        )}

        {/* Play/Pause momentary icon */}
        {showPlayPauseIcon && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-40">
            <div className="w-16 h-16 rounded-full bg-black/70 backdrop-blur-md flex items-center justify-center text-white border border-white/20">
              {showPlayPauseIcon === 'play' ? (
                <Play className="w-7 h-7 fill-white ml-0.5" />
              ) : (
                <Pause className="w-7 h-7 fill-white" />
              )}
            </div>
          </div>
        )}
      </div>

      {/* 3. DESKTOP / TABLET VERTICAL NAVIGATION ARROWS */}
      <div className="hidden md:flex flex-col gap-3 absolute right-6 top-1/2 -translate-y-1/2 z-30 pointer-events-auto">
        <button
          id="fullscreen-viewer-nav-up"
          onClick={goToPrev}
          disabled={activeIndex === 0}
          aria-label="Previous post (Up arrow)"
          className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md border transition shadow-xl ${
            activeIndex === 0
              ? 'bg-black/30 border-white/10 text-white/30 cursor-not-allowed'
              : 'bg-black/60 hover:bg-black/90 active:scale-95 border-white/20 text-white hover:text-amber-400 cursor-pointer'
          }`}
        >
          <ChevronUp className="w-6 h-6" />
        </button>

        <button
          id="fullscreen-viewer-nav-down"
          onClick={goToNext}
          disabled={activeIndex >= safePosts.length - 1}
          aria-label="Next post (Down arrow)"
          className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md border transition shadow-xl ${
            activeIndex >= safePosts.length - 1
              ? 'bg-black/30 border-white/10 text-white/30 cursor-not-allowed'
              : 'bg-black/60 hover:bg-black/90 active:scale-95 border-white/20 text-white hover:text-amber-400 cursor-pointer'
          }`}
        >
          <ChevronDown className="w-6 h-6" />
        </button>
      </div>

      {/* 4. RIGHT ACTIONS COLUMN (Reels / TikTok Style) */}
      <div className="absolute right-3 sm:right-6 bottom-20 sm:bottom-24 z-30 flex flex-col items-center gap-4.5 pointer-events-auto">
        {/* Creator Avatar with Follow '+' button */}
        <div className="relative mb-1">
          <button
            id={`fullscreen-author-avatar-${currentPost.id}`}
            onClick={() => {
              pauseAllMedia();
              onClose();
              onViewUser(currentPost.username, {
                id: currentPost.userId || currentPost.username,
                username: currentPost.username,
                name: currentPost.username,
                avatar: currentPost.userAvatar,
                isVerified: currentPost.isVerified,
              } as User);
            }}
            className="w-12 h-12 rounded-full p-[2px] bg-gradient-to-tr from-amber-400 via-rose-500 to-fuchsia-600 active:scale-95 transition cursor-pointer"
            aria-label={`View profile of ${currentPost.username}`}
          >
            <img
              src={currentPost.userAvatar}
              alt={currentPost.username}
              className="w-full h-full rounded-full object-cover border-2 border-black"
            />
          </button>
          {!followedUsers[currentPost.username] && currentPost.username !== currentUser.username && (
            <button
              id={`fullscreen-follow-btn-${currentPost.id}`}
              onClick={() => toggleFollow(currentPost.username)}
              aria-label={`Follow ${currentPost.username}`}
              className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center shadow-md active:scale-90 transition border border-black cursor-pointer"
            >
              <UserPlus className="w-3 h-3" />
            </button>
          )}
          {followedUsers[currentPost.username] && currentPost.username !== currentUser.username && (
            <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-md border border-black pointer-events-none">
              <Check className="w-3 h-3" />
            </div>
          )}
        </div>

        {/* Like Button */}
        <div className="flex flex-col items-center gap-1">
          <button
            id={`fullscreen-like-btn-${currentPost.id}`}
            onClick={() => {
              onToggleLike(currentPost.id);
              if (!currentPost.isLiked) {
                setShowHeartBurst(true);
                setTimeout(() => setShowHeartBurst(false), 800);
              }
            }}
            aria-label={currentPost.isLiked ? 'Unlike post' : 'Like post'}
            className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 active:scale-90 backdrop-blur-md border border-white/20 flex items-center justify-center transition shadow-lg cursor-pointer"
          >
            <Heart
              className={`w-6 h-6 transition-transform ${
                currentPost.isLiked
                  ? 'fill-red-600 text-red-600 scale-110'
                  : 'text-white'
              }`}
            />
          </button>
          <span className="text-[11px] font-bold text-white drop-shadow-md">
            {(currentPost.likesCount ?? 0).toLocaleString()}
          </span>
        </div>

        {/* Comments Button */}
        <div className="flex flex-col items-center gap-1">
          <button
            id={`fullscreen-comment-btn-${currentPost.id}`}
            onClick={() => setShowCommentsSheet(true)}
            aria-label="View comments"
            className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 active:scale-90 backdrop-blur-md border border-white/20 flex items-center justify-center transition shadow-lg cursor-pointer"
          >
            <MessageCircle className="w-5 h-5 text-white" />
          </button>
          <span className="text-[11px] font-bold text-white drop-shadow-md">
            {Array.isArray(currentPost.comments) ? currentPost.comments.length : 0}
          </span>
        </div>

        {/* Bookmark / Save Button */}
        <button
          id={`fullscreen-save-btn-${currentPost.id}`}
          onClick={() => onToggleSave(currentPost.id)}
          aria-label={currentPost.isSaved ? 'Remove from saved' : 'Save post'}
          className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 active:scale-90 backdrop-blur-md border border-white/20 flex items-center justify-center transition shadow-lg cursor-pointer"
        >
          <Bookmark
            className={`w-5 h-5 transition-colors ${
              currentPost.isSaved ? 'fill-amber-400 text-amber-400' : 'text-white'
            }`}
          />
        </button>

        {/* Tagged Product / WhatsApp Button */}
        {currentPost.productTag && (
          <button
            id={`fullscreen-product-btn-${currentPost.id}`}
            onClick={() => setShowProductModal(true)}
            aria-label={`Buy ${currentPost.productTag.title} on WhatsApp`}
            className="w-11 h-11 rounded-full bg-emerald-600 hover:bg-emerald-500 active:scale-90 backdrop-blur-md border border-emerald-400/50 flex items-center justify-center transition shadow-lg animate-bounce cursor-pointer"
            title={`Buy ${currentPost.productTag.title}`}
          >
            <ShoppingBag className="w-5 h-5 text-white" />
          </button>
        )}

        {/* Spinning Vinyl Audio Badge */}
        {currentPost.audioTitle && (
          <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-neutral-800 to-neutral-950 border border-white/30 p-1 flex items-center justify-center shadow-lg animate-spin" style={{ animationDuration: '4s' }}>
            <div className="w-full h-full rounded-full bg-black flex items-center justify-center">
              <Music className="w-3.5 h-3.5 text-rose-400" />
            </div>
          </div>
        )}
      </div>

      {/* 5. BOTTOM INFO SECTION OVERLAY */}
      <footer className="absolute bottom-0 left-0 right-16 sm:right-24 z-30 p-4 sm:p-6 bg-gradient-to-t from-black/95 via-black/60 to-transparent pointer-events-auto">
        {/* Creator Info */}
        <div className="flex items-center gap-2 mb-2">
          <button
            onClick={() => {
              pauseAllMedia();
              onClose();
              onViewUser(currentPost.username, {
                id: currentPost.userId || currentPost.username,
                username: currentPost.username,
                name: currentPost.username,
                avatar: currentPost.userAvatar,
                isVerified: currentPost.isVerified,
              } as User);
            }}
            className="font-bold text-sm sm:text-base text-white hover:underline flex items-center gap-1 drop-shadow-md cursor-pointer"
          >
            <span>{currentPost.username}</span>
            {currentPost.isVerified && (
              <BadgeCheck className="w-4 h-4 text-sky-400 fill-sky-400 flex-shrink-0" />
            )}
          </button>

          {currentPost.location && (
            <span className="flex items-center gap-1 text-[11px] text-white/75 bg-black/40 px-2 py-0.5 rounded-full border border-white/10 backdrop-blur-sm">
              <MapPin className="w-2.5 h-2.5 text-rose-400" />
              <span className="truncate max-w-[130px]">{currentPost.location}</span>
            </span>
          )}

          <span className="text-white/40 text-xs">•</span>
          <span className="text-xs text-white/60">{currentPost.timestamp}</span>
          {(currentPost.privacy === 'private' || currentPost.isPrivate) && (
            <>
              <span className="text-white/40 text-xs">•</span>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-300 bg-black/60 border border-amber-400/40 px-2 py-0.5 rounded-full">
                <Lock className="w-2.5 h-2.5" />
                <span>Private</span>
              </span>
            </>
          )}
        </div>

        {/* Caption */}
        <div className="mb-2.5 max-w-xl">
          <p
            className={`text-xs sm:text-sm text-white/95 leading-relaxed drop-shadow-md ${
              expandedCaption ? '' : 'line-clamp-2'
            }`}
          >
            {currentPost.caption}
          </p>
          {currentPost.caption && currentPost.caption.length > 80 && (
            <button
              onClick={() => setExpandedCaption((prev) => !prev)}
              className="text-xs font-semibold text-white/70 hover:text-white mt-0.5 underline cursor-pointer"
            >
              {expandedCaption ? 'Show less' : '...more'}
            </button>
          )}
        </div>

        {/* Tags */}
        {currentPost.tags && currentPost.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-2">
            {currentPost.tags.slice(0, 4).map((tag, idx) => (
              <span
                key={idx}
                className="text-[11px] font-medium text-sky-300 drop-shadow"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}

        {/* Audio marquee / Info */}
        {currentPost.audioTitle && (
          <div className="flex items-center gap-1.5 text-xs text-white/80 bg-black/40 border border-white/15 px-2.5 py-1 rounded-full w-fit backdrop-blur-md">
            <Music className="w-3.5 h-3.5 text-rose-400 animate-pulse" />
            <span className="truncate max-w-[200px]">{currentPost.audioTitle}</span>
          </div>
        )}

        {/* Product Tag Badge if tagged */}
        {currentPost.productTag && (
          <div className="mt-2">
            <button
              onClick={() => setShowProductModal(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/50 text-white text-xs font-semibold backdrop-blur-md transition active:scale-95 cursor-pointer shadow-lg"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-emerald-400" />
              <span>{currentPost.productTag.title}</span>
              <span className="bg-emerald-500 text-black px-1.5 py-0.2 rounded font-bold text-[10px]">
                ₹{(currentPost.productTag.price || 0).toLocaleString('en-IN')}
              </span>
            </button>
          </div>
        )}
      </footer>

      {/* 6. VIDEO PROGRESS BAR (At the very bottom edge) */}
      {currentPost.mediaType === 'video' && (
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20 z-40">
          <div
            className="h-full bg-gradient-to-r from-amber-400 via-rose-500 to-fuchsia-500 transition-all duration-100"
            style={{ width: `${videoProgress}%` }}
          />
        </div>
      )}

      {/* 7. COMMENTS BOTTOM SHEET (Integrated inside full-screen viewer) */}
      {showCommentsSheet && (
        <CommentsBottomSheet
          isOpen={showCommentsSheet}
          onClose={() => setShowCommentsSheet(false)}
          comments={Array.isArray(currentPost.comments) ? currentPost.comments : []}
          currentUser={currentUser}
          targetAuthorUsername={currentPost.username || ''}
          commentsCount={Array.isArray(currentPost.comments) ? currentPost.comments.length : 0}
          onAddComment={(text, mediaUrl, mediaType) => {
            onAddComment(currentPost.id, text, mediaUrl, mediaType);
          }}
          onViewUser={(u) => {
            setShowCommentsSheet(false);
            onClose();
            onViewUser(u);
          }}
        />
      )}

      {/* 8. PRODUCT WHATSAPP MODAL (Integrated inside full-screen viewer) */}
      {showProductModal && currentPost.productTag && (
        <ProductWhatsAppModal
          isOpen={showProductModal}
          product={currentPost.productTag}
          creator={{
            username: currentPost.username || '',
            avatar: currentPost.userAvatar || '',
            isVerified: !!currentPost.isVerified,
          }}
          onClose={() => setShowProductModal(false)}
        />
      )}

      {/* 9. OPTIONS MENU (Report Post / Reel, Block User, Share) */}
      {showOptionsMenu && currentPost && (
        <div
          id={`fullscreen-options-backdrop-${currentPost.id}`}
          className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowOptionsMenu(false)}
        >
          <div
            id={`fullscreen-options-menu-${currentPost.id}`}
            className="w-full max-w-sm bg-white dark:bg-neutral-900 rounded-t-3xl sm:rounded-2xl p-4 shadow-2xl border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-white animate-in slide-in-from-bottom duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-1.5 bg-neutral-300 dark:bg-neutral-700 rounded-full mx-auto mb-4 sm:hidden" />
            <h3 className="text-sm font-bold text-center mb-3">Options</h3>

            <div className="space-y-1.5">
              {/* Post Privacy Toggle (Owner only) */}
              {isOwner && onUpdatePostPrivacy && (
                <button
                  id={`fullscreen-privacy-btn-${currentPost.id}`}
                  onClick={() => {
                    const nextPrivacy =
                      currentPost.privacy === 'private' || currentPost.isPrivate
                        ? 'public'
                        : 'private';
                    onUpdatePostPrivacy(currentPost.id, nextPrivacy);
                    setShowOptionsMenu(false);
                  }}
                  className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left transition group cursor-pointer"
                >
                  <div
                    className={`p-1.5 rounded-lg ${
                      currentPost.privacy === 'private' || currentPost.isPrivate
                        ? 'bg-amber-500/15 text-amber-500'
                        : 'bg-emerald-500/15 text-emerald-500'
                    } group-hover:scale-110 transition`}
                  >
                    {currentPost.privacy === 'private' || currentPost.isPrivate ? (
                      <Lock className="w-4 h-4" />
                    ) : (
                      <Globe className="w-4 h-4" />
                    )}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold">Post Privacy</p>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          currentPost.privacy === 'private' || currentPost.isPrivate
                            ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                            : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {currentPost.privacy === 'private' || currentPost.isPrivate ? '🔒 Private' : '🌐 Public'}
                      </span>
                    </div>
                    <p className="text-[11px] text-neutral-500">
                      {currentPost.privacy === 'private' || currentPost.isPrivate
                        ? 'Only visible to you. Tap to make Public'
                        : 'Visible to everyone on feed. Tap to make Private'}
                    </p>
                  </div>
                </button>
              )}

              {/* Delete Post (Strictly Owner & from own Profile only) */}
              {canDelete && isOwner && onDeletePost && (
                <button
                  id={`fullscreen-delete-btn-${currentPost.id}`}
                  onClick={() => {
                    if (!canDelete || !isOwner) return;
                    setShowOptionsMenu(false);
                    onDeletePost(currentPost.id);
                    onClose();
                  }}
                  className="w-full flex items-center gap-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-left transition text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/40 group cursor-pointer"
                >
                  <div className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500 group-hover:scale-110 transition">
                    <Trash2 className="w-4 h-4" />
                  </div>
                  <div className="flex-1">
                    <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">Delete Post</p>
                    <p className="text-[11px] text-rose-500/80">
                      Permanently delete this post from Jhalak
                    </p>
                  </div>
                </button>
              )}

              {/* Report & Block only if NOT owner */}
              {!isOwner && (
                <>
                  {/* Report Post / Reel */}
                  <button
                    id={`fullscreen-report-btn-${currentPost.id}`}
                    onClick={() => {
                      setShowOptionsMenu(false);
                      if (onReportPost) {
                        onReportPost(currentPost);
                        onClose();
                      }
                    }}
                    className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-amber-50 dark:hover:bg-amber-950/20 text-left transition text-amber-600 dark:text-amber-400 group cursor-pointer"
                  >
                    <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-500 group-hover:scale-110 transition">
                      <Flag className="w-4 h-4" />
                    </div>
                    <div className="flex-1">
                      <p className="text-xs font-semibold">Report Content</p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        Spam, inappropriate content, or harassment
                      </p>
                    </div>
                  </button>

                  {/* Block User */}
                  <button
                    id={`fullscreen-block-user-btn-${currentPost.id}`}
                    onClick={() => {
                      setShowOptionsMenu(false);
                      if (onBlockUser) {
                        onBlockUser(currentPost.username);
                        onClose();
                      }
                    }}
                    className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-950/20 text-left transition text-rose-600 dark:text-rose-400 group cursor-pointer"
                  >
                    <div className="p-1.5 rounded-lg bg-rose-500/10 text-rose-500 group-hover:scale-110 transition">
                      <Ban className="w-4 h-4" />
                    </div>
                    <div className="flex-1">
                      <p className="text-xs font-semibold">Block @{currentPost.username}</p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        Hide all content from this creator
                      </p>
                    </div>
                  </button>
                </>
              )}

              {/* Share */}
              <button
                id={`fullscreen-share-menu-btn-${currentPost.id}`}
                onClick={() => {
                  setShowOptionsMenu(false);
                  onShare(currentPost);
                }}
                className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 text-left transition"
              >
                <Share2 className="w-4 h-4 text-neutral-500" />
                <div className="flex-1">
                  <p className="text-xs font-semibold">Share</p>
                  <p className="text-[11px] text-neutral-500">Share via direct link or apps</p>
                </div>
              </button>
            </div>

            <button
              onClick={() => setShowOptionsMenu(false)}
              className="w-full mt-3 py-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 text-xs font-semibold hover:opacity-80 transition"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
