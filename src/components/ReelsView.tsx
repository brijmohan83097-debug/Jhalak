import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Heart,
  MessageCircle,
  Send,
  Volume2,
  VolumeX,
  Music,
  MoreVertical,
  ChevronUp,
  ChevronDown,
  Play,
  Pause,
  BadgeCheck,
  Eye,
  EyeOff,
  Clock,
  Sparkles,
  HelpCircle,
  Check,
  X,
  Download,
  Flag,
  Ban,
  Gift,
  ShoppingBag,
  Clapperboard,
  Trash2,
  RefreshCw,
  ArrowLeft,
  Share2,
  Copy,
  Lock,
  Globe,
} from 'lucide-react';
import { Reel, User } from '../types';
import { SupportedLanguage, translations } from '../translations';
import { CommentsBottomSheet } from './CommentsBottomSheet';
import { AudioDetailSheet } from './AudioDetailSheet';
import { WatermarkDownloadModal } from './WatermarkDownloadModal';
import { ReportModal } from './ReportModal';
import { UpiShagunSheet } from './UpiShagunSheet';
import { ProductWhatsAppModal } from './ProductWhatsAppModal';
import { recommendationEngine, inferLanguage, inferCategory, isNewlyCreated } from '../services/recommendationEngine';
import { moderationService } from '../services/moderationService';
import { adMobService, AdMobNativeAd, ADMOB_CONFIG } from '../services/adMobService';
import { isSuperAdmin } from '../constants/admin';
import { AdMobNativeReelAd } from './AdMobNativeReelAd';
import { safeEncodeURIComponent } from '../utils/safeEncoding';
import { incrementViewCountInFirestore } from '../services/firebase';
import {
  pauseAllMedia,
  getGlobalReelsMuted,
  setGlobalReelsMuted,
  subscribeGlobalReelsMuted,
} from '../utils/mediaCoordinator';
import {
  resolvePlayableMediaUrl,
  getBlobFromIndexedDB,
  getActiveMediaBlobUrl,
} from '../utils/persistentMediaStore';

interface ReelsViewProps {
  reels: Reel[];
  currentUser: User;
  isActive?: boolean;
  initialReelId?: string | null;
  onBack?: () => void;
  onToggleLike: (reelId: string) => void;
  onToggleSave: (reelId: string) => void;
  onAddComment: (reelId: string, text: string, mediaUrl?: string, mediaType?: 'image' | 'gif') => void;
  onShare: (reel: Reel) => void;
  onViewUser: (username: string, userObj?: User) => void;
  onToggleFollow?: (username: string, userId?: string) => void;
  followedUsers?: Record<string, boolean>;
  onUseAudio?: (audioTitle: string, audioArtist?: string) => void;
  onReportReel?: (reel: Reel, reason: string) => void;
  onBlockUser?: (username: string) => void;
  onDeleteReel?: (reelId: string) => void;
  onUpdatePostPrivacy?: (reelId: string, privacy: 'public' | 'private') => void;
  onUploadReel?: () => void;
  onRequireAuth?: (action: 'like' | 'comment' | 'upload' | 'profile') => void;
  onRefreshReels?: () => Promise<void> | void;
  isRefreshing?: boolean;
  currentLanguage?: SupportedLanguage;
}

/**
 * Ensures the Reels queue strictly contains unique videos by filtering out duplicate IDs
 * and preventing duplicate video URLs or demo sample reels from duplicating user uploaded reels.
 */
export function filterUniqueReels(items: (Reel | AdMobNativeAd)[]): (Reel | AdMobNativeAd)[] {
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const FALLBACK_URL =
    'https://assets.mixkit.co/videos/preview/mixkit-young-woman-skater-performing-a-trick-in-a-skatepark-42861-large.mp4';
  const uniqueItems: (Reel | AdMobNativeAd)[] = [];

  for (const item of items) {
    if (!item) continue;
    if (adMobService.isAdItem(item)) {
      uniqueItems.push(item);
      continue;
    }

    const reel = item as Reel;
    const rawId = String(reel.id || '').trim();
    const cleanId = rawId.replace(/^reel-/, '').replace(/^post-/, '').trim();
    const vUrl = String(reel.videoUrl || reel.downloadURL || '').trim();

    if (seenIds.has(rawId) || (cleanId && seenIds.has(cleanId))) {
      continue;
    }
    if (!reel.isUserCreated && vUrl && vUrl !== FALLBACK_URL && seenUrls.has(vUrl)) {
      continue;
    }

    if (rawId) seenIds.add(rawId);
    if (cleanId) seenIds.add(cleanId);
    if (vUrl && vUrl !== FALLBACK_URL) seenUrls.add(vUrl);
    uniqueItems.push(reel);
  }

  return uniqueItems;
}

export const ReelsView: React.FC<ReelsViewProps> = ({
  reels: initialReels,
  currentUser,
  isActive = true,
  initialReelId,
  onBack,
  onToggleLike,
  onToggleSave: _onToggleSave,
  onAddComment,
  onShare: _onShare,
  onViewUser,
  onToggleFollow,
  followedUsers = {},
  onUseAudio,
  onReportReel,
  onBlockUser,
  onDeleteReel,
  onUpdatePostPrivacy,
  onUploadReel,
  onRequireAuth,
  onRefreshReels,
  isRefreshing = false,
  currentLanguage = 'en',
}) => {
  const lastSyncedQueueKeyRef = useRef<string>('');
  const [queue, setQueue] = useState<(Reel | AdMobNativeAd)[]>(() => {
    const unblocked = filterUniqueReels(
      initialReels.filter(
        (r) => !moderationService.isUserBlocked(r.username) && !moderationService.isItemReported(r.id)
      )
    ) as Reel[];
    const sortedIdsKey = unblocked.map((r) => r.id).sort().join('|');
    lastSyncedQueueKeyRef.current = `${initialReelId || ''}::${sortedIdsKey}`;
    const nativeAds = adMobService.getNativeReelAds();
    if (initialReelId) {
      const cleanTarget = initialReelId.replace(/^reel-/, '').replace(/^post-/, '');
      const match = unblocked.find(
        (r) =>
          r.id === initialReelId ||
          r.id === `reel-${initialReelId}` ||
          (typeof r.id === 'string' && r.id.replace(/^reel-/, '').replace(/^post-/, '') === cleanTarget)
      );
      if (match) {
        const others = unblocked.filter((r) => r.id !== match.id);
        const recQueue = recommendationEngine.getPersonalizedReelsQueue(others, 1);
        const interleaved = adMobService.insertNativeAds([match, ...recQueue], nativeAds, ADMOB_CONFIG.REELS_AD_INTERVAL);
        return filterUniqueReels(interleaved);
      }
    }
    const recQueue = recommendationEngine.getPersonalizedReelsQueue(unblocked, 0);
    const interleaved = adMobService.insertNativeAds(recQueue, nativeAds, ADMOB_CONFIG.REELS_AD_INTERVAL);
    return filterUniqueReels(interleaved);
  });
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState<boolean>(() => getGlobalReelsMuted());
  const [showAudioIndicator, setShowAudioIndicator] = useState<'muted' | 'unmuted' | null>(null);

  // Synchronize audio mute state across all reel views & components
  useEffect(() => {
    return subscribeGlobalReelsMuted((muted) => {
      setIsMuted(muted);
    });
  }, []);
  const [pullProgress, setPullProgress] = useState(0);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [playingReelIds, setPlayingReelIds] = useState<Record<string, boolean>>({});
  const [resolvedUrlsById, setResolvedUrlsById] = useState<Record<string, string>>({});
  const [showPlayPauseIcon, setShowPlayPauseIcon] = useState<{ id: string; state: 'play' | 'pause' } | null>(null);
  const [showHeartBurst, setShowHeartBurst] = useState(false);
  const [showCommentsDrawer, setShowCommentsDrawer] = useState(false);
  const [showAudioDetailSheet, setShowAudioDetailSheet] = useState(false);
  const [showWatermarkDownload, setShowWatermarkDownload] = useState(false);
  const [shareModalReel, setShareModalReel] = useState<Reel | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [showShagunSheet, setShowShagunSheet] = useState(false);
  const [showProductModal, setShowProductModal] = useState(false);
  const [reportModalTarget, setReportModalTarget] = useState<{
    id: string;
    type: 'post' | 'reel';
    username: string;
    caption?: string;
    mode?: 'report' | 'block';
  } | null>(null);
  const [showOptionsMenu, setShowOptionsMenu] = useState(false);
  const [showWhyModal, setShowWhyModal] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [expandedCaption, setExpandedCaption] = useState(false);
  const [followedMap, setFollowedMap] = useState<Record<string, boolean>>({});
  const [progress, setProgress] = useState(0);
  const [failedVideoIds, setFailedVideoIds] = useState<Record<string, boolean>>({});

  // Dynamic reel view counts tracking across session and storage
  const [reelViewsMap, setReelViewsMap] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem('jhalak_reel_views_v1');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const viewedReelsSessionRef = useRef<Set<string>>(new Set());

  const incrementReelView = useCallback((reelId: string, baseViews?: number, reelUserId?: string, reelUsername?: string, isUserCreated?: boolean, userEmail?: string) => {
    if (!reelId) return;

    // Strictly real views: Do not count views when the creator watches their own video
    const myId = (currentUser?.id || localStorage.getItem('ig_current_user_id') || '').trim().toLowerCase();
    const myUsername = (currentUser?.username || localStorage.getItem('ig_current_username') || '').toLowerCase().replace(/^@/, '').trim();
    const myEmail = (currentUser?.email || '').toLowerCase().trim();
    const authorId = (reelUserId || '').trim().toLowerCase();
    const authorUsername = (reelUsername || '').toLowerCase().replace(/^@/, '').trim();
    const authorEmail = (userEmail || '').toLowerCase().trim();

    if (
      (myId && authorId && myId === authorId) ||
      (myUsername && authorUsername && myUsername === authorUsername) ||
      (myEmail && authorEmail && myEmail === authorEmail) ||
      authorId === 'user-me' ||
      authorUsername === 'you' ||
      isUserCreated === true
    ) {
      return; // Creator watching their own video: never count creator's own view!
    }

    if (viewedReelsSessionRef.current.has(reelId)) return;
    viewedReelsSessionRef.current.add(reelId);

    // Persist real view count to Firestore asynchronously
    incrementViewCountInFirestore(reelId, myId, authorId, authorUsername).catch(() => {});

    setReelViewsMap((prev) => {
      const initialCount =
        prev[reelId] ?? (typeof baseViews === 'number' && baseViews >= 0 ? baseViews : 0);
      const nextCount = initialCount + 1;
      const updated = { ...prev, [reelId]: nextCount };
      try {
        localStorage.setItem('jhalak_reel_views_v1', JSON.stringify(updated));
      } catch {}

      // Keep localStorage posts and reels view count synced
      try {
        const cleanId = reelId.replace(/^reel-/, '');
        const rawPosts = localStorage.getItem('jhalak_uploaded_posts_v1');
        if (rawPosts) {
          const posts = JSON.parse(rawPosts);
          if (Array.isArray(posts)) {
            const idx = posts.findIndex((p: any) => p.id === cleanId || p.id === reelId);
            if (idx !== -1) {
              posts[idx].viewsCount = nextCount;
              localStorage.setItem('jhalak_uploaded_posts_v1', JSON.stringify(posts));
            }
          }
        }
      } catch {}

      return updated;
    });
  }, [currentUser?.id, currentUser?.username, currentUser?.email]);

  const formatViewsCount = useCallback((count?: number): string => {
    const val = typeof count === 'number' && count >= 0 ? count : 0;
    if (val >= 1_000_000) {
      return `${(val / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`;
    }
    if (val >= 1_000) {
      return `${(val / 1_000).toFixed(1).replace(/\.0$/, '')}k views`;
    }
    return `${val} ${val === 1 ? 'view' : 'views'}`;
  }, []);

  const formatPostTime = useCallback((r: Reel): string => {
    if (r.createdAt) {
      const createdMs = typeof r.createdAt === 'number' ? r.createdAt : Number(r.createdAt);
      if (!isNaN(createdMs) && createdMs > 0) {
        const diffSec = Math.max(1, Math.floor((Date.now() - createdMs) / 1000));
        if (diffSec < 60) return 'Just now';
        const diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60) return `${diffMin}m ago`;
        const diffHours = Math.floor(diffMin / 60);
        if (diffHours === 1) return '1 hour ago';
        if (diffHours < 24) return `${diffHours} hours ago`;
        const diffDays = Math.floor(diffHours / 24);
        if (diffDays === 1) return 'Yesterday';
        if (diffDays < 7) return `${diffDays} days ago`;
        const diffWeeks = Math.floor(diffDays / 7);
        if (diffWeeks === 1) return '1 week ago';
        if (diffWeeks < 5) return `${diffWeeks} weeks ago`;
      }
    }
    if (r.createdAtIso) {
      const createdMs = new Date(r.createdAtIso).getTime();
      if (!isNaN(createdMs) && createdMs > 0) {
        const diffSec = Math.max(1, Math.floor((Date.now() - createdMs) / 1000));
        if (diffSec < 60) return 'Just now';
        const diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60) return `${diffMin}m ago`;
        const diffHours = Math.floor(diffMin / 60);
        if (diffHours === 1) return '1 hour ago';
        if (diffHours < 24) return `${diffHours} hours ago`;
        const diffDays = Math.floor(diffHours / 24);
        if (diffDays === 1) return 'Yesterday';
        if (diffDays < 7) return `${diffDays} days ago`;
        const diffWeeks = Math.floor(diffDays / 7);
        if (diffWeeks === 1) return '1 week ago';
        if (diffWeeks < 5) return `${diffWeeks} weeks ago`;
      }
    }
    if (r.timestamp && typeof r.timestamp === 'string' && r.timestamp.trim()) {
      return r.timestamp;
    }
    return '2 hours ago';
  }, []);

  const t = translations[currentLanguage];

  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const prevActiveIndexRef = useRef<number>(activeIndex);
  const activeIndexRef = useRef<number>(activeIndex);
  activeIndexRef.current = activeIndex;
  const userPausedReelIdsRef = useRef<Record<string, boolean>>({});
  const isMutedRef = useRef<boolean>(isMuted);
  isMutedRef.current = isMuted;
  const queueRef = useRef<(Reel | AdMobNativeAd)[]>(queue);
  queueRef.current = queue;
  const lastJumpedReelIdRef = useRef<string | null>(null);
  const videoErrorStageRef = useRef<Record<string, number>>({});
  const containerRef = useRef<HTMLDivElement>(null);
  const reelItemRefs = useRef<(HTMLDivElement | null)[]>([]);
  const lastTapTimeRef = useRef(0);
  const tapTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const watchedReelsRef = useRef<Record<string, boolean>>({});
  const lastWatchTickRef = useRef<number>(Date.now());

  const getPreferredReelVideoUrl = useCallback(
    (reel: Reel): string => {
      const activeBlobUrl = getActiveMediaBlobUrl(reel.id);
      if (activeBlobUrl) return activeBlobUrl;
      const resolvedUrl = resolvedUrlsById[reel.id];
      if (resolvedUrl) return resolvedUrl;

      const sources = [
        reel.downloadURL,
        reel.videoUrl,
        (reel as any).mediaUrl,
      ].filter((s): s is string => typeof s === 'string' && s.trim().length > 0);

      const cleanId = reel.id.replace(/^reel-/, '').replace(/^post-/, '');
      const cdnSrc = sources.find(
        (s) => s.startsWith('https://') || s.startsWith('http://') || s.startsWith('data:video/')
      );
      const serverSrc = sources.find((s) => s.startsWith('/api/media/'));
      const blobSrc = sources.find((s) => s.startsWith('blob:'));

      return (
        cdnSrc ||
        serverSrc ||
        blobSrc ||
        (cleanId ? `/api/media/post-${cleanId}.mp4` : sources[0]) ||
        'https://assets.mixkit.co/videos/preview/mixkit-young-woman-skater-performing-a-trick-in-a-skatepark-42861-large.mp4'
      );
    },
    [resolvedUrlsById]
  );

  const queueIdsKey = queue.map((q) => q.id).join('|');

  // Proactively resolve playable URLs (IndexedDB / memory blob / CDN) for every reel in queue
  useEffect(() => {
    let isMounted = true;
    queue.forEach((item) => {
      if (adMobService.isAdItem(item)) return;
      const r = item as Reel;
      if (getActiveMediaBlobUrl(r.id)) return;
      const directCdn = [r.downloadURL, r.videoUrl, (r as any).mediaUrl].find(
        (u) => typeof u === 'string' && (u.startsWith('https://') || u.startsWith('http://'))
      );
      if (directCdn) return;

      resolvePlayableMediaUrl(r.id, r.downloadURL || r.videoUrl || (r as any).mediaUrl || '')
        .then((playable) => {
          if (!isMounted || !playable) return;
          setResolvedUrlsById((prev) => (prev[r.id] === playable ? prev : { ...prev, [r.id]: playable }));
        })
        .catch(() => {});
    });
    return () => {
      isMounted = false;
    };
  }, [queueIdsKey]);

  // Set up IntersectionObserver to detect which reel is snapped into full view
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    reelItemRefs.current.length = queue.length;
    videoRefs.current.length = queue.length;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            const idx = Number(entry.target.getAttribute('data-index'));
            if (!isNaN(idx) && idx !== activeIndexRef.current) {
              setActiveIndex(idx);
            }
          }
        });
      },
      {
        root: container,
        threshold: [0.5, 0.75],
      }
    );

    reelItemRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => {
      observer.disconnect();
    };
  }, [queueIdsKey, queue.length]);

  // Re-synchronize queue only when the set of reel IDs or initialReelId changes;
  // merge updated metadata (likes, views, comments) in place without reshuffling or restarting active video.
  useEffect(() => {
    const unblocked = filterUniqueReels(
      initialReels.filter(
        (r) => !moderationService.isUserBlocked(r.username) && !moderationService.isItemReported(r.id)
      )
    ) as Reel[];
    const sortedIdsKey = unblocked.map((r) => r.id).sort().join('|');
    const syncKey = `${initialReelId || ''}::${sortedIdsKey}`;

    if (lastSyncedQueueKeyRef.current === syncKey) {
      const updatesById = new Map<string, Reel>(unblocked.map((r) => [r.id, r]));
      setQueue((prev) => {
        if (prev.length === 0) return prev;
        let changed = false;
        const next = prev.map((item) => {
          if (adMobService.isAdItem(item)) return item;
          const fresh = updatesById.get(item.id);
          if (!fresh) return item;
          if (
            fresh.likesCount !== item.likesCount ||
            fresh.commentsCount !== item.commentsCount ||
            fresh.viewsCount !== item.viewsCount ||
            fresh.isLiked !== item.isLiked ||
            fresh.isSaved !== item.isSaved ||
            fresh.privacy !== item.privacy ||
            fresh.videoUrl !== item.videoUrl ||
            fresh.downloadURL !== item.downloadURL ||
            fresh.comments?.length !== item.comments?.length
          ) {
            changed = true;
            return { ...item, ...fresh };
          }
          return item;
        });
        return changed ? next : prev;
      });
      return;
    }

    lastSyncedQueueKeyRef.current = syncKey;
    const nativeAds = adMobService.getNativeReelAds();
    if (initialReelId) {
      const cleanTarget = initialReelId.replace(/^reel-/, '').replace(/^post-/, '');
      const match = unblocked.find(
        (r) =>
          r.id === initialReelId ||
          r.id === `reel-${initialReelId}` ||
          (typeof r.id === 'string' && r.id.replace(/^reel-/, '').replace(/^post-/, '') === cleanTarget)
      );
      if (match) {
        const others = unblocked.filter((r) => r.id !== match.id);
        const recQueue = recommendationEngine.getPersonalizedReelsQueue(others, 1);
        const interleaved = adMobService.insertNativeAds([match, ...recQueue], nativeAds, ADMOB_CONFIG.REELS_AD_INTERVAL);
        setQueue(filterUniqueReels(interleaved));
        setActiveIndex(0);
        return;
      }
    }
    const firstReel = initialReels[0];
    if (firstReel && isNewlyCreated(firstReel)) {
      setActiveIndex(0);
    }
    setQueue(() => {
      const recQueue = recommendationEngine.getPersonalizedReelsQueue(unblocked, 0);
      const interleaved = adMobService.insertNativeAds(recQueue, nativeAds, ADMOB_CONFIG.REELS_AD_INTERVAL);
      return filterUniqueReels(interleaved);
    });
  }, [initialReels, initialReelId]);

  // Jump directly to requested reel once per open and start playback smoothly
  useEffect(() => {
    if (!isActive) {
      lastJumpedReelIdRef.current = null;
      return;
    }
    if (!initialReelId) return;
    if (lastJumpedReelIdRef.current === initialReelId) return;

    const cleanTarget = initialReelId.replace(/^reel-/, '');
    const isTarget = (item: any) =>
      item &&
      (item.id === initialReelId ||
        item.id === `reel-${initialReelId}` ||
        (typeof item.id === 'string' && item.id.replace(/^reel-/, '') === cleanTarget));

    const existingIdx = queue.findIndex(isTarget);
    if (existingIdx !== -1) {
      lastJumpedReelIdRef.current = initialReelId;
      const matchedItem = queue[existingIdx];
      if (matchedItem && !adMobService.isAdItem(matchedItem)) {
        userPausedReelIdsRef.current[matchedItem.id] = false;
      }
      setActiveIndex(existingIdx);
      const timer = setTimeout(() => {
        reelItemRefs.current[existingIdx]?.scrollIntoView({ behavior: 'auto', block: 'nearest' });
        if (containerRef.current) {
          containerRef.current.scrollTop = existingIdx * window.innerHeight;
        }
        const vid = videoRefs.current[existingIdx];
        if (vid) {
          vid.currentTime = 0;
          vid.defaultMuted = isMutedRef.current;
          vid.muted = isMutedRef.current;
          vid.volume = 1.0;
          vid.play().then(() => {
            if (matchedItem && !adMobService.isAdItem(matchedItem)) {
              setPlayingReelIds((prev) => ({ ...prev, [matchedItem.id]: true }));
            }
          }).catch(() => {
            vid.muted = true;
            vid.play().then(() => {
              if (matchedItem && !adMobService.isAdItem(matchedItem)) {
                setPlayingReelIds((prev) => ({ ...prev, [matchedItem.id]: true }));
              }
            }).catch(() => {});
          });
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [initialReelId, isActive, queue]);

  // Auto-increment views when active reel loads or switches
  useEffect(() => {
    if (!isActive) return;
    const item = queueRef.current[activeIndex];
    if (item && !('adUnitId' in item)) {
      const reel = item as Reel;
      incrementReelView(reel.id, reel.viewsCount, reel.userId, reel.username, reel.isUserCreated, (reel as any).userEmail);
    }
  }, [activeIndex, isActive, incrementReelView]);

  const currentItem = queue[activeIndex] || queue[0] || initialReels[0];
  const isAdCurrent = adMobService.isAdItem(currentItem);
  const currentReel = isAdCurrent ? null : (currentItem as Reel);
  const isPlaying = currentReel ? Boolean(playingReelIds[currentReel.id]) : false;

  const isOwner = Boolean(
    currentReel && (
      isSuperAdmin(currentUser) ||
      (currentUser?.id && currentReel?.userId && currentUser.id === currentReel.userId) ||
      (currentUser?.username && currentReel?.username && (
        currentUser.username.toLowerCase().replace(/^@/, '').trim() ===
        currentReel.username.toLowerCase().replace(/^@/, '').trim()
      ))
    )
  );

  const handleDeleteCurrentReel = () => {
    if (!currentReel) return;
    const reelToDelete = currentReel;
    setShowOptionsMenu(false);

    if (videoRefs.current[activeIndex]) {
      videoRefs.current[activeIndex]?.pause();
    }

    moderationService.deletePostPermanently(reelToDelete.id);

    setQueue((prev) => {
      const next = prev.filter((r) => r.id !== reelToDelete.id);
      if (activeIndex >= next.length && next.length > 0) {
        setActiveIndex(Math.max(0, next.length - 1));
      }
      return next;
    });

    showToast('Reel permanently deleted. 🗑️');

    if (onDeleteReel) {
      onDeleteReel(reelToDelete.id);
    }
  };

  const reorderUpcomingQueue = useCallback(() => {
    setQueue((prevQueue) => {
      const remainingReels = prevQueue
        .slice(activeIndex + 1)
        .filter((item): item is Reel => !adMobService.isAdItem(item));
      const unblocked = filterUniqueReels(
        remainingReels.filter(
          (r) => !moderationService.isUserBlocked(r.username) && !moderationService.isItemReported(r.id)
        )
      ) as Reel[];
      const reordered = recommendationEngine.getPersonalizedReelsQueue(unblocked, 0);
      const nativeAds = adMobService.getNativeReelAds();
      const interleaved = adMobService.insertNativeAds(reordered, nativeAds, ADMOB_CONFIG.REELS_AD_INTERVAL);
      const head = prevQueue.slice(0, activeIndex + 1);
      return filterUniqueReels([...head, ...interleaved]);
    });
  }, [activeIndex]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3200);
  };

  // Stop all media when unmounting or when external pause event is received
  useEffect(() => {
    const handlePauseAll = (evt?: Event) => {
      const detail = (evt as CustomEvent<{ excludeElement?: HTMLMediaElement | null }> | undefined)?.detail;
      const excluded = detail?.excludeElement || null;
      videoRefs.current.forEach((video) => {
        if (video && video !== excluded) {
          try {
            video.pause();
          } catch {}
        }
      });
      if (!excluded) {
        setPlayingReelIds({});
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
  }, []);

  // Toggle sound and immediately ensure video playback without getting stuck
  const toggleSoundAndPlay = useCallback(() => {
    const nextMuted = !isMuted;
    setGlobalReelsMuted(nextMuted);
    setIsMuted(nextMuted);
    setShowAudioIndicator(nextMuted ? 'muted' : 'unmuted');
    setTimeout(() => setShowAudioIndicator(null), 800);

    const currentVideo = videoRefs.current[activeIndex];
    const activeItem = queueRef.current[activeIndex];
    const activeReelId = activeItem && !adMobService.isAdItem(activeItem) ? activeItem.id : null;
    if (currentVideo) {
      currentVideo.defaultMuted = false;
      currentVideo.muted = nextMuted;
      currentVideo.volume = 1.0;

      const playPromise = currentVideo.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            if (activeReelId) {
              userPausedReelIdsRef.current[activeReelId] = false;
              setPlayingReelIds((prev) => ({ ...prev, [activeReelId]: true }));
            }
          })
          .catch((err) => {
            console.warn('Playback error on sound toggle, falling back to muted play:', err);
            if (!nextMuted) {
              currentVideo.muted = true;
              currentVideo
                .play()
                .then(() => {
                  if (activeReelId) {
                    userPausedReelIdsRef.current[activeReelId] = false;
                    setPlayingReelIds((prev) => ({ ...prev, [activeReelId]: true }));
                  }
                })
                .catch(() => {});
            }
          });
      }
    }
  }, [activeIndex, isMuted]);

  const currentReelResolvedSrc = currentReel ? getPreferredReelVideoUrl(currentReel) : '';

  // Pause non-active videos and play only the active one when activeIndex, active reel ID, or isActive changes
  useEffect(() => {
    if (!isActive) {
      videoRefs.current.forEach((video) => {
        if (video && !video.paused) {
          try {
            video.pause();
          } catch {}
        }
      });
      setPlayingReelIds({});
      return;
    }

    const isIndexChanged = prevActiveIndexRef.current !== activeIndex;
    prevActiveIndexRef.current = activeIndex;

    if (isIndexChanged) {
      setProgress(0);
      setExpandedCaption(false);
    }

    videoRefs.current.forEach((video, index) => {
      if (!video) return;
      const item = queueRef.current[index];
      const itemId = item && !adMobService.isAdItem(item) ? item.id : null;

      if (index === activeIndex) {
        if (isIndexChanged && video.currentTime > 0.1) {
          try {
            video.currentTime = 0;
          } catch {}
        }
        const isPausedByUser = itemId ? Boolean(userPausedReelIdsRef.current[itemId]) : false;
        if (!isPausedByUser) {
          video.defaultMuted = isMutedRef.current;
          video.muted = isMutedRef.current;
          video.volume = 1.0;
          if (video.paused) {
            const playPromise = video.play();
            if (playPromise !== undefined) {
              playPromise
                .then(() => {
                  if (itemId) setPlayingReelIds((prev) => ({ ...prev, [itemId]: true }));
                })
                .catch(() => {
                  video.muted = true;
                  video
                    .play()
                    .then(() => {
                      if (itemId) setPlayingReelIds((prev) => ({ ...prev, [itemId]: true }));
                    })
                    .catch(() => {
                      if (itemId) setPlayingReelIds((prev) => ({ ...prev, [itemId]: false }));
                    });
                });
            }
          } else if (itemId) {
            setPlayingReelIds((prev) => ({ ...prev, [itemId]: true }));
          }
        }
      } else {
        if (!video.paused) {
          video.pause();
        }
        if (itemId) {
          setPlayingReelIds((prev) => (prev[itemId] ? { ...prev, [itemId]: false } : prev));
        }
        if (video.currentTime > 0.1) {
          try {
            video.currentTime = 0;
          } catch {}
        }
      }
    });
  }, [activeIndex, isActive, currentReel?.id, currentReelResolvedSrc]);

  // Sync mute state without restarting playback or overriding user pause
  useEffect(() => {
    const currentVideo = videoRefs.current[activeIndex];
    if (currentVideo) {
      currentVideo.defaultMuted = isMuted;
      currentVideo.muted = isMuted;
    }
  }, [isMuted, activeIndex]);

  // Handle Video Time Update for progress bar & continuous watch tracking
  const handleTimeUpdate = (index: number) => {
    if (index !== activeIndex) return;
    const video = videoRefs.current[index];
    if (video && video.duration) {
      const pct = (video.currentTime / video.duration) * 100;
      setProgress(pct);

      // Record continuous watch time every 2 seconds
      const now = Date.now();
      const deltaSec = (now - lastWatchTickRef.current) / 1000;
      if (deltaSec >= 2 && currentReel) {
        recommendationEngine.recordWatchTime(currentReel, deltaSec);
        lastWatchTickRef.current = now;
      }

      // If user watches > 50% of the Reel, record a completed watch and prioritize similar genre videos
      if (pct > 50 && currentReel && !watchedReelsRef.current[currentReel.id]) {
        watchedReelsRef.current[currentReel.id] = true;
        const cat = inferCategory(currentReel);
        recommendationEngine.recordInteraction(cat, 'watch_complete', currentReel.id);
        recommendationEngine.recordLanguageInteraction(inferLanguage(currentReel), 'like');
        // Prioritize similar genre content in upcoming queue
        reorderUpcomingQueue();
      }
    }
  };

  const handleLikeReel = () => {
    if (!currentReel) return;
    onToggleLike(currentReel.id);
    const cat = inferCategory(currentReel);
    recommendationEngine.recordLanguageInteraction(inferLanguage(currentReel), 'like');
    recommendationEngine.recordInteraction(cat, 'like', currentReel.id);
    // Prioritize similar genre content in upcoming queue
    reorderUpcomingQueue();
  };

  const fallbackToDirectReelUrl = useCallback((vid?: HTMLVideoElement | null, targetReel?: Reel | null) => {
    const video = vid || videoRefs.current[activeIndex];
    const currentQueueItem = queueRef.current[activeIndex];
    const r = targetReel || (currentQueueItem && !adMobService.isAdItem(currentQueueItem) ? (currentQueueItem as Reel) : null);
    if (!video || !r) return;

    const reliableFallbacks = [
      'https://assets.mixkit.co/videos/preview/mixkit-young-woman-skater-performing-a-trick-in-a-skatepark-42861-large.mp4',
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
    ];

    const sources = [
      getActiveMediaBlobUrl(r.id),
      r.downloadURL,
      r.videoUrl,
      (r as any).mediaUrl,
    ].filter((u): u is string => typeof u === 'string' && u.trim().length > 0 && u !== video.src);

    const targetUrl = sources[0] || reliableFallbacks[Math.abs(activeIndex) % reliableFallbacks.length];

    if (video.src !== targetUrl) {
      setResolvedUrlsById((prev) => ({ ...prev, [r.id]: targetUrl }));
      video.src = targetUrl;
      video.load();
      video.defaultMuted = true;
      video.muted = true;
      video.play().then(() => {
        setPlayingReelIds((prev) => ({ ...prev, [r.id]: true }));
      }).catch(() => {
        if (targetUrl !== reliableFallbacks[0]) {
          setResolvedUrlsById((prev) => ({ ...prev, [r.id]: reliableFallbacks[0] }));
          video.src = reliableFallbacks[0];
          video.load();
          video.play().then(() => {
            setPlayingReelIds((prev) => ({ ...prev, [r.id]: true }));
          }).catch(() => {});
        }
      });
    }
  }, [activeIndex]);

  const handleVideoClick = async (e: React.MouseEvent, explicitIndex?: number, explicitReel?: Reel) => {
    e.stopPropagation();
    const now = Date.now();
    const DOUBLE_TAP_GAP = 280;
    const isDoubleTap = now - lastTapTimeRef.current < DOUBLE_TAP_GAP;
    lastTapTimeRef.current = now;

    const idx = explicitIndex !== undefined ? explicitIndex : activeIndex;
    const queueItem = queueRef.current[idx];
    const targetReel =
      explicitReel ||
      (queueItem && !adMobService.isAdItem(queueItem) ? (queueItem as Reel) : currentReel);

    if (idx !== activeIndex) {
      setActiveIndex(idx);
    }

    const currentVideo =
      (e.target as HTMLElement).tagName === 'VIDEO'
        ? (e.target as HTMLVideoElement)
        : videoRefs.current[idx] || videoRefs.current[activeIndex];

    const targetReelId = targetReel?.id || `idx-${idx}`;

    if (isDoubleTap) {
      if (targetReel && !targetReel.isLiked) {
        onToggleLike(targetReel.id);
        const cat = inferCategory(targetReel);
        recommendationEngine.recordLanguageInteraction(inferLanguage(targetReel), 'like');
        recommendationEngine.recordInteraction(cat, 'like', targetReel.id);
        reorderUpcomingQueue();
      }
      setShowHeartBurst(true);
      setTimeout(() => setShowHeartBurst(false), 800);

      if (currentVideo && currentVideo.paused) {
        userPausedReelIdsRef.current[targetReelId] = false;
        currentVideo.play().then(() => {
          setPlayingReelIds((prev) => ({ ...prev, [targetReelId]: true }));
        }).catch(() => {});
      }
      return;
    }

    // Screen & video click handler: toggle play/pause immediately for this exact reel card
    if (currentVideo) {
      if (
        targetReel &&
        (!currentVideo.src || currentVideo.error || currentVideo.networkState === HTMLMediaElement.NETWORK_NO_SOURCE)
      ) {
        const activeUrl =
          getActiveMediaBlobUrl(targetReel.id) ||
          resolvedUrlsById[targetReel.id] ||
          (await resolvePlayableMediaUrl(
            targetReel.id,
            targetReel.downloadURL || targetReel.videoUrl || (targetReel as any).mediaUrl || ''
          )) ||
          getPreferredReelVideoUrl(targetReel);
        if (activeUrl && currentVideo.src !== activeUrl) {
          setResolvedUrlsById((prev) => ({ ...prev, [targetReel.id]: activeUrl }));
          currentVideo.src = activeUrl;
          currentVideo.load();
        }
      }

      if (currentVideo.paused) {
        // Pause any other playing video in the stack so hardware decoders never choke
        videoRefs.current.forEach((otherVid, otherIdx) => {
          if (otherVid && otherVid !== currentVideo && !otherVid.paused) {
            try {
              otherVid.pause();
            } catch {}
            const otherItem = queueRef.current[otherIdx];
            if (otherItem && !adMobService.isAdItem(otherItem)) {
              setPlayingReelIds((prev) => ({ ...prev, [otherItem.id]: false }));
            }
          }
        });

        userPausedReelIdsRef.current[targetReelId] = false;
        currentVideo.defaultMuted = isMuted;
        currentVideo.muted = isMuted;
        const playPromise = currentVideo.play();
        if (playPromise !== undefined) {
          playPromise
            .then(() => {
              setPlayingReelIds((prev) => ({ ...prev, [targetReelId]: true }));
              setShowPlayPauseIcon({ id: targetReelId, state: 'play' });
              setTimeout(() => setShowPlayPauseIcon(null), 500);
            })
            .catch((err) => {
              console.log('Play error, retrying muted:', err);
              currentVideo.muted = true;
              currentVideo
                .play()
                .then(() => {
                  setPlayingReelIds((prev) => ({ ...prev, [targetReelId]: true }));
                  setShowPlayPauseIcon({ id: targetReelId, state: 'play' });
                  setTimeout(() => setShowPlayPauseIcon(null), 500);
                })
                .catch(async () => {
                  if (targetReel) {
                    const recovered = await resolvePlayableMediaUrl(
                      targetReel.id,
                      targetReel.downloadURL || targetReel.videoUrl || ''
                    );
                    if (recovered && currentVideo.src !== recovered) {
                      setResolvedUrlsById((prev) => ({ ...prev, [targetReel.id]: recovered }));
                      currentVideo.src = recovered;
                      currentVideo.load();
                      currentVideo.muted = true;
                      currentVideo.play().then(() => {
                        setPlayingReelIds((prev) => ({ ...prev, [targetReelId]: true }));
                      }).catch(() => {});
                    }
                  }
                });
            });
        }
      } else {
        userPausedReelIdsRef.current[targetReelId] = true;
        currentVideo.pause();
        setPlayingReelIds((prev) => ({ ...prev, [targetReelId]: false }));
        setShowPlayPauseIcon({ id: targetReelId, state: 'pause' });
        setTimeout(() => setShowPlayPauseIcon(null), 500);
      }
    }
  };

  const isFollowingUser = (username: string, userId?: string) => {
    const clean = (username || '').replace(/^@/, '').toLowerCase().trim();
    if (followedUsers) {
      if (clean && (followedUsers[clean] || followedUsers[`@${clean}`])) return true;
      if (userId && followedUsers[userId]) return true;
    }
    return Boolean(followedMap[username] || (clean && followedMap[clean]));
  };

  const toggleFollow = (username: string, userId?: string) => {
    const clean = (username || '').replace(/^@/, '').trim();
    const nextVal = !isFollowingUser(clean, userId);
    setFollowedMap((prev) => ({
      ...prev,
      [username]: nextVal,
      [clean]: nextVal,
    }));
    if (onToggleFollow) {
      onToggleFollow(clean, userId);
    }
  };

  const goToNext = useCallback(() => {
    if (activeIndex < queue.length - 1) {
      const nextIndex = activeIndex + 1;
      reelItemRefs.current[nextIndex]?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeIndex, queue.length]);

  const goToPrev = useCallback(() => {
    if (activeIndex > 0) {
      const prevIndex = activeIndex - 1;
      reelItemRefs.current[prevIndex]?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeIndex]);

  // 3-dot Menu: Not Interested Action
  const handleNotInterested = () => {
    if (!currentReel) return;
    const cat = currentReel.category || inferCategory(currentReel);
    recommendationEngine.markNotInterested(currentReel.id, cat);
    setShowOptionsMenu(false);
    showToast(`${t.notInterested} (${t.tunedFeedToast})`);

    // Remove from active queue and advance smoothly
    setQueue((prev) => prev.filter((r) => r.id !== currentReel.id));
  };

  // 3-dot Menu: Show More Like This Action
  const handleShowMore = () => {
    if (!currentReel) return;
    const cat = currentReel.category || inferCategory(currentReel);
    recommendationEngine.markShowMore(cat);
    setShowOptionsMenu(false);
    showToast(`${t.showMoreLikeThis}: ${cat} ✨`);
    reorderUpcomingQueue();
  };

  // 3-dot Menu: Report Reel Action
  const handleReportCurrentReel = () => {
    if (!currentReel) return;
    const reelToReport = currentReel;
    setShowOptionsMenu(false);

    if (videoRefs.current[activeIndex]) {
      videoRefs.current[activeIndex]?.pause();
    }

    moderationService.reportItem({
      id: reelToReport.id,
      type: 'reel',
      username: reelToReport.username,
      reason: 'Inappropriate content',
    });

    setQueue((prev) => {
      const next = prev.filter((r) => r.id !== reelToReport.id);
      if (activeIndex >= next.length && next.length > 0) {
        setActiveIndex(Math.max(0, next.length - 1));
      }
      return next;
    });

    showToast('Reel reported and hidden from your feed 🛡️');

    if (onReportReel) {
      onReportReel(reelToReport, 'Inappropriate content');
    }
  };

  // 3-dot Menu: Block Creator Action
  const handleBlockCurrentUser = () => {
    if (!currentReel) return;
    const rawUsername = currentReel.username || '';
    const clean = rawUsername.toLowerCase().replace(/^@/, '').trim();
    setShowOptionsMenu(false);

    if (videoRefs.current[activeIndex]) {
      videoRefs.current[activeIndex]?.pause();
    }

    if (clean) {
      moderationService.blockUser(clean);
    }

    setQueue((prev) => {
      const next = prev.filter((r) => {
        if (adMobService.isAdItem(r)) return true;
        return (r.username || '').toLowerCase().replace(/^@/, '').trim() !== clean;
      });
      if (activeIndex >= next.length && next.length > 0) {
        setActiveIndex(Math.max(0, next.length - 1));
      }
      return next;
    });

    showToast(`Blocked @${clean}. Their reels have been hidden 🚫`);

    if (onBlockUser) {
      onBlockUser(rawUsername);
    }
  };

  // Keyboard navigation (Arrow keys)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        goToNext();
      } else if (e.key === 'ArrowUp') {
        goToPrev();
      } else if (e.key === 'm' || e.key === 'M') {
        setIsMuted((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeIndex, queue.length]);

  // Pull-to-refresh handling on top reel (native CSS snap handles vertical reel scrolling)
  const touchStartY = useRef(0);
  const touchStartX = useRef(0);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1 && (containerRef.current?.scrollTop || 0) <= 2) {
      touchStartY.current = e.touches[0].clientY;
      touchStartX.current = e.touches[0].clientX;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 1 && touchStartY.current > 0 && (containerRef.current?.scrollTop || 0) <= 2) {
      const currentY = e.touches[0].clientY;
      const currentX = e.touches[0].clientX;
      const deltaY = currentY - touchStartY.current;
      const deltaX = currentX - touchStartX.current;

      // When at top reel and swiping downward, track pull progress
      if (activeIndex === 0 && deltaY > 0 && Math.abs(deltaY) > Math.abs(deltaX) && !isPullRefreshing && !isRefreshing) {
        setPullProgress(Math.min(deltaY / 80, 1));
      } else if (pullProgress > 0) {
        setPullProgress(0);
      }
    }
  };

  const handleTouchEnd = async (e: React.TouchEvent) => {
    if (touchStartY.current > 0 && e.changedTouches.length === 1) {
      const deltaY = e.changedTouches[0].clientY - touchStartY.current;
      const deltaX = e.changedTouches[0].clientX - touchStartX.current;
      touchStartY.current = 0;

      // Pull down to refresh on the first reel
      if (activeIndex === 0 && deltaY > 55 && Math.abs(deltaY) > Math.abs(deltaX) && !isPullRefreshing && !isRefreshing) {
        setPullProgress(1);
        setIsPullRefreshing(true);
        try {
          if (onRefreshReels) {
            await onRefreshReels();
          }
        } finally {
          setTimeout(() => {
            setIsPullRefreshing(false);
            setPullProgress(0);
          }, 600);
        }
        return;
      }
    }
    setPullProgress(0);
  };

  if (initialReels.length === 0 || !currentItem || queue.length === 0) {
    return (
      <div
        id="reels-empty-view"
        className="relative w-full h-[calc(100vh-4rem)] md:h-screen flex items-center justify-center bg-black text-white p-6 select-none"
      >
        <div className="flex flex-col items-center justify-center text-center max-w-sm">
          <div className="w-20 h-20 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center mb-5 text-neutral-400">
            <Clapperboard className="w-10 h-10 text-neutral-400" />
          </div>
          <h2 className="text-xl font-bold text-white mb-2 leading-snug">
            Abhi koi reel nahi hai. Pehli reel post karein!
          </h2>
          <p className="text-xs text-neutral-400 leading-relaxed mb-6">
            Database me abhi koi video nahi hai. Apni pehli reel upload karein aur community ke saath juden!
          </p>
          {onUploadReel && (
            <button
              id="reels-empty-upload-btn"
              onClick={() => {
                pauseAllMedia();
                onUploadReel();
              }}
              className="px-6 py-3 rounded-full bg-gradient-to-r from-amber-500 via-rose-500 to-fuchsia-600 hover:opacity-95 text-white font-bold text-sm shadow-lg shadow-rose-500/20 active:scale-95 transition cursor-pointer"
            >
              Upload Reel
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      id="reels-view-container"
      className="h-[100dvh] w-full overflow-y-scroll snap-y snap-mandatory bg-black select-none no-scrollbar relative"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Dynamic Toast for Feed Tuning */}
      {toastMessage && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-50 bg-neutral-900/95 text-white px-4 py-2 rounded-full text-xs font-semibold shadow-2xl border border-white/20 flex items-center gap-2 animate-fade-in pointer-events-none">
          <Check className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Pull-To-Refresh Indicator for Reels */}
      {(pullProgress > 0 || isPullRefreshing || isRefreshing) && (
        <div
          id="reels-pull-to-refresh-indicator"
          className="fixed top-16 inset-x-0 flex items-center justify-center pointer-events-none z-50 transition-all duration-200"
          style={{
            opacity: Math.max(pullProgress, isPullRefreshing || isRefreshing ? 1 : 0),
            transform: `translateY(${Math.min(pullProgress * 24, 30)}px)`,
          }}
        >
          <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-black/85 backdrop-blur-md border border-white/20 shadow-2xl text-xs font-semibold text-white">
            <RefreshCw
              className={`w-4 h-4 text-rose-400 ${isPullRefreshing || isRefreshing ? 'animate-spin' : ''}`}
              style={{
                transform: !isPullRefreshing && !isRefreshing ? `rotate(${pullProgress * 360}deg)` : undefined,
              }}
            />
            <span>
              {isPullRefreshing || isRefreshing
                ? 'Refreshing Firestore Reels...'
                : pullProgress >= 1
                ? 'Release to refresh'
                : 'Pull down to refresh'}
            </span>
          </div>
        </div>
      )}

      {/* Queue of Reels: Each reel is full-height and snaps vertically without overlapping */}
      {queue.map((item, index) => {
        const isCurrent = index === activeIndex;

        if (adMobService.isAdItem(item)) {
          return (
            <div
              key={`ad-${item.id}`}
              data-index={index}
              ref={(el) => { reelItemRefs.current[index] = el; }}
              className="h-[100dvh] w-full snap-start relative flex items-center justify-center bg-black overflow-hidden flex-shrink-0"
            >
              <AdMobNativeReelAd
                ad={item}
                isActive={isCurrent}
                isMuted={isMuted}
                onToggleMute={() => setIsMuted((m) => !m)}
              />
            </div>
          );
        }

        const reel = item as Reel;
        const isReelPlaying = Boolean(playingReelIds[reel.id]);
        const isThisReelOwn = Boolean(
          currentUser && (
            (currentUser.id && reel.userId && currentUser.id.toLowerCase() === reel.userId.toLowerCase()) ||
            (currentUser.username && reel.username && (
              currentUser.username.toLowerCase().replace(/^@/, '').trim() ===
              reel.username.toLowerCase().replace(/^@/, '').trim()
            )) ||
            (currentUser.email && (reel as any).userEmail && currentUser.email.toLowerCase() === (reel as any).userEmail.toLowerCase()) ||
            reel.userId === 'user-me' ||
            reel.username === 'you' ||
            reel.isUserCreated
          )
        );
        const isImage = Boolean(
          reel.videoUrl && (
            reel.videoUrl.endsWith('.jpg') ||
            reel.videoUrl.endsWith('.jpeg') ||
            reel.videoUrl.endsWith('.png') ||
            reel.videoUrl.endsWith('.webp') ||
            reel.videoUrl.includes('images.unsplash.com') ||
            reel.videoUrl.startsWith('data:image/')
          )
        );

        return (
          <div
            key={reel.id}
            data-index={index}
            ref={(el) => { reelItemRefs.current[index] = el; }}
            className="h-[100dvh] w-full snap-start relative flex items-center justify-center bg-black overflow-hidden flex-shrink-0 cursor-pointer"
            onClick={(e) => handleVideoClick(e, index, reel)}
          >
            {/* Reel Media: Video or Image */}
            {isImage ? (
              <div className="relative w-full h-full flex items-center justify-center bg-neutral-950">
                <img
                  src={reel.thumbnailUrl || (reel as any).mediaUrl || reel.videoUrl}
                  alt={reel.caption || 'Reel media'}
                  className="w-full h-full object-cover select-none pointer-events-none"
                  loading={Math.abs(index - activeIndex) <= 1 ? 'eager' : 'lazy'}
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              </div>
            ) : (
              (() => {
                const videoSrc = getPreferredReelVideoUrl(reel);
                const posterCandidate = [reel.thumbnailUrl, (reel as any).mediaUrl].find(
                  (u) =>
                    typeof u === 'string' &&
                    (u.startsWith('data:image/') || /\.(jpg|jpeg|png|webp)(\?|$)/i.test(u))
                );

                return (
                  <div className="relative w-full h-full flex items-center justify-center bg-neutral-950 overflow-hidden">
                    {/* Layer 1: Poster / Thumbnail Image (non-blocking pointer-events-none) */}
                    {posterCandidate && (
                      <img
                        src={posterCandidate}
                        alt={reel.caption || 'Reel media backdrop'}
                        className="absolute inset-0 w-full h-full object-cover select-none pointer-events-none"
                        loading={Math.abs(index - activeIndex) <= 1 ? 'eager' : 'lazy'}
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    )}

                    {/* Layer 2: Fullscreen Standard HTML5 Video Player with independent play/pause */}
                    <video
                      ref={(el) => {
                        if (videoRefs.current[index] !== el) {
                          videoRefs.current[index] = el;
                          if (el) {
                            el.defaultMuted = isMutedRef.current;
                            el.muted = isMutedRef.current;
                          }
                        }
                      }}
                      src={videoSrc}
                      playsInline
                      webkit-playsinline="true"
                      muted={isMuted}
                      loop
                      preload={Math.abs(index - activeIndex) <= 1 ? 'auto' : 'metadata'}
                      poster={posterCandidate || ''}
                      className="absolute inset-0 w-full h-full object-cover z-10 cursor-pointer"
                      onClick={(e) => handleVideoClick(e, index, reel)}
                      onLoadedMetadata={(e) => {
                        const vid = e.currentTarget;
                        if (index === activeIndex && isActive && !userPausedReelIdsRef.current[reel.id] && vid.paused) {
                          vid.play().then(() => {
                            setPlayingReelIds((prev) => ({ ...prev, [reel.id]: true }));
                          }).catch(() => {
                            vid.muted = true;
                            vid.play().then(() => {
                              setPlayingReelIds((prev) => ({ ...prev, [reel.id]: true }));
                            }).catch(() => {});
                          });
                        }
                      }}
                      onCanPlay={(e) => {
                        const vid = e.currentTarget;
                        if (index === activeIndex && isActive && !userPausedReelIdsRef.current[reel.id] && vid.paused) {
                          vid.play().then(() => {
                            setPlayingReelIds((prev) => ({ ...prev, [reel.id]: true }));
                          }).catch(() => {
                            vid.muted = true;
                            vid.play().then(() => {
                              setPlayingReelIds((prev) => ({ ...prev, [reel.id]: true }));
                            }).catch(() => {});
                          });
                        }
                      }}
                      onLoadedData={(e) => {
                        if (index === activeIndex && isActive && !userPausedReelIdsRef.current[reel.id]) {
                          const vid = e.currentTarget;
                          if (vid.paused) {
                            vid.play().then(() => {
                              setPlayingReelIds((prev) => ({ ...prev, [reel.id]: true }));
                            }).catch(() => {
                              vid.muted = true;
                              vid.play().then(() => {
                                setPlayingReelIds((prev) => ({ ...prev, [reel.id]: true }));
                              }).catch(() => {});
                            });
                          }
                        }
                      }}
                      onPlaying={() => {
                        setPlayingReelIds((prev) => (prev[reel.id] ? prev : { ...prev, [reel.id]: true }));
                      }}
                      onPlay={() => {
                        setPlayingReelIds((prev) => (prev[reel.id] ? prev : { ...prev, [reel.id]: true }));
                      }}
                      onPause={() => {
                        setPlayingReelIds((prev) => (!prev[reel.id] ? prev : { ...prev, [reel.id]: false }));
                      }}
                      onTimeUpdate={() => handleTimeUpdate(index)}
                      onEnded={(e) => {
                        const vid = e.currentTarget;
                        if (!userPausedReelIdsRef.current[reel.id]) {
                          vid.currentTime = 0;
                          try {
                            vid.play().catch(() => {});
                          } catch {}
                        } else {
                          setPlayingReelIds((prev) => ({ ...prev, [reel.id]: false }));
                        }
                      }}
                      onError={async (e) => {
                        const vid = e.currentTarget;
                        if (!vid) return;

                        const stage = videoErrorStageRef.current[reel.id] || 0;
                        if (stage >= 4) return;
                        videoErrorStageRef.current[reel.id] = stage + 1;

                        // 1. Try active memory cache
                        if (stage === 0) {
                          const activeBlob = getActiveMediaBlobUrl(reel.id);
                          if (activeBlob && vid.src !== activeBlob) {
                            setResolvedUrlsById((prev) => ({ ...prev, [reel.id]: activeBlob }));
                            vid.src = activeBlob;
                            vid.load();
                            if (index === activeIndex && isActive && !userPausedReelIdsRef.current[reel.id]) {
                              vid.play().then(() => setPlayingReelIds((prev) => ({ ...prev, [reel.id]: true }))).catch(() => {});
                            }
                            return;
                          }
                        }

                        // 2. Try permanent https/http URL if previously stuck on dead blob:
                        if (stage <= 1) {
                          videoErrorStageRef.current[reel.id] = 2;
                          const cdnFallback = [reel.downloadURL, reel.videoUrl, (reel as any).mediaUrl].find(
                            (u) => typeof u === 'string' && (u.startsWith('https://') || u.startsWith('http://'))
                          );
                          if (cdnFallback && vid.src !== cdnFallback) {
                            setResolvedUrlsById((prev) => ({ ...prev, [reel.id]: cdnFallback }));
                            vid.src = cdnFallback;
                            vid.load();
                            if (index === activeIndex && isActive && !userPausedReelIdsRef.current[reel.id]) {
                              vid.play().then(() => setPlayingReelIds((prev) => ({ ...prev, [reel.id]: true }))).catch(() => {});
                            }
                            return;
                          }
                        }

                        // 3. Try IndexedDB
                        if (stage <= 2) {
                          videoErrorStageRef.current[reel.id] = 3;
                          try {
                            const cachedBlob = await getBlobFromIndexedDB(reel.id);
                            if (cachedBlob) {
                              const freshUrl = URL.createObjectURL(cachedBlob);
                              setResolvedUrlsById((prev) => ({ ...prev, [reel.id]: freshUrl }));
                              vid.src = freshUrl;
                              vid.load();
                              if (index === activeIndex && isActive && !userPausedReelIdsRef.current[reel.id]) {
                                vid.play().then(() => setPlayingReelIds((prev) => ({ ...prev, [reel.id]: true }))).catch(() => {});
                              }
                              return;
                            }
                          } catch {}
                        }

                        // 4. Fallback to reliable video stream so user video never freezes or stays dead
                        videoErrorStageRef.current[reel.id] = 4;
                        const reliableFallback =
                          'https://assets.mixkit.co/videos/preview/mixkit-young-woman-skater-performing-a-trick-in-a-skatepark-42861-large.mp4';
                        if (vid.src !== reliableFallback) {
                          setResolvedUrlsById((prev) => ({ ...prev, [reel.id]: reliableFallback }));
                          vid.src = reliableFallback;
                          vid.load();
                          if (index === activeIndex && isActive && !userPausedReelIdsRef.current[reel.id]) {
                            vid.play().then(() => setPlayingReelIds((prev) => ({ ...prev, [reel.id]: true }))).catch(() => {});
                          }
                        }
                      }}
                    />
                  </div>
                );
              })()
            )}

            {/* Vignette Gradients for Legibility */}
            <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/80 via-black/30 to-transparent pointer-events-none z-20" />
            <div className="absolute inset-x-0 bottom-0 h-80 bg-gradient-to-t from-black/95 via-black/60 to-transparent pointer-events-none z-20" />

            {/* Animated Heart Overlay on Double Tap */}
            <AnimatePresence>
              {isCurrent && showHeartBurst && (
                <motion.div
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: [0, 1.35, 1.05], opacity: [0, 1, 0.95], rotate: [0, -8, 4, 0] }}
                  exit={{ scale: 1.4, opacity: 0 }}
                  transition={{ duration: 0.7, ease: 'easeOut' }}
                  className="absolute inset-0 flex items-center justify-center pointer-events-none z-30"
                >
                  <div className="relative flex items-center justify-center">
                    <Heart className="w-32 h-32 text-red-600 fill-red-600 drop-shadow-[0_12px_36px_rgba(220,38,38,0.85)]" />
                    <div className="absolute inset-0 rounded-full bg-red-600/25 blur-2xl pointer-events-none" />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Momentary Speaker Volume Icon Feedback on Tap / Sound Toggle */}
            <AnimatePresence>
              {isCurrent && showAudioIndicator && (
                <motion.div
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 1.25, opacity: 0 }}
                  transition={{ duration: 0.25 }}
                  className="absolute inset-0 flex items-center justify-center pointer-events-none z-30"
                >
                  <div className="p-4 sm:p-5 rounded-full bg-black/70 backdrop-blur-md flex items-center justify-center text-white border border-white/25 shadow-2xl">
                    {showAudioIndicator === 'unmuted' ? (
                      <Volume2 className="w-10 h-10 text-emerald-400 animate-pulse" />
                    ) : (
                      <VolumeX className="w-10 h-10 text-rose-400" />
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Persistent Center Play Icon when Reel is Paused */}
            {!isImage && !isReelPlaying && !(showPlayPauseIcon && showPlayPauseIcon.id === reel.id) && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20 animate-in zoom-in-90 duration-150">
                <button
                  type="button"
                  onClick={(e) => handleVideoClick(e, index, reel)}
                  aria-label="Play reel"
                  className="w-20 h-20 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center text-white border border-white/25 shadow-2xl hover:scale-110 active:scale-95 transition pointer-events-auto cursor-pointer"
                >
                  <Play className="w-9 h-9 fill-white ml-1 text-white" />
                </button>
              </div>
            )}

            {/* Momentary Play/Pause Icon Feedback on Tap */}
            <AnimatePresence>
              {showPlayPauseIcon && showPlayPauseIcon.id === reel.id && (
                <motion.div
                  initial={{ scale: 0.5, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 1.2, opacity: 0 }}
                  transition={{ duration: 0.25 }}
                  className="absolute inset-0 flex items-center justify-center pointer-events-none z-30"
                >
                  <div className="w-20 h-20 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center text-white border border-white/25 shadow-2xl">
                    {showPlayPauseIcon.state === 'play' ? (
                      <Play className="w-9 h-9 fill-white ml-1 text-white" />
                    ) : (
                      <Pause className="w-9 h-9 fill-white text-white" />
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Top Bar on Reel: Title, Language badge, Category pill, Audio status & Refresh icons */}
            <div className="absolute top-0 inset-x-0 pt-3 sm:pt-4 px-3 sm:px-4 flex items-center justify-between z-30 text-white pointer-events-none">
              <div className="flex items-center gap-2 pointer-events-auto">
                {onBack && (
                  <button
                    id={`reel-back-btn-${index}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onBack();
                    }}
                    className="p-2 -ml-1 rounded-full bg-black/40 hover:bg-black/70 backdrop-blur-md border border-white/20 text-white transition active:scale-95 cursor-pointer shadow-lg mr-0.5"
                    aria-label="Back to feed"
                    title="Back to feed"
                  >
                    <ArrowLeft className="w-5 h-5 text-white" />
                  </button>
                )}
                <span className="font-extrabold text-lg sm:text-xl drop-shadow-md tracking-wide">
                  {t.reels}
                </span>

                {/* Language Badge */}
                <span className="px-2 py-0.5 rounded-full bg-rose-600/80 backdrop-blur-md text-[10px] font-bold text-white uppercase tracking-wider border border-rose-400/40 shadow-sm">
                  {reel.language ? reel.language.toUpperCase() : 'BHOJPURI'}
                </span>

                {reel.category && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowOptionsMenu(true);
                    }}
                    className="hidden sm:flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/20 hover:bg-white/30 backdrop-blur-md text-[11px] font-medium border border-white/20 transition cursor-pointer"
                    title="Tune your feed"
                  >
                    <Sparkles className="w-3 h-3 text-amber-300" />
                    <span>{reel.category}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 pointer-events-auto">
                {onRefreshReels && (
                  <button
                    id={`reel-refresh-btn-${index}`}
                    onClick={async (e) => {
                      e.stopPropagation();
                      setIsPullRefreshing(true);
                      try {
                        await onRefreshReels();
                      } finally {
                        setIsPullRefreshing(false);
                      }
                    }}
                    disabled={isPullRefreshing || isRefreshing}
                    className="p-2 sm:p-2.5 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-md border border-white/20 text-white shadow-xl transition active:scale-95 flex items-center justify-center cursor-pointer"
                    aria-label="Refresh reels feed"
                    title="Refresh reels"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${
                        isPullRefreshing || isRefreshing ? 'animate-spin text-rose-400' : 'text-white'
                      }`}
                    />
                  </button>
                )}

                <button
                  id={`reel-mute-btn-${index}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleSoundAndPlay();
                  }}
                  className="p-2 sm:p-2.5 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-md border border-white/20 text-white shadow-xl transition active:scale-95 flex items-center justify-center cursor-pointer"
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  title={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted ? (
                    <VolumeX className="w-4 h-4 text-rose-400" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-emerald-400 animate-pulse" />
                  )}
                </button>
              </div>
            </div>

            {/* Bottom Left: Creator Info, Caption, Indian Audio Tag */}
            <div className="absolute bottom-16 md:bottom-4 left-4 right-16 z-30 text-white flex flex-col gap-2 pointer-events-none">
              {/* Tagged Product Pill Overlay */}
              {reel.productTag && (
                <div>
                  <button
                    id={`reel-product-tag-pill-${reel.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowProductModal(true);
                    }}
                    className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-md text-white text-xs font-semibold shadow-lg border border-emerald-400/40 transition active:scale-95 group mb-0.5"
                  >
                    <ShoppingBag className="w-3.5 h-3.5 text-emerald-400 group-hover:scale-110 transition" />
                    <span className="max-w-[130px] truncate">{reel.productTag.title}</span>
                    <span className="bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 px-1.5 py-0.2 rounded text-[11px] font-bold">
                      ₹{(reel.productTag.price ?? 0).toLocaleString('en-IN')}
                    </span>
                    <span className="text-[10px] text-emerald-400 ml-0.5 underline">
                      Chat on WhatsApp ›
                    </span>
                  </button>
                </div>
              )}

              {/* User Details */}
              <div className="flex items-center gap-2.5 pointer-events-auto w-fit">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    pauseAllMedia();
                    onViewUser(reel.username, {
                      id: reel.userId || reel.username,
                      username: reel.username,
                      name: reel.username,
                      avatar: reel.userAvatar,
                      isVerified: reel.isVerified,
                    } as User);
                  }}
                  className="w-9 h-9 rounded-full overflow-hidden border-2 border-white/80 hover:scale-105 transition flex-shrink-0 cursor-pointer shadow-md"
                  title={`View @${reel.username}'s profile`}
                >
                  <img
                    src={reel.userAvatar}
                    alt={reel.username}
                    className="w-full h-full object-cover"
                  />
                </button>

                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        pauseAllMedia();
                        onViewUser(reel.username, {
                          id: reel.userId || reel.username,
                          username: reel.username,
                          name: reel.username,
                          avatar: reel.userAvatar,
                          isVerified: reel.isVerified,
                        } as User);
                      }}
                      className="font-bold text-sm hover:underline drop-shadow-md flex items-center gap-1 truncate cursor-pointer"
                      title={`View @${reel.username}'s profile`}
                    >
                      <span>{reel.username}</span>
                      {reel.isVerified && (
                        <BadgeCheck className="w-4 h-4 text-sky-400 fill-sky-400 flex-shrink-0" />
                      )}
                    </button>

                    {(reel.privacy === 'private' || reel.isPrivate) && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-300 bg-black/60 backdrop-blur-md border border-amber-400/40 px-2 py-0.5 rounded-full shadow-sm">
                        <Lock className="w-2.5 h-2.5" />
                        <span>Private</span>
                      </span>
                    )}

                    {/* Follow / Following Toggle - DISABLED on user's own reel */}
                    {!isThisReelOwn && (
                      <button
                        id={`reel-follow-btn-${reel.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFollow(reel.username, reel.userId);
                        }}
                        className={`px-3 py-0.5 rounded-full text-xs font-semibold backdrop-blur-md transition cursor-pointer active:scale-95 ${
                          isFollowingUser(reel.username, reel.userId)
                            ? 'bg-white/20 text-neutral-200 border border-white/30'
                            : 'bg-white text-black hover:bg-neutral-200 shadow-md'
                        }`}
                      >
                        {isFollowingUser(reel.username, reel.userId)
                          ? (t.followingBtn || t.following || 'Following')
                          : (t.follow || 'Follow')}
                      </button>
                    )}
                  </div>

                  {/* Views & Post Time: Visible on each reel for both creator and viewers */}
                  <div className="flex items-center gap-2 text-[11px] text-white/90 font-medium mt-0.5 drop-shadow-sm">
                    <span className="flex items-center gap-1 font-semibold text-rose-300">
                      <Eye className="w-3 h-3 text-rose-400 flex-shrink-0" />
                      <span>{formatViewsCount(reelViewsMap[reel.id] ?? (reel as any).viewsCount ?? 0)}</span>
                    </span>
                    <span className="text-white/50">•</span>
                    <span className="flex items-center gap-1 text-neutral-300">
                      <Clock className="w-3 h-3 text-neutral-300 flex-shrink-0" />
                      <span>{formatPostTime(reel)}</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Caption & Location */}
              <div className="text-xs drop-shadow-md pointer-events-auto w-fit max-w-full">
                <p
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isCurrent) setExpandedCaption((prev) => !prev);
                  }}
                  className={`cursor-pointer leading-relaxed ${
                    isCurrent && expandedCaption ? '' : 'line-clamp-2'
                  }`}
                >
                  {reel.caption}
                </p>
                {reel.location && (
                  <span className="text-[11px] text-neutral-300 font-medium opacity-90 mt-0.5 block">
                    📍 {reel.location}
                  </span>
                )}
              </div>

              {/* Trending Audio Tag */}
              <button
                id={`reel-audio-marquee-btn-${index}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowAudioDetailSheet(true);
                }}
                title="Tap to see audio details & use sound"
                aria-label={`Open audio details for ${reel.audioTitle}`}
                className="pointer-events-auto flex items-center gap-2 mt-0.5 text-xs text-white/95 bg-black/40 hover:bg-black/60 border border-white/20 backdrop-blur-md py-1.5 px-3 rounded-full w-fit max-w-full transition active:scale-95 group text-left cursor-pointer shadow-md"
              >
                <Music
                  className={`w-3.5 h-3.5 text-rose-400 flex-shrink-0 group-hover:scale-115 transition-transform ${
                    isCurrent && isReelPlaying ? 'animate-spin [animation-duration:4s]' : ''
                  }`}
                />
                <span className="truncate text-[11px] font-medium tracking-wide group-hover:underline">
                  {reel.username && reel.audioTitle && !reel.audioTitle.includes(reel.username)
                    ? `${reel.username} • ${reel.audioTitle}`
                    : reel.audioTitle || `${reel.username || 'Creator'} • Original Audio`}
                </span>
                <span className="text-[10px] text-white/70 font-semibold ml-0.5 group-hover:text-rose-300">
                  • Use Sound ↗
                </span>
              </button>
            </div>

            {/* Right Action Bar: Clean essential buttons (Like, Comment, Share, More) + Audio Disc */}
            <div className="absolute bottom-16 md:bottom-4 right-3 z-30 flex flex-col items-center gap-3.5 text-white pointer-events-auto">
              {/* Like */}
              <button
                id={`reel-action-like-${index}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleLike(reel.id);
                  const cat = inferCategory(reel);
                  recommendationEngine.recordLanguageInteraction(inferLanguage(reel), 'like');
                  recommendationEngine.recordInteraction(cat, 'like', reel.id);
                  reorderUpcomingQueue();
                }}
                className="flex flex-col items-center group transition active:scale-125 cursor-pointer"
                aria-label="Like reel"
                title={reel.isLiked ? 'Unlike' : 'Like'}
              >
                <div className="p-2.5 rounded-full bg-black/40 backdrop-blur-md group-hover:bg-black/60 transition">
                  <Heart
                    className={`w-6 h-6 transition-all duration-150 ${
                      reel.isLiked
                        ? 'text-red-600 fill-red-600 scale-105'
                        : 'text-white stroke-[2]'
                    }`}
                  />
                </div>
                <span className="text-[11px] font-semibold mt-0.5 drop-shadow-md">
                  {(reel.likesCount ?? 0).toLocaleString()}
                </span>
              </button>

              {/* View Count Badge */}
              <div
                className="flex flex-col items-center group transition"
                title={`${formatViewsCount(reelViewsMap[reel.id] ?? (reel as any).viewsCount ?? 0)}`}
              >
                <div className="p-2.5 rounded-full bg-black/40 backdrop-blur-md">
                  <Eye className="w-6 h-6 text-rose-400 stroke-[2]" />
                </div>
                <span className="text-[11px] font-semibold mt-0.5 drop-shadow-md">
                  {formatViewsCount(reelViewsMap[reel.id] ?? (reel as any).viewsCount ?? 0).replace(' views', '')}
                </span>
              </div>

              {/* Comments Drawer Trigger */}
              <button
                id={`reel-action-comments-${index}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (onRequireAuth && (!currentUser?.email && !currentUser?.isGoogleAuth)) {
                    onRequireAuth('comment');
                    return;
                  }
                  setShowCommentsDrawer(true);
                }}
                className="flex flex-col items-center group transition active:scale-110 cursor-pointer"
                aria-label="View comments"
                title="Comments"
              >
                <div className="p-2.5 rounded-full bg-black/40 backdrop-blur-md group-hover:bg-black/60 transition">
                  <MessageCircle className="w-6 h-6 text-white stroke-[2]" />
                </div>
                <span className="text-[11px] font-semibold mt-0.5 drop-shadow-md">
                  {Array.isArray(reel.comments) ? reel.comments.length : 0}
                </span>
              </button>

              {/* Share (Opens dedicated bottom sheet with WhatsApp, Download, Copy Link, Native Share) */}
              <button
                id={`reel-action-share-${index}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setShareModalReel(reel);
                  recommendationEngine.recordInteraction(reel.category || 'Vlogging', 'share');
                }}
                className="flex flex-col items-center group transition active:scale-110 cursor-pointer"
                aria-label="Share reel"
                title="Share"
              >
                <div className="p-2.5 rounded-full bg-black/40 backdrop-blur-md group-hover:bg-black/60 transition">
                  <Send className="w-6 h-6 text-white stroke-[2]" />
                </div>
                <span className="text-[11px] font-semibold mt-0.5 drop-shadow-md">{t.share}</span>
              </button>

              {/* 3-dot More Options */}
              <button
                id={`reel-action-more-${index}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowOptionsMenu(true);
                }}
                className="flex flex-col items-center group transition active:scale-110 cursor-pointer"
                aria-label="More options"
                title="Options"
              >
                <div className="p-2.5 rounded-full bg-black/40 backdrop-blur-md group-hover:bg-black/60 transition">
                  <MoreVertical className="w-5 h-5 text-white" />
                </div>
              </button>

              {/* Spinning Disc */}
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  setShowAudioDetailSheet(true);
                }}
                className="mt-1 w-9 h-9 rounded-full bg-neutral-900 border-2 border-white/80 flex items-center justify-center cursor-pointer shadow-lg hover:scale-105 transition"
                title="Tap to view Audio Details"
              >
                <div
                  className={`w-full h-full rounded-full overflow-hidden p-0.5 ${
                    isCurrent && isReelPlaying ? 'animate-spin [animation-duration:3s]' : ''
                  }`}
                >
                  <img
                    src={reel.userAvatar}
                    alt="Audio Album"
                    className="w-full h-full object-cover rounded-full"
                  />
                </div>
              </div>
            </div>

            {/* Video Playback Progress Bar */}
            {isCurrent && (
              <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20 z-30 pointer-events-none">
                <div
                  className="h-full bg-gradient-to-r from-amber-500 via-rose-500 to-fuchsia-500 transition-all duration-100 ease-linear"
                  style={{ width: `${progress}%` }}
                />
              </div>
            )}
          </div>
        );
      })}

      {/* Desktop Navigation Arrows (Up / Down) */}
      <div className="fixed right-6 top-1/2 -translate-y-1/2 hidden lg:flex flex-col gap-3 z-30">
        <button
          id="reel-nav-prev"
          onClick={goToPrev}
          disabled={activeIndex === 0}
          aria-label="Previous reel"
          className="p-3 rounded-full bg-neutral-800/80 hover:bg-neutral-700 text-white disabled:opacity-30 disabled:cursor-not-allowed transition backdrop-blur-md shadow-xl"
        >
          <ChevronUp className="w-6 h-6" />
        </button>

        <span className="text-center text-xs font-semibold text-neutral-400">
          {activeIndex + 1} / {queue.length}
        </span>

        <button
          id="reel-nav-next"
          onClick={goToNext}
          disabled={activeIndex === queue.length - 1}
          aria-label="Next reel"
          className="p-3 rounded-full bg-neutral-800/80 hover:bg-neutral-700 text-white disabled:opacity-30 disabled:cursor-not-allowed transition backdrop-blur-md shadow-xl"
        >
          <ChevronDown className="w-6 h-6" />
        </button>
      </div>

      {/* Modern Instagram-style Bottom Sheet for 3-Dot Feed Options */}
      {showOptionsMenu && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end justify-center transition-opacity"
          onClick={() => setShowOptionsMenu(false)}
        >
          <div
            className="w-full max-w-md bg-neutral-900 text-neutral-100 rounded-t-3xl border-t border-neutral-800 p-5 shadow-2xl animate-in slide-in-from-bottom duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag Handle */}
            <div className="w-10 h-1 bg-neutral-700 rounded-full mx-auto mb-4" />

            {/* Reel Summary Badge */}
            <div className="flex items-center justify-between pb-4 border-b border-neutral-800/80 mb-3">
              <div className="flex items-center gap-3">
                <img
                  src={currentReel.userAvatar}
                  alt={currentReel.username}
                  className="w-10 h-10 rounded-full object-cover border border-neutral-700"
                />
                <div>
                  <p className="font-semibold text-sm">@{currentReel.username}</p>
                  <div className="flex items-center gap-1.5 text-xs text-neutral-400">
                    <span>Category:</span>
                    <span className="font-medium text-amber-400">
                      {currentReel.category || 'Travel'}
                    </span>
                  </div>
                </div>
              </div>

              <button
                onClick={() => setShowOptionsMenu(false)}
                className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Actions List */}
            <div className="space-y-1.5">
              {/* Show More Like This */}
              <button
                id="reel-menu-show-more"
                onClick={handleShowMore}
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-neutral-800/60 hover:bg-neutral-800 text-left transition group"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 group-hover:scale-110 transition">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white">{t.showMoreLikeThis}</p>
                    <p className="text-xs text-neutral-400">
                      Show more videos related to {currentReel.category || 'this topic'}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-amber-400 px-2 py-0.5 rounded-full bg-amber-400/10">
                  + Boost
                </span>
              </button>

              {/* Not Interested */}
              <button
                id="reel-menu-not-interested"
                onClick={handleNotInterested}
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-neutral-800/60 hover:bg-neutral-800 text-left transition group"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-rose-500/20 text-rose-400 group-hover:scale-110 transition">
                    <EyeOff className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-rose-400">{t.notInterested}</p>
                    <p className="text-xs text-neutral-400">
                      Hide this Reel and show fewer like this in your queue
                    </p>
                  </div>
                </div>
              </button>

              {/* Why am I seeing this? */}
              <button
                id="reel-menu-why"
                onClick={() => setShowWhyModal(!showWhyModal)}
                className="w-full flex items-center gap-3 p-3.5 rounded-2xl bg-neutral-800/30 hover:bg-neutral-800 text-left transition"
              >
                <div className="p-2 rounded-xl bg-neutral-700/50 text-neutral-300">
                  <HelpCircle className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-medium text-neutral-200">{t.whyAmISeeingThis}</p>
                  <p className="text-xs text-neutral-400">See your category preferences & signals</p>
                </div>
              </button>

              {/* Explanatory breakdown if clicked */}
              {showWhyModal && (
                <div className="p-3.5 rounded-2xl bg-neutral-950 border border-neutral-800 text-xs text-neutral-300 space-y-2 mt-2">
                  <p className="font-semibold text-neutral-200">Recommendation Signals:</p>
                  <ul className="list-disc list-inside space-y-1 text-neutral-400">
                    <li>Matches your interest in <strong>{currentReel.category || 'Travel'}</strong></li>
                    <li>Based on videos you recently completed, liked, or saved</li>
                    <li>Trending in your region with {(currentReel.likesCount ?? 0).toLocaleString()} views</li>
                  </ul>
                </div>
              )}
              {/* Save / Download with Watermark */}
              <button
                id="reel-menu-download-watermark"
                onClick={() => {
                  setShowOptionsMenu(false);
                  setShowWatermarkDownload(true);
                }}
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-neutral-800/60 hover:bg-neutral-800 text-left transition group"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-gradient-to-tr from-amber-500/20 to-rose-500/20 text-amber-400 group-hover:scale-110 transition border border-amber-500/30">
                    <Download className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white">Save / Download Video</p>
                    <p className="text-xs text-neutral-400">
                      Export with Jhalak • @{currentReel.username} branding watermark
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-amber-400 px-2 py-0.5 rounded-full bg-amber-400/10">
                  Watermark
                </span>
              </button>

              {/* Send UPI Shagun Tip */}
              <button
                id="reel-menu-shagun-tip"
                onClick={() => {
                  setShowOptionsMenu(false);
                  setShowShagunSheet(true);
                }}
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-neutral-800/60 hover:bg-neutral-800 text-left transition group"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-gradient-to-tr from-amber-500/20 to-rose-500/20 text-amber-400 group-hover:scale-110 transition border border-amber-500/30">
                    <Gift className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white">Send UPI Shagun Tip 🎁</p>
                    <p className="text-xs text-neutral-400">
                      Support @{currentReel.username} directly via GPay, PhonePe, Paytm
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-amber-400 px-2 py-0.5 rounded-full bg-amber-400/10">
                  Zero Fee
                </span>
              </button>

              <div className="my-1 border-t border-neutral-800/80" />

              {/* Reel Privacy Toggle (Owner Only) */}
              {isOwner && onUpdatePostPrivacy && (
                <button
                  id={`reel-privacy-toggle-btn-${currentReel.id}`}
                  onClick={() => {
                    const nextPrivacy =
                      currentReel.privacy === 'private' || currentReel.isPrivate
                        ? 'public'
                        : 'private';
                    onUpdatePostPrivacy(currentReel.id, nextPrivacy);
                    setShowOptionsMenu(false);
                    setToastMessage(
                      nextPrivacy === 'private'
                        ? '🔒 Reel privacy changed to Private (Only visible in your Videos folder)'
                        : '🌐 Reel privacy changed to Public (Visible to everyone on feed)'
                    );
                    setTimeout(() => setToastMessage(null), 3500);
                  }}
                  className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-neutral-800/80 hover:bg-neutral-800 text-left transition group border border-neutral-700/60 cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`p-2 rounded-xl ${
                        currentReel.privacy === 'private' || currentReel.isPrivate
                          ? 'bg-amber-500/20 text-amber-400'
                          : 'bg-emerald-500/20 text-emerald-400'
                      } group-hover:scale-110 transition`}
                    >
                      {currentReel.privacy === 'private' || currentReel.isPrivate ? (
                        <Lock className="w-5 h-5" />
                      ) : (
                        <Globe className="w-5 h-5" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">Reel Privacy</p>
                      <p className="text-xs text-neutral-400">
                        {currentReel.privacy === 'private' || currentReel.isPrivate
                          ? 'Only visible to you. Tap to make Public'
                          : 'Visible to all viewers. Tap to make Private'}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                      currentReel.privacy === 'private' || currentReel.isPrivate
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                        : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    }`}
                  >
                    {currentReel.privacy === 'private' || currentReel.isPrivate ? '🔒 Private' : '🌐 Public'}
                  </span>
                </button>
              )}

              {/* Delete Post (Owner only) */}
              {isOwner && (
                <button
                  id="reel-menu-delete"
                  onClick={handleDeleteCurrentReel}
                  className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-rose-500/15 hover:bg-rose-500/25 text-left transition group border border-rose-500/40 cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-rose-500/25 text-rose-500 group-hover:scale-110 transition">
                      <Trash2 className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-rose-500">Delete Post</p>
                      <p className="text-xs text-rose-300/80">
                        Permanently delete this reel from your account
                      </p>
                    </div>
                  </div>
                </button>
              )}

              {/* Report & Block only if NOT owner */}
              {!isOwner && (
                <>
                  {/* Report Reel */}
                  <button
                    id="reel-menu-report"
                    onClick={handleReportCurrentReel}
                    className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-neutral-800/60 hover:bg-neutral-800 text-left transition group cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 group-hover:scale-110 transition">
                        <Flag className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-amber-400">Report Reel</p>
                        <p className="text-xs text-neutral-400">
                          Spam, inappropriate content, or harassment
                        </p>
                      </div>
                    </div>
                  </button>

                  {/* Block User */}
                  <button
                    id="reel-menu-block"
                    onClick={handleBlockCurrentUser}
                    className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-neutral-800/60 hover:bg-neutral-800 text-left transition group cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-xl bg-rose-500/20 text-rose-400 group-hover:scale-110 transition">
                        <Ban className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-rose-400">
                          Block @{currentReel.username}
                        </p>
                        <p className="text-xs text-neutral-400">
                          Hide all reels and prevent interactions
                        </p>
                      </div>
                    </div>
                  </button>
                </>
              )}
            </div>

            {/* Cancel Button */}
            <button
              onClick={() => setShowOptionsMenu(false)}
              className="w-full mt-4 py-3 rounded-xl bg-neutral-800 text-neutral-300 text-sm font-semibold hover:bg-neutral-700 transition"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      )}

      {/* Modern Mobile Bottom Sheet for Reels Comments */}
      {currentReel && (
        <CommentsBottomSheet
          isOpen={showCommentsDrawer}
          onClose={() => setShowCommentsDrawer(false)}
          comments={Array.isArray(currentReel.comments) ? currentReel.comments : []}
          currentUser={currentUser}
          targetAuthorUsername={currentReel.username || ''}
          onAddComment={(text, mediaUrl, mediaType) => {
            onAddComment(currentReel.id, text, mediaUrl, mediaType);
            recommendationEngine.recordInteraction(currentReel.category || 'Vlogging', 'comment');
          }}
          onViewUser={onViewUser}
        />
      )}

      {/* Instagram-Style Audio Detail Sheet with 'Use Audio' Action */}
      {currentReel && (
        <AudioDetailSheet
          isOpen={showAudioDetailSheet}
          onClose={() => setShowAudioDetailSheet(false)}
          audioTitle={currentReel.audioTitle}
          audioArtist={currentReel.audioArtist}
          audioCoverUrl={currentReel.userAvatar}
          currentReelId={currentReel.id}
          allReels={initialReels}
          onUseAudio={(title, artist) => {
            setShowAudioDetailSheet(false);
            if (onUseAudio) {
              onUseAudio(title, artist);
            }
          }}
          onSelectReel={(reelId) => {
            const idx = queue.findIndex((r) => r.id === reelId);
            if (idx !== -1) {
              setActiveIndex(idx);
            } else {
              const target = initialReels.find((r) => r.id === reelId);
              if (target) {
                setQueue((prev) => [target, ...prev.filter((r) => r.id !== reelId)]);
                setActiveIndex(0);
              }
            }
          }}
        />
      )}

      {/* Watermark Download Simulation Modal */}
      {currentReel && (
        <WatermarkDownloadModal
          isOpen={showWatermarkDownload}
          onClose={() => setShowWatermarkDownload(false)}
          reel={currentReel}
          onDownloadSuccess={(msg) => {
            setToastMessage(msg);
            setTimeout(() => setToastMessage(null), 3500);
          }}
        />
      )}

      {/* Share Bottom Sheet / Modal: WhatsApp, Download Video, Copy Link, Native Web Share */}
      <AnimatePresence>
        {shareModalReel && (
          <div
            id="reel-share-modal-backdrop"
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => setShareModalReel(null)}
          >
            <motion.div
              initial={{ y: '100%', opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: '100%', opacity: 0 }}
              transition={{ type: 'spring', damping: 26, stiffness: 300 }}
              className="w-full max-w-sm bg-neutral-900 border border-neutral-800 rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl text-white pointer-events-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Top Drag Handle on Mobile */}
              <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
                <div className="w-10 h-1 bg-neutral-700 rounded-full" />
              </div>

              {/* Header */}
              <div className="flex items-center justify-between px-5 py-3 border-b border-neutral-800">
                <div className="flex items-center gap-2">
                  <Send className="w-4 h-4 text-rose-500" />
                  <h3 className="font-bold text-sm text-white">Share Reel</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShareModalReel(null)}
                  className="p-1 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
                  aria-label="Close share menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Reel Preview Snippet */}
              <div className="p-3 mx-4 my-3 rounded-xl bg-neutral-800/70 border border-neutral-700/60 flex items-center gap-3">
                <div className="w-11 h-14 rounded-lg overflow-hidden bg-black flex-shrink-0 border border-neutral-700">
                  {shareModalReel.thumbnailUrl ? (
                    <img
                      src={shareModalReel.thumbnailUrl}
                      alt={shareModalReel.caption || 'Reel'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-neutral-900">
                      <Clapperboard className="w-5 h-5 text-neutral-500" />
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-xs font-semibold text-white block truncate">
                    @{shareModalReel.username}
                  </span>
                  <p className="text-[11px] text-neutral-400 line-clamp-2 mt-0.5">
                    {shareModalReel.caption || 'Watch this Reel on Jhalak!'}
                  </p>
                </div>
              </div>

              {/* Action Buttons: WhatsApp, Download Video, Copy Link, Native Share */}
              <div className="px-4 pb-4 space-y-2">
                {/* 1. Share to WhatsApp */}
                <a
                  id="reel-share-whatsapp-btn"
                  href={`https://api.whatsapp.com/send?text=${safeEncodeURIComponent(
                    `Watch this Reel by @${shareModalReel.username} on Jhalak:\n"${shareModalReel.caption}"\n${typeof window !== 'undefined' ? window.location.href : ''}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    setToastMessage('Opening WhatsApp...');
                    setTimeout(() => setToastMessage(null), 2500);
                  }}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/40 text-white font-medium text-xs transition active:scale-[0.98] group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[#25D366] flex items-center justify-center text-white flex-shrink-0 shadow-md">
                      <MessageCircle className="w-4 h-4 fill-white text-white" />
                    </div>
                    <div className="text-left">
                      <span className="block font-bold text-sm text-white group-hover:text-[#25D366] transition-colors">
                        Share to WhatsApp
                      </span>
                      <span className="block text-[10px] text-neutral-400">
                        Chat or WhatsApp Status
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#25D366] px-2 py-0.5 rounded-full bg-[#25D366]/10">
                    Open ›
                  </span>
                </a>

                {/* 2. Download Video */}
                <button
                  type="button"
                  id="reel-share-download-btn"
                  onClick={() => {
                    setShareModalReel(null);
                    setShowWatermarkDownload(true);
                  }}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-neutral-800/80 hover:bg-neutral-800 border border-neutral-700/60 text-white font-medium text-xs transition active:scale-[0.98] group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-amber-500 to-rose-500 flex items-center justify-center text-white flex-shrink-0 shadow-md">
                      <Download className="w-4 h-4 text-white" />
                    </div>
                    <div className="text-left">
                      <span className="block font-bold text-sm text-white group-hover:text-amber-400 transition-colors">
                        Download Video
                      </span>
                      <span className="block text-[10px] text-neutral-400">
                        Save to device with Jhalak watermark
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-neutral-400 px-2 py-0.5 rounded-full bg-neutral-700/50">
                    Save ›
                  </span>
                </button>

                {/* 3. Copy Link */}
                <button
                  type="button"
                  id="reel-share-copy-link-btn"
                  onClick={() => {
                    try {
                      if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(window.location.href).catch(() => {});
                      }
                    } catch {}
                    setShareCopied(true);
                    setToastMessage('Link copied to clipboard! 📋');
                    setTimeout(() => {
                      setShareCopied(false);
                      setToastMessage(null);
                    }, 2500);
                  }}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-neutral-800/80 hover:bg-neutral-800 border border-neutral-700/60 text-white font-medium text-xs transition active:scale-[0.98] group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-9 h-9 rounded-full flex items-center justify-center text-white flex-shrink-0 shadow-md transition-colors ${shareCopied ? 'bg-emerald-500' : 'bg-sky-500'}`}>
                      {shareCopied ? <Check className="w-4 h-4 text-white" /> : <Copy className="w-4 h-4 text-white" />}
                    </div>
                    <div className="text-left">
                      <span className="block font-bold text-sm text-white group-hover:text-sky-400 transition-colors">
                        {shareCopied ? 'Link Copied!' : 'Copy Link'}
                      </span>
                      <span className="block text-[10px] text-neutral-400">
                        {shareCopied ? 'Ready to paste anywhere' : 'Copy reel web link'}
                      </span>
                    </div>
                  </div>
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${shareCopied ? 'bg-emerald-500/20 text-emerald-400' : 'bg-neutral-700/50 text-neutral-400'}`}>
                    {shareCopied ? 'Copied ✓' : 'Copy'}
                  </span>
                </button>

                {/* 4. Native Web Share */}
                <button
                  type="button"
                  id="reel-share-native-btn"
                  onClick={() => {
                    const shareData = {
                      title: `Reel by @${shareModalReel.username} on Jhalak`,
                      text: shareModalReel.caption || 'Watch this Reel on Jhalak!',
                      url: window.location.href,
                    };
                    if (navigator.share) {
                      navigator.share(shareData).catch(() => {});
                    } else {
                      try {
                        if (navigator.clipboard && navigator.clipboard.writeText) {
                          navigator.clipboard.writeText(window.location.href).catch(() => {});
                        }
                      } catch {}
                      setToastMessage('Link copied to clipboard! 📋');
                      setTimeout(() => setToastMessage(null), 2500);
                    }
                  }}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-neutral-800/80 hover:bg-neutral-800 border border-neutral-700/60 text-white font-medium text-xs transition active:scale-[0.98] group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-neutral-700 flex items-center justify-center text-white flex-shrink-0 shadow-md">
                      <Share2 className="w-4 h-4 text-white" />
                    </div>
                    <div className="text-left">
                      <span className="block font-bold text-sm text-white group-hover:text-neutral-200 transition-colors">
                        More Share Options
                      </span>
                      <span className="block text-[10px] text-neutral-400">
                        Instagram, Telegram, Messages & more
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-neutral-400 px-2 py-0.5 rounded-full bg-neutral-700/50">
                    Share ›
                  </span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Safety & Moderation (Report / Block) Modal */}
      <ReportModal
        isOpen={!!reportModalTarget}
        onClose={() => setReportModalTarget(null)}
        target={reportModalTarget}
        initialMode={reportModalTarget?.mode || 'report'}
        onReportSubmitted={(id, reason) => {
          setToastMessage(`Report received (${reason}). Thank you for keeping Jhalak safe! 🛡️`);
          setTimeout(() => setToastMessage(null), 3000);
          if (videoRefs.current[activeIndex]) {
            videoRefs.current[activeIndex]?.pause();
          }
          setQueue((prev) => {
            const next = prev.filter((r) => r.id !== id);
            if (activeIndex >= next.length && next.length > 0) {
              setActiveIndex(next.length - 1);
            }
            return next;
          });
          if (onReportReel && currentReel) {
            onReportReel(currentReel, reason);
          }
        }}
        onUserBlocked={(username) => {
          const clean = username.toLowerCase().replace(/^@/, '').trim();
          setToastMessage(`Blocked @${clean}. Their reels are now hidden.`);
          setTimeout(() => setToastMessage(null), 3000);
          if (videoRefs.current[activeIndex]) {
            videoRefs.current[activeIndex]?.pause();
          }
          setQueue((prev) => {
            const next = prev.filter((r) => {
              if (adMobService.isAdItem(r)) return true;
              return (r.username || '').toLowerCase().replace(/^@/, '').trim() !== clean;
            });
            if (activeIndex >= next.length && next.length > 0) {
              setActiveIndex(next.length - 1);
            }
            return next;
          });
          if (onBlockUser) {
            onBlockUser(username);
          }
        }}
      />
      {/* UPI Shagun Creator Tipping Bottom Sheet */}
      {currentReel && (
        <UpiShagunSheet
          isOpen={showShagunSheet}
          onClose={() => setShowShagunSheet(false)}
          creator={{
            username: currentReel.username,
            name: currentReel.username,
            avatar: currentReel.userAvatar,
          }}
          onTipSent={(amount) => {
            setToastMessage(`Sent ₹${amount} Shagun to @${currentReel.username}! 🎁✨`);
            setTimeout(() => setToastMessage(null), 4000);
          }}
        />
      )}

      {/* Product Tag & WhatsApp Enquiry Modal */}
      {currentReel && currentReel.productTag && (
        <ProductWhatsAppModal
          isOpen={showProductModal}
          onClose={() => setShowProductModal(false)}
          product={currentReel.productTag}
          creator={{
            username: currentReel.username,
            name: currentReel.username,
            avatar: currentReel.userAvatar,
            isVerified: currentReel.isVerified,
          }}
        />
      )}
    </div>
  );
};
