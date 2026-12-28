import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { NavTab, Post, StoryGroup, User, Conversation, Comment, Message, Reel, ContentCategory } from './types';
import {
  currentUser as initialCurrentUser,
} from './data/mockData';
import { Sidebar } from './components/Sidebar';
import { MobileHeader, MobileBottomNav } from './components/MobileNav';
import { FeedPostCard } from './components/FeedPostCard';
import { AdMobBannerAd } from './components/AdMobBannerAd';
import { AdMobNativeFeedAd } from './components/AdMobNativeFeedAd';
import { adMobService, ADMOB_CONFIG } from './services/adMobService';
import { StoryViewerModal } from './components/StoryViewerModal';
import { StoriesBar } from './components/StoriesBar';
import { CameraModal } from './components/CameraModal';
import { DualUploadPickerModal } from './components/DualUploadPickerModal';
import { LongVideoUploadModal } from './components/LongVideoUploadModal';
import { LongVideoWatchModal } from './components/LongVideoWatchModal';
import { AudioDetailSheet } from './components/AudioDetailSheet';
import { HomeDiscoveryCards } from './components/HomeDiscoveryCards';
import { PhotoToReelModal } from './components/PhotoToReelModal';
import { ExploreView } from './components/ExploreView';
import { ProfileView } from './components/ProfileView';
import { DirectMessagesView } from './components/DirectMessagesView';
import { PostDetailModal } from './components/PostDetailModal';
import { ShareModal } from './components/ShareModal';
import { EditProfileModal } from './components/EditProfileModal';
import { ProfileSettingsModal } from './components/ProfileSettingsModal';
import { RightSuggestionsSidebar } from './components/RightSuggestionsSidebar';
import { ReelsView } from './components/ReelsView';
import { FullScreenMediaViewer } from './components/FullScreenMediaViewer';
import { GoogleAuthModal, GoogleAccount } from './components/GoogleAuthModal';
import { GoogleWelcomeScreen } from './components/GoogleWelcomeScreen';
import { CommentsBottomSheet } from './components/CommentsBottomSheet';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ReportModal } from './components/ReportModal';
import { LegalPoliciesModal } from './components/LegalPoliciesModal';
import { AccountDeletionModal } from './components/AccountDeletionModal';
import { NotificationsModal } from './components/NotificationsModal';
import { CreateStoryModal } from './components/CreateStoryModal';
import { AdminModerationDashboard } from './components/AdminModerationDashboard';
import { CheckCircle, Plus, Search, ArrowLeft, Check, BadgeCheck, Sparkles, UserCheck } from 'lucide-react';
import { SupportedLanguage, translations } from './translations';
import { recommendationEngine, inferCategory, inferLanguage, getItemTimestamp } from './services/recommendationEngine';
import { moderationService } from './services/moderationService';
import { SplashScreen } from './components/SplashScreen';
import { JhalakLogo } from './components/JhalakLogo';
import { CreatorNicheSetupModal } from './components/CreatorNicheSetupModal';
import {
  UGCCommunityGuidelinesModal,
  hasUserConsentedToUGC,
} from './components/UGCCommunityGuidelinesModal';
import {
  safeSetItem,
} from './utils/safeStorage';
import { createPhotoFallbackDataUrl } from './utils/imageCompressor';
import {
  auth,
  subscribeToAuthState,
  subscribeToPosts as subscribeToFirestorePosts,
  subscribeToUsers as subscribeToFirestoreUsers,
  loadPosts as loadPostsFromFirestore,
  loadUserPosts as loadUserPostsFromFirestore,
  loadUsers as loadUsersFromFirestore,
  syncUserProfile,
  updateUserProfile as updateUserProfileInAuthAndFirestore,
  getUserProfile,
  savePost as savePostToFirestore,
  updatePostPrivacy as updatePostPrivacyInFirestore,
  deletePost as deletePostFromFirestore,
  decrementUserPostsCount,
  toggleLike as toggleLikeInFirestore,
  addComment as addCommentToFirestore,
  toggleFollowUser as toggleFollowUserInFirestore,
  loadFollowedUsers as loadFollowedUsersFromFirestore,
  subscribeToFollowersList,
  subscribeToFollowingList,
  createNotification as createNotificationInFirestore,
  fetchUserNotifications as fetchUserNotificationsFromFirestore,
  logOutSupabase,
  verifySupabaseConfig,
  signInWithGoogle,
  handleOAuthCallback,
  hasPendingOAuthCallback,
  replaceToAppRootAfterOAuth,
  cleanRemainingOAuthParamsFromUrl,
  consumeOAuthReturnedFlag,
  hasOAuthPendingFlag,
  clearOAuthPendingFlag,
  isEmbeddedPreview,
  getAuthErrorMessage,
  subscribeToConversations as subscribeToFirestoreConversations,
  sendMessage as sendFirestoreMessage,
  recordCreatorCoinEvent,
} from './services/supabaseService';
import { SUPABASE_AUTH_STORAGE_KEY } from './lib/supabase';
const testConnection = async () => (await verifySupabaseConfig()).databaseConnected;
import { ADMIN_EMAIL, isSuperAdmin } from './constants/admin';
import { isPostOwnedByUser, isSameUserProfile } from './utils/ownership';
import { pauseAllMedia } from './utils/mediaCoordinator';
import {
  getActiveMediaBlobUrl,
  deleteMediaFromIndexedDB,
  sanitizeCrossUserPostUrls,
  normalizePlayableUrl,
} from './utils/persistentMediaStore';
import { useIsMobileLayout } from './hooks/useIsMobileLayout';
import {
  savePreservedViewState,
  readPreservedViewState,
  clearPreservedViewState,
  PreservedViewState,
} from './utils/viewStatePreserver';

const getCanonicalMediaId = (id?: string): string =>
  String(id || '').replace(/^(?:reel|post)-/i, '').trim();

const isSameMediaId = (a?: string, b?: string): boolean => {
  if (!a || !b) return false;
  if (a === b) return true;
  const ca = getCanonicalMediaId(a);
  const cb = getCanonicalMediaId(b);
  return Boolean(ca && cb && ca === cb);
};

export const DEFAULT_GUEST_USER: User = {
  id: 'guest_user',
  name: 'Guest User',
  username: 'guest',
  avatar: 'https://api.dicebear.com/7.x/initials/svg?seed=Guest',
  bio: 'Exploring Jhalak Reels 🇮🇳',
  postsCount: 0,
  followersCount: 0,
  followingCount: 0,
  isVerified: false,
  isGoogleAuth: false,
  posts: [],
  userPosts: [],
  website: '',
};

export default function App() {
  const isMobileLayout = useIsMobileLayout();
  const [showSplash, setShowSplash] = useState<boolean>(true);

  // Language State with local persistence (default: 'en')
  const [currentLanguage, setCurrentLanguage] = useState<SupportedLanguage>(() => {
    const saved = localStorage.getItem('jhalak_language') as SupportedLanguage | null;
    return saved || 'en';
  });

  // Theme state with local persistence (defaults to dark for modern Instagram aesthetic)
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('ig_theme');
    return saved !== null ? saved === 'dark' : true;
  });

  // Active Tab state (restores preserved tab across OAuth callback/hydration)
  const initialPreservedViewRef = useRef<PreservedViewState | null>(
    readPreservedViewState()
  );
  const [currentTab, setCurrentTab] = useState<NavTab>(
    () => initialPreservedViewRef.current?.tab || 'home'
  );
  const [targetReelIndex, setTargetReelIndex] = useState<number | null>(
    () =>
      initialPreservedViewRef.current?.tab === 'reels'
        ? initialPreservedViewRef.current.reelIndex
        : null
  );
  const latestScrollYRef = useRef<number>(
    initialPreservedViewRef.current?.scrollY || 0
  );
  const latestTabRef = useRef<NavTab>(
    initialPreservedViewRef.current?.tab || 'home'
  );
  const latestReelIdRef = useRef<string | null>(
    initialPreservedViewRef.current?.reelId || null
  );
  const latestReelIndexRef = useRef<number>(
    initialPreservedViewRef.current?.reelIndex || 0
  );
  const pendingRestoreViewRef = useRef<PreservedViewState | null>(
    initialPreservedViewRef.current
  );
  latestTabRef.current = currentTab;

  // Check if a persisted Supabase session token exists so logged-in users never see the Sign-In screen again on reopen/back
  const hasPersistedSupabaseSession = (): boolean => {
    try {
      const raw = localStorage.getItem(SUPABASE_AUTH_STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      return Boolean(parsed?.access_token || parsed?.refresh_token);
    } catch {
      return false;
    }
  };

  // Google Authentication State
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    const saved = localStorage.getItem('jhalak_auth_state');
    return saved === 'true' || hasPersistedSupabaseSession();
  });

  const [isGuestMode, setIsGuestMode] = useState<boolean>(false);

  const [isGoogleAuthModalOpen, setIsGoogleAuthModalOpen] = useState(false);
  const [isGoogleAuthLoading, setIsGoogleAuthLoading] = useState(false);
  const [isProcessingOAuthCallback, setIsProcessingOAuthCallback] = useState<boolean>(() =>
    hasPendingOAuthCallback()
  );
  const [isAuthHydrating, setIsAuthHydrating] = useState<boolean>(() =>
    hasPendingOAuthCallback()
  );
  const [googleAuthError, setGoogleAuthError] = useState<string | null>(null);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isPhotoToReelOpen, setIsPhotoToReelOpen] = useState(false);
  const ENABLE_PHOTO_TO_REEL_ENTRY = false;

  // First app setup: Creator Niche Selection (shown once, saved permanently)
  const [showNicheSetup, setShowNicheSetup] = useState<boolean>(() => {
    return !localStorage.getItem('jhalak_creator_niche');
  });

  const handleSaveCreatorNiche = (niche: ContentCategory) => {
    localStorage.setItem('jhalak_creator_niche', niche);
    setShowNicheSetup(false);
    setCurrentUser((prev) => ({
      ...prev,
      creatorCategory: niche,
    }));
    showToast(`Creator niche set to ${niche} 🎯`);
  };

  // Real-time recommendation & personalization engine subscription state
  const [recsVersion, setRecsVersion] = useState(0);

  useEffect(() => {
    const unsubscribe = recommendationEngine.subscribe(() => {
      setRecsVersion((v) => v + 1);
    });
    return unsubscribe;
  }, []);

  // Core Data States - Strict isolation: guest mode defaults to clean DEFAULT_GUEST_USER
  const [currentUser, setCurrentUser] = useState<User>(() => {
    try {
      const isAuthSaved = localStorage.getItem('jhalak_auth_state') === 'true';
      const isGuestSaved = localStorage.getItem('jhalak_guest_mode') === 'true';
      const activeUserId = localStorage.getItem('ig_current_user_id');
      const saved = localStorage.getItem('ig_current_user');

      if (!isAuthSaved || isGuestSaved || !activeUserId) {
        return DEFAULT_GUEST_USER;
      }

      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object' && parsed.id && parsed.id === activeUserId) {
          return parsed;
        }
      }
      return DEFAULT_GUEST_USER;
    } catch {
      return DEFAULT_GUEST_USER;
    }
  });

  // Validator and permanent URL resolver that preserves all user-uploaded and Firestore posts & reels
  const isRealPost = (p: Post | any): boolean => {
    if (!p || !p.id) return false;
    if (moderationService.isPermanentlyDeleted(String(p.id))) return false;
    return true;
  };

  const isRealReel = (r: Reel | any): boolean => {
    if (!r || !r.id) return false;
    if (moderationService.isPermanentlyDeleted(String(r.id))) return false;
    return true;
  };

  const STANDARD_HTML5_VIDEO_FALLBACK =
    'https://assets.mixkit.co/videos/preview/mixkit-young-woman-skater-performing-a-trick-in-a-skatepark-42861-large.mp4';

  const ensurePermanentPostOnReload = (p: Post): Post => {
    const sanitized = sanitizeCrossUserPostUrls(p);
    let mediaUrl = sanitized.mediaUrl || '';
    let downloadURL = sanitized.downloadURL || '';
    let thumb = sanitized.thumbnailUrl || '';

    if (sanitized.mediaType === 'video') {
      const cleanId = sanitized.id.replace(/^reel-/, '').replace(/^post-/, '');
      const defaultExt = sanitized.id.includes('cam-') ? 'webm' : 'mp4';
      const defaultFilename = cleanId.startsWith('cam-') ? `${cleanId}.${defaultExt}` : `post-${cleanId}.${defaultExt}`;
      if (!mediaUrl || (mediaUrl.startsWith('blob:') && !getActiveMediaBlobUrl(sanitized.id))) {
        if (downloadURL && !downloadURL.startsWith('blob:')) {
          mediaUrl = downloadURL;
        } else if (cleanId) {
          mediaUrl = `/api/media/${defaultFilename}`;
        }
      }
      if (!downloadURL || (downloadURL.startsWith('blob:') && !getActiveMediaBlobUrl(sanitized.id))) {
        downloadURL = mediaUrl;
      }
    } else {
      // Photo / image post: ensure persistent data URL or image path so it never turns black
      if (!mediaUrl || (mediaUrl.startsWith('blob:') && !getActiveMediaBlobUrl(sanitized.id))) {
        if (downloadURL && !downloadURL.startsWith('blob:')) {
          mediaUrl = downloadURL;
        } else if (thumb && !thumb.startsWith('blob:')) {
          mediaUrl = thumb;
        } else {
          mediaUrl = createPhotoFallbackDataUrl(sanitized.caption || 'Photo Post 📸');
        }
      }
      if (!downloadURL || downloadURL.startsWith('blob:')) {
        downloadURL = mediaUrl;
      }
      if (!thumb || thumb.startsWith('blob:')) {
        thumb = mediaUrl;
      }
    }

    return {
      ...sanitized,
      mediaUrl,
      downloadURL,
      thumbnailUrl: thumb,
    };
  };

  const ensurePermanentReelOnReload = (r: Reel): Reel => {
    const sanitized = sanitizeCrossUserPostUrls(r);
    let videoUrl = sanitized.videoUrl || '';
    let downloadURL = sanitized.downloadURL || '';
    const thumb = sanitized.thumbnailUrl || '';

    const cleanId = sanitized.id.replace(/^reel-/, '').replace(/^post-/, '');
    const defaultExt = sanitized.id.includes('cam-') ? 'webm' : 'mp4';
    const defaultFilename = cleanId.startsWith('cam-') ? `${cleanId}.${defaultExt}` : `post-${cleanId}.${defaultExt}`;
    if (!videoUrl || (videoUrl.startsWith('blob:') && !getActiveMediaBlobUrl(sanitized.id))) {
      if (downloadURL && !downloadURL.startsWith('blob:')) {
        videoUrl = downloadURL;
      } else if (cleanId) {
        videoUrl = `/api/media/${defaultFilename}`;
      }
    }

    if (!downloadURL || (downloadURL.startsWith('blob:') && !getActiveMediaBlobUrl(sanitized.id))) {
      downloadURL = videoUrl;
    }

    return {
      ...sanitized,
      videoUrl,
      downloadURL,
      thumbnailUrl: thumb,
    };
  };

  const [posts, setPosts] = useState<Post[]>(() => {
    try {
      // Strictly load real posts; all old dummy fixture posts are pruned
      const raw = localStorage.getItem('jhalak_uploaded_posts_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(isRealPost).map(ensurePermanentPostOnReload);
          return Array.from(new Map(valid.map((p) => [p.id, p])).values());
        }
      }
    } catch {
      // safe
    }
    return [];
  });

  const [reels, setReels] = useState<Reel[]>(() => {
    try {
      // Strictly load real reels; all old dummy fixture reels are pruned
      const raw = localStorage.getItem('jhalak_uploaded_reels_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(isRealReel).map(ensurePermanentReelOnReload);
          return Array.from(new Map(valid.map((r) => [r.id, r])).values());
        }
      }
    } catch {
      // safe
    }
    return [];
  });

  const [stories, setStories] = useState<StoryGroup[]>(() => {
    try {
      localStorage.removeItem('ig_stories');
    } catch {}
    return [];
  });

  const [conversations, setConversations] = useState<Conversation[]>(() => {
    try {
      const saved = localStorage.getItem('ig_conversations');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore corrupted data
    }
    return [];
  });

  // Modals & Overlays state
  const [activeStoryIndex, setActiveStoryIndex] = useState<number | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isUploadPickerOpen, setIsUploadPickerOpen] = useState(false);
  const [isLongVideoUploadOpen, setIsLongVideoUploadOpen] = useState(false);
  const [activeLongVideoPost, setActiveLongVideoPost] = useState<Post | null>(null);
  const [profileTabRequest, setProfileTabRequest] = useState<{
    tab: 'posts' | 'reels' | 'videos' | 'saved' | 'tagged' | 'earn';
    key: number;
  } | null>(null);
  const [createInitialAudio, setCreateInitialAudio] = useState<
    string | { title: string; artist?: string; audioUrl?: string; coverUrl?: string } | undefined
  >(undefined);
  const [selectedPostDetail, setSelectedPostDetail] = useState<Post | null>(null);
  const [targetReelId, setTargetReelId] = useState<string | null>(
    () =>
      initialPreservedViewRef.current?.tab === 'reels'
        ? initialPreservedViewRef.current.reelId
        : null
  );
  const [fullScreenViewerState, setFullScreenViewerState] = useState<{
    isOpen: boolean;
    initialPostId: string;
    posts: Post[];
    fromOwnProfile?: boolean;
  } | null>(null);
  const [sharePost, setSharePost] = useState<Post | null>(null);
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [activeCommentsPostId, setActiveCommentsPostId] = useState<string | null>(null);
  const activeCommentsPost = useMemo(
    () => posts.find((p) => p.id === activeCommentsPostId) || null,
    [posts, activeCommentsPostId]
  );

  // Pull-to-refresh and swipe gesture states
  const [isRefreshingFeed, setIsRefreshingFeed] = useState(false);
  const touchStartPosRef = React.useRef<{ x: number; y: number; time: number }>({ x: 0, y: 0, time: 0 });

  const [reportTarget, setReportTarget] = useState<{
    id: string;
    type: 'post' | 'reel';
    username: string;
    caption?: string;
    mode?: 'report' | 'block';
  } | null>(null);
  const [blockedVersion, setBlockedVersion] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isLegalModalOpen, setIsLegalModalOpen] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState<'privacy' | 'terms' | 'ugc' | 'data-safety'>('privacy');
  const [isAccountDeletionModalOpen, setIsAccountDeletionModalOpen] = useState(false);
  const [isUgcConsentModalOpen, setIsUgcConsentModalOpen] = useState(false);
  const [pendingAudioForUgcConsent, setPendingAudioForUgcConsent] = useState<
    | string
    | { title: string; artist?: string; audioUrl?: string; coverUrl?: string }
    | null
  >(null);
  const toastTimerRef = React.useRef<number | null>(null);
  const syncPostsAndReelsRef = React.useRef<(livePosts: Post[]) => void>(() => {});
  const [isSearchOverlayOpen, setIsSearchOverlayOpen] = useState(false);
  const [searchOverlayInitialQuery, setSearchOverlayInitialQuery] = useState('');
  const [searchableUsers, setSearchableUsers] = useState<User[]>([]);
  const [isCreateStoryModalOpen, setIsCreateStoryModalOpen] = useState(false);
  const [isNotificationsModalOpen, setIsNotificationsModalOpen] = useState(false);
  const [isAdminModDashboardOpen, setIsAdminModDashboardOpen] = useState(false);
  const [quickReportDialogInfo, setQuickReportDialogInfo] = useState<{
    id: string;
    username: string;
  } | null>(null);
  const [topUploadBar, setTopUploadBar] = useState<{
    progress: number;
    completed: boolean;
    title: string;
  } | null>(null);

  // Selected profile user to view in Instagram-style profile
  const [selectedProfileUser, setSelectedProfileUser] = useState<User | null>(null);

  // Follow / Unfollow State with local cache and Firestore persistence
  const [followedUsers, setFollowedUsers] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem('ig_followed_users');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const followOverridesRef = useRef<
    Map<string, { value: boolean; ts: number; inFlight: boolean }>
  >(new Map());
  const likeOverridesRef = useRef<
    Map<string, { isLiked: boolean; likesCount: number; ts: number; inFlight: boolean }>
  >(new Map());

  const applyFollowOverrides = useCallback((baseMap: Record<string, boolean>) => {
    const next = { ...baseMap };
    const now = Date.now();
    followOverridesRef.current.forEach((entry, key) => {
      if (entry.inFlight || now - entry.ts < 4000) {
        next[key] = entry.value;
        next[key.toLowerCase()] = entry.value;
        if (!key.startsWith('@')) {
          next[`@${key}`] = entry.value;
          next[`@${key.toLowerCase()}`] = entry.value;
        }
      } else {
        followOverridesRef.current.delete(key);
      }
    });
    return next;
  }, []);

  // Sync followed users from Supabase for current user (replace stale local cache with DB truth)
  useEffect(() => {
    if (!currentUser?.id || currentUser.id === 'user-me' || currentUser.id.startsWith('guest')) {
      return;
    }
    let cancelled = false;
    loadFollowedUsersFromFirestore(currentUser.id)
      .then((list) => {
        if (cancelled || !Array.isArray(list)) return;
        const dbMap: Record<string, boolean> = {};
        list.forEach((u) => {
          const clean = (u || '').replace(/^@/, '').trim();
          if (clean) {
            dbMap[clean] = true;
            dbMap[clean.toLowerCase()] = true;
            dbMap[`@${clean}`] = true;
            dbMap[`@${clean.toLowerCase()}`] = true;
          }
        });
        const merged = applyFollowOverrides(dbMap);
        setFollowedUsers(merged);
        try {
          localStorage.setItem('ig_followed_users', JSON.stringify(merged));
          localStorage.setItem(`ig_following_${currentUser.id}`, JSON.stringify(merged));
        } catch {}
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, applyFollowOverrides]);

  // Home Feed Filter: 'all' (Personalized / For You) vs 'following' (Posts from followed friends)
  const [homeFeedFilter, setHomeFeedFilter] = useState<'all' | 'following'>('all');
  const [homeMoodChip, setHomeMoodChip] = useState<
    'All' | 'Bhojpuri' | 'Hindi' | 'Romantic' | 'Bhakti' | 'Comedy'
  >('All');
  const [activeAudioSheet, setActiveAudioSheet] = useState<{
    audioTitle: string;
    audioArtist?: string;
    audioUrl?: string;
    audioCoverUrl?: string;
    reelId?: string;
  } | null>(null);

  // Top Notification Alerts Unread Count (real unread count from Firestore)
  const [unreadAlertsCount, setUnreadAlertsCount] = useState<number>(() => {
    try {
      const activeUser = currentUser?.username || 'me';
      const clean = activeUser.replace(/^@/, '').toLowerCase().trim();
      const raw = localStorage.getItem(`jhalak_notifications_${clean}`);
      if (raw) {
        const notifs = JSON.parse(raw);
        if (Array.isArray(notifs)) {
          return notifs.filter(
            (n: any) => !n.read && (!n.senderUsername || !moderationService.isUserBlocked(n.senderUsername))
          ).length;
        }
      }
    } catch {}
    return 0;
  });

  // Sync real unread notification count (only when signed in)
  useEffect(() => {
    if (!isAuthenticated || !currentUser?.username) {
      setUnreadAlertsCount(0);
      return;
    }
    const clean = currentUser.username.replace(/^@/, '').toLowerCase().trim();

    const refreshCount = async () => {
      try {
        const list = await fetchUserNotificationsFromFirestore(clean, currentUser.id);
        const unread = list.filter((n) => !n.read && (!n.senderUsername || !moderationService.isUserBlocked(n.senderUsername))).length;
        setUnreadAlertsCount(unread);
      } catch {}
    };

    refreshCount();

    const handleNotifEvent = () => {
      refreshCount();
    };

    window.addEventListener('jhalak:new_notification', handleNotifEvent);
    return () => {
      window.removeEventListener('jhalak:new_notification', handleNotifEvent);
    };
  }, [isAuthenticated, currentUser?.username, currentUser?.id]);

  // Check if a given creator/friend is followed
  const isUserFollowed = useCallback(
    (targetUsername?: string, targetUserId?: string) => {
      if (!targetUsername && !targetUserId) return false;
      const clean = (targetUsername || '').toLowerCase().replace(/^@/, '').trim();
      return Boolean(
        (clean && followedUsers[clean]) ||
        (clean && followedUsers[`@${clean}`]) ||
        (targetUserId && followedUsers[targetUserId])
      );
    },
    [followedUsers]
  );

  const followedFriendsCount = useMemo(() => {
    return Object.keys(followedUsers).filter((k) => !k.startsWith('@') && followedUsers[k]).length;
  }, [followedUsers]);

  const handleToggleFollow = (targetUsername: string, targetUserId?: string) => {
    if (
      !isAuthenticated ||
      !currentUser?.id ||
      currentUser.id === 'user-me' ||
      currentUser.id.startsWith('guest') ||
      !auth.currentUser?.uid
    ) {
      handleTriggerGoogleAuth();
      return;
    }
    const cleanTarget = (targetUsername || '').replace(/^@/, '').trim();
    if (!cleanTarget && !targetUserId) return;

    // Block list enforcement: Cannot follow blocked users
    if (cleanTarget && moderationService.isUserBlocked(cleanTarget)) {
      showToast(`Cannot follow @${cleanTarget} because this user is blocked`);
      return;
    }

    const keys = [
      ...(cleanTarget
        ? [cleanTarget, cleanTarget.toLowerCase(), `@${cleanTarget}`, `@${cleanTarget.toLowerCase()}`]
        : []),
      ...(targetUserId ? [targetUserId] : []),
    ];

    const currentlyFollowing = Boolean(
      (cleanTarget &&
        (followedUsers[cleanTarget] ||
          followedUsers[cleanTarget.toLowerCase()] ||
          followedUsers[`@${cleanTarget}`] ||
          followedUsers[`@${cleanTarget.toLowerCase()}`])) ||
        (targetUserId && followedUsers[targetUserId])
    );
    const nextFollowing = !currentlyFollowing;

    // Snapshot previous values so we can roll back cleanly ONLY if Supabase fails
    const prevFollowedSnapshot = { ...followedUsers };
    const prevFollowingCount = currentUser.followingCount || 0;
    const prevSelectedFollowersCount = selectedProfileUser?.followersCount;

    const now = Date.now();
    keys.forEach((k) => {
      followOverridesRef.current.set(k, { value: nextFollowing, ts: now, inFlight: true });
    });

    setFollowedUsers((prev) => {
      const updated = { ...prev };
      keys.forEach((k) => {
        updated[k] = nextFollowing;
      });
      return updated;
    });

    // Optimistically sync currentUser.followingCount
    setCurrentUser((prev) => {
      const nextCount = Math.max(0, (prev.followingCount || 0) + (nextFollowing ? 1 : -1));
      const updatedUser = { ...prev, followingCount: nextCount };
      try {
        safeSetItem('ig_current_user', JSON.stringify(updatedUser));
      } catch {}
      return updatedUser;
    });

    // Optimistically sync selectedProfileUser counts if viewing target or self
    setSelectedProfileUser((prev) => {
      if (!prev) return prev;
      const prevClean = (prev.username || '').replace(/^@/, '').trim().toLowerCase();
      const targetLower = cleanTarget.toLowerCase();
      const isTargetProfile =
        (targetUserId && prev.id === targetUserId) || (targetLower && prevClean === targetLower);
      if (isTargetProfile) {
        return {
          ...prev,
          followersCount: Math.max(0, (prev.followersCount || 0) + (nextFollowing ? 1 : -1)),
        };
      }
      if (prev.id === currentUser.id) {
        return {
          ...prev,
          followingCount: Math.max(0, (prev.followingCount || 0) + (nextFollowing ? 1 : -1)),
        };
      }
      return prev;
    });

    // Persist to Supabase and roll back cleanly ONLY if the DB request actually fails
    toggleFollowUserInFirestore(
      currentUser.id,
      currentUser.username,
      cleanTarget,
      targetUserId,
      nextFollowing,
      {
        name: currentUser.name,
        avatar: currentUser.avatar,
        bio: currentUser.bio,
        isVerified: currentUser.isVerified,
      }
    )
      .then((res) => {
        if (res && res.ok) {
          const confirmedTs = Date.now();
          const allKeys = res.targetUserId ? [...keys, res.targetUserId] : keys;
          allKeys.forEach((k) => {
            followOverridesRef.current.set(k, {
              value: nextFollowing,
              ts: confirmedTs,
              inFlight: false,
            });
          });
          setFollowedUsers((prev) => {
            const updated = { ...prev };
            allKeys.forEach((k) => {
              updated[k] = nextFollowing;
            });
            try {
              localStorage.setItem('ig_followed_users', JSON.stringify(updated));
              localStorage.setItem(`ig_following_${currentUser.id}`, JSON.stringify(updated));
            } catch {}
            return updated;
          });
          if (nextFollowing) {
            createNotificationInFirestore({
              recipientUsername: cleanTarget,
              recipientUserId: res.targetUserId || targetUserId,
              senderUsername: currentUser.username,
              senderUserId: currentUser.id,
              senderAvatar: currentUser.avatar,
              type: 'follow',
              title: `@${currentUser.username.replace(/^@/, '')} started following you`,
              description: `@${currentUser.username.replace(/^@/, '')} is now following your creator profile.`,
            }).catch(() => {});
          }
          showToast(
            nextFollowing
              ? `Following @${cleanTarget || 'creator'} ✨`
              : `Unfollowed @${cleanTarget || 'creator'}`
          );
          return;
        }

        // Roll back cleanly on real DB failure
        keys.forEach((k) => followOverridesRef.current.delete(k));
        setFollowedUsers(prevFollowedSnapshot);
        try {
          localStorage.setItem('ig_followed_users', JSON.stringify(prevFollowedSnapshot));
          localStorage.setItem(
            `ig_following_${currentUser.id}`,
            JSON.stringify(prevFollowedSnapshot)
          );
        } catch {}
        setCurrentUser((prev) => {
          const restored = { ...prev, followingCount: prevFollowingCount };
          try {
            safeSetItem('ig_current_user', JSON.stringify(restored));
          } catch {}
          return restored;
        });
        if (typeof prevSelectedFollowersCount === 'number') {
          setSelectedProfileUser((prev) => {
            if (!prev) return prev;
            const prevClean = (prev.username || '').replace(/^@/, '').trim().toLowerCase();
            const isTarget =
              (targetUserId && prev.id === targetUserId) ||
              (cleanTarget && prevClean === cleanTarget.toLowerCase());
            return isTarget ? { ...prev, followersCount: prevSelectedFollowersCount } : prev;
          });
        }
        if (res?.error?.code === 'AUTH_REQUIRED') {
          handleTriggerGoogleAuth();
          return;
        }
        showToast(res?.error?.message || 'Could not update follow status. Please try again.');
      })
      .catch(() => {
        keys.forEach((k) => followOverridesRef.current.delete(k));
        setFollowedUsers(prevFollowedSnapshot);
        setCurrentUser((prev) => ({ ...prev, followingCount: prevFollowingCount }));
        showToast('Network error while updating follow status.');
      });
  };

  // Real-time sync for currentUser's Followers & Following lists and counts with Supabase
  useEffect(() => {
    if (!currentUser.id || currentUser.id === 'user-me' || currentUser.id.startsWith('guest')) {
      return;
    }

    const unsubFollowing = subscribeToFollowingList(
      currentUser.id,
      (followingUsers) => {
        const dbMap: Record<string, boolean> = {};
        followingUsers.forEach((u) => {
          const clean = (u.username || '').replace(/^@/, '').trim();
          if (clean) {
            dbMap[clean] = true;
            dbMap[clean.toLowerCase()] = true;
            dbMap[`@${clean}`] = true;
            dbMap[`@${clean.toLowerCase()}`] = true;
          }
          if (u.id) dbMap[u.id] = true;
        });

        const syncedMap = applyFollowOverrides(dbMap);
        setFollowedUsers(syncedMap);
        try {
          localStorage.setItem('ig_followed_users', JSON.stringify(syncedMap));
          localStorage.setItem(`ig_following_${currentUser.id}`, JSON.stringify(syncedMap));
        } catch {}

        setCurrentUser((prev) => {
          if (prev.id !== currentUser.id || prev.followingCount === followingUsers.length) {
            return prev;
          }
          const updatedUser = { ...prev, followingCount: followingUsers.length };
          try {
            safeSetItem('ig_current_user', JSON.stringify(updatedUser));
          } catch {}
          return updatedUser;
        });
      },
      currentUser.username
    );

    const unsubFollowers = subscribeToFollowersList(
      currentUser.id,
      (followerUsers) => {
        setCurrentUser((prev) => {
          if (prev.id !== currentUser.id || prev.followersCount === followerUsers.length) {
            return prev;
          }
          const updatedUser = { ...prev, followersCount: followerUsers.length };
          try {
            safeSetItem('ig_current_user', JSON.stringify(updatedUser));
          } catch {}
          return updatedUser;
        });
      },
      currentUser.username
    );

    return () => {
      unsubFollowing();
      unsubFollowers();
    };
  }, [currentUser.id, currentUser.username]);

  const t = translations[currentLanguage];

  // Subscribe to moderation changes
  useEffect(() => {
    return moderationService.subscribe(() => {
      setBlockedVersion((v) => v + 1);
    });
  }, []);

  // Supabase Initialization, OAuth /auth/callback Exchange & Real-Time Sync
  useEffect(() => {
    // 1. Check Supabase connection
    testConnection().then((connected) => {
      if (connected) {
        console.log('Supabase services initialized and active.');
      }
    });

    let isMounted = true;
    let authSessionResolved = false;
    let oauthBackGuardArmed = Boolean(
      typeof window !== 'undefined' && window.history.state?.jhalakFeedGuard
    );

    const getCleanRootUrl = () => {
      try {
        const keepDebug =
          new URLSearchParams(window.location.search).get('debug') === '1' ||
          window.sessionStorage?.getItem('jhalak_debug_panel_enabled') === '1';
        return keepDebug ? '/?debug=1' : '/';
      } catch {
        return '/';
      }
    };

    const armRootBackGuard = () => {
      if (oauthBackGuardArmed || hasPendingOAuthCallback()) return;
      try {
        const rootUrl = getCleanRootUrl();
        window.history.replaceState({ jhalakRoot: true }, '', rootUrl);
        window.history.pushState({ jhalakFeedGuard: true }, '', rootUrl);
        oauthBackGuardArmed = true;
      } catch {}
    };

    const arrivedWithOAuthCallback = hasPendingOAuthCallback();
    const arrivedWithAuthDone = (() => {
      try {
        return new URLSearchParams(window.location.search).get('auth_done') === '1';
      } catch {
        return false;
      }
    })();

    // If we just landed on '/?auth_done=1' via window.location.replace() from /auth/callback,
    // immediately strip ?auth_done=1 with window.history.replaceState(null, '', '/') and arm the Back guard
    if (!arrivedWithOAuthCallback) {
      if (arrivedWithAuthDone) {
        clearOAuthPendingFlag();
      }
      const cleanedOnLoad = cleanRemainingOAuthParamsFromUrl();
      if (arrivedWithAuthDone || consumeOAuthReturnedFlag() || cleanedOnLoad) {
        armRootBackGuard();
      }
    }

    const handlePageShow = () => {
      // Never auto-open sign-in modal, trigger signOut(), or reopen Google OAuth on bfcache restore
      setGoogleAuthError(null);
      setIsGoogleAuthModalOpen(false);
      setIsGoogleAuthLoading(false);
      if (!hasPendingOAuthCallback()) {
        clearOAuthPendingFlag();
        setIsProcessingOAuthCallback(false);
        setIsAuthHydrating(false);
        cleanRemainingOAuthParamsFromUrl();
      }
    };
    const handleVisibilityChange = () => {
      // Never auto-open sign-in modal when returning to tab
      if (document.visibilityState === 'visible' && !hasPendingOAuthCallback()) {
        setGoogleAuthError(null);
        setIsGoogleAuthModalOpen(false);
        if (!hasOAuthPendingFlag()) {
          setIsGoogleAuthLoading(false);
          setIsAuthHydrating(false);
        }
      }
    };
    const handlePopState = () => {
      // Safe popstate guard: if no new OAuth flow is active, stay on '/' and never re-open sign-in modal
      const hasNewOAuthFlow = hasOAuthPendingFlag() && hasPendingOAuthCallback();
      if (!hasNewOAuthFlow) {
        setGoogleAuthError(null);
        setIsGoogleAuthModalOpen(false);
        setIsGoogleAuthLoading(false);
      }

      if (hasPendingOAuthCallback() && !hasOAuthPendingFlag()) {
        cleanRemainingOAuthParamsFromUrl();
        setIsProcessingOAuthCallback(false);
        setIsAuthHydrating(false);
        setCurrentTab('home');
        return;
      }

      setIsProcessingOAuthCallback(false);
      setIsAuthHydrating(false);

      // First Back tap after OAuth return stays cleanly on '/'; subsequent Back tap exits browser cleanly
      if (oauthBackGuardArmed && window.location.pathname === '/' && !hasOAuthPendingFlag()) {
        oauthBackGuardArmed = false;
        setCurrentTab('home');
        try {
          window.history.replaceState(null, '', getCleanRootUrl());
        } catch {}
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('popstate', handlePopState);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // 2. Complete Supabase Google OAuth /auth/callback PKCE code/hash/session exchange
    handleOAuthCallback().then(async ({ user: authUser, error, hadPendingRedirect }) => {
      if (!isMounted) return;
      const shouldReplaceToRoot = Boolean(arrivedWithOAuthCallback || hadPendingRedirect);

      if (error) {
        // Always clear stale errors and replace /auth/callback history entry cleanly back to the feed
        setGoogleAuthError(null);
        setIsGoogleAuthModalOpen(false);
        setIsGoogleAuthLoading(false);
        setIsProcessingOAuthCallback(false);
        setIsAuthHydrating(false);

        if (authSessionResolved || auth.currentUser) {
          if (shouldReplaceToRoot) {
            replaceToAppRootAfterOAuth(true);
          }
          return;
        }

        setIsGuestMode(false);
        if (shouldReplaceToRoot) {
          replaceToAppRootAfterOAuth(false);
        }
        return;
      }

      if (authUser) {
        authSessionResolved = true;
        setGoogleAuthError(null);
        setIsGoogleAuthModalOpen(false);
        setIsGoogleAuthLoading(false);
        setIsAuthHydrating(true);
        const realDisplayName = (authUser.displayName || '').trim();
        const email = (authUser.email || '').trim();
        const rawName = realDisplayName || (email ? email.split('@')[0] : 'User');
        const cleanUsername = realDisplayName || (email ? email.split('@')[0] : 'User');
        const avatar =
          authUser.photoURL ||
          'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400';

        const account: GoogleAccount = {
          name: rawName,
          email,
          avatar,
          username: cleanUsername,
          supabaseUid: authUser.uid,
        };

        let syncedProfile: Partial<User> | null = null;
        try {
          syncedProfile = await syncUserProfile({
            id: authUser.uid,
            name: rawName,
            username: cleanUsername,
            email,
            avatar,
            bio: 'Creator on Jhalak Reels 🇮🇳',
            followersCount: 0,
            followingCount: 0,
            postsCount: 0,
            watchHours: 0,
            dailyReelsCount: 0,
            dailyPhotosCount: 0,
            lastUploadDate: new Date().toISOString().split('T')[0],
          });
        } catch {
          // safe background sync — never blocks sign-in or Follow/Like mutations
        }

        if (!isMounted) return;
        handleGoogleLoginSuccess({
          ...account,
          username: syncedProfile?.username || account.username,
          name: syncedProfile?.name || account.name,
          avatar: syncedProfile?.avatar || account.avatar,
        });
        if (shouldReplaceToRoot) {
          // Replace /auth/callback with '/?auth_done=1' so Back returns to the feed, not Google OAuth
          replaceToAppRootAfterOAuth(true);
          return;
        }
        setIsAuthHydrating(false);
      } else {
        setIsGoogleAuthLoading(false);
        setIsAuthHydrating(false);
        if (shouldReplaceToRoot) {
          replaceToAppRootAfterOAuth(false);
          return;
        }
      }
      setIsProcessingOAuthCallback(false);
    });

    // 3. Subscribe to Supabase Auth state
    let lastHydratedUid: string | null = null;
    const unsubscribeAuth = subscribeToAuthState(async (fbUser) => {
      if (!isMounted) return;
      if (fbUser) {
        authSessionResolved = true;
        setGoogleAuthError(null);
        setIsGoogleAuthModalOpen(false);
        setIsGoogleAuthLoading(false);
        setIsProcessingOAuthCallback(false);
        // Immediately clean any remaining ?code= / #access_token= params once signed in on '/'
        if (window.location.pathname === '/' || !arrivedWithOAuthCallback) {
          cleanRemainingOAuthParamsFromUrl();
        }
        const isAccountSwitch = lastHydratedUid !== fbUser.uid;
        if (isAccountSwitch) {
          // Snapshot current feed scroll / active reel before switching to loading screen during hydration
          const liveSnapshot: PreservedViewState = {
            tab: latestTabRef.current,
            scrollY: Math.max(latestScrollYRef.current, window.scrollY || 0),
            reelId: latestReelIdRef.current,
            reelIndex: latestReelIndexRef.current,
            savedAt: Date.now(),
          };
          if (liveSnapshot.scrollY > 0 || liveSnapshot.tab === 'reels') {
            pendingRestoreViewRef.current = liveSnapshot;
            savePreservedViewState(liveSnapshot);
          }
          setIsAuthHydrating(true);
        }
        try {
          lastHydratedUid = fbUser.uid;
          const profile = await getUserProfile(fbUser.uid, undefined, { strictById: true });
          const realDisplayName = (fbUser.displayName || '').trim();
          const email = (fbUser.email || '').trim();
          const emailPrefix = email ? email.split('@')[0] : '';

          // Supabase profile values take top precedence so custom edited profiles NEVER revert back
          const rawName = (profile?.name && profile.name.trim().length > 0)
            ? profile.name.trim()
            : realDisplayName || (emailPrefix ? emailPrefix.charAt(0).toUpperCase() + emailPrefix.slice(1) : 'Creator');

          let cleanUsername = (profile?.username && profile.username.trim().length > 0)
            ? profile.username.trim()
            : realDisplayName
            ? realDisplayName.toLowerCase().replace(/[^a-z0-9_]/g, '')
            : emailPrefix || 'creator';

          // Strictly use real avatar from Firestore, or fbUser.photoURL, or dynamic initials SVG. Never hardcoded stock photo!
          const avatar =
            (profile?.avatar && profile.avatar.trim().length > 0)
              ? profile.avatar.trim()
              : fbUser.photoURL ||
                `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(rawName)}`;

          // Load this specific user's posts strictly by authorId / userId
          const personalPosts = await loadUserPostsFromFirestore(fbUser.uid, email, cleanUsername);
          const verifiedPostsCount = personalPosts.length;

          // Strictly isolate new user profile state (do not merge previous account fields or posts)
          const isolatedUser: User = {
            id: fbUser.uid,
            name: rawName,
            username: cleanUsername,
            avatar: avatar,
            bannerUrl: profile?.bannerUrl || '',
            email: email,
            isGoogleAuth: true,
            bio: profile?.bio || 'Creator on Jhalak Reels 🇮🇳',
            website: profile?.website || '',
            followersCount: profile?.followersCount ?? 0,
            followingCount: profile?.followingCount ?? 0,
            postsCount: verifiedPostsCount,
            watchHours: profile?.watchHours ?? 0,
            dailyReelsCount: profile?.dailyReelsCount ?? 0,
            dailyPhotosCount: profile?.dailyPhotosCount ?? 0,
            isVerified: profile?.isVerified ?? false,
            posts: personalPosts,
            userPosts: personalPosts,
          };

          setCurrentUser(isolatedUser);
          setIsAuthenticated(true);
          setIsGuestMode(false);
          setSelectedProfileUser(null);

          // Update active account storage
          try {
            safeSetItem('ig_current_user_id', fbUser.uid);
            safeSetItem('ig_current_user', JSON.stringify(isolatedUser));
            safeSetItem(`ig_user_posts_${fbUser.uid}`, JSON.stringify(personalPosts));
            safeSetItem('jhalak_auth_state', 'true');
            safeSetItem('jhalak_guest_mode', 'false');
          } catch {}

          // Load this specific user's followed accounts from Supabase
          loadFollowedUsersFromFirestore(fbUser.uid)
            .then((followedList) => {
              if (Array.isArray(followedList)) {
                const map: Record<string, boolean> = {};
                followedList.forEach((u) => {
                  if (u) {
                    map[u] = true;
                    map[u.toLowerCase()] = true;
                    map[`@${u}`] = true;
                    map[`@${u.toLowerCase()}`] = true;
                  }
                });
                const merged = applyFollowOverrides(map);
                setFollowedUsers(merged);
                try {
                  localStorage.setItem('ig_followed_users', JSON.stringify(merged));
                  localStorage.setItem(`ig_following_${fbUser.uid}`, JSON.stringify(merged));
                } catch {}
              }
            })
            .catch(() => {});

          // Sync profile safely without overwriting an existing DB username or blocking Follow/Like UI
          if (!profile) {
            syncUserProfile({
              id: fbUser.uid,
              name: rawName,
              username: cleanUsername,
              avatar: avatar,
              email: email,
              followersCount: 0,
              followingCount: 0,
              postsCount: verifiedPostsCount,
              watchHours: 0,
              isVerified: false,
            })
              .then((synced) => {
                if (synced?.username && isMounted) {
                  setCurrentUser((prev) =>
                    prev.id === fbUser.uid ? { ...prev, username: synced.username! } : prev
                  );
                }
              })
              .catch(() => {});
          }
        } catch {
          // Handled
        } finally {
          if (isMounted) setIsAuthHydrating(false);
        }
      } else {
        lastHydratedUid = null;
        if (!hasPendingOAuthCallback() && !hasPersistedSupabaseSession() && !auth.currentUser) {
          setIsAuthenticated(false);
          try {
            safeSetItem('jhalak_auth_state', 'false');
          } catch {}
        }
        setIsAuthHydrating(false);
      }
    });

    // Clean out old legacy mock caches & dummy/guest accounts
    try {
      localStorage.removeItem('ig_feed_posts');
      localStorage.removeItem('ig_reels');
      localStorage.removeItem('ig_explore_posts');
      const savedAccountsRaw = localStorage.getItem('ig_saved_accounts');
      if (savedAccountsRaw) {
        const parsed = JSON.parse(savedAccountsRaw);
        if (Array.isArray(parsed)) {
          const cleaned = parsed.filter((a: any) => {
            if (!a || !a.email || !a.email.includes('@')) return false;
            const emailLower = String(a.email).toLowerCase();
            const unameLower = String(a.username || '').toLowerCase();
            const uidLower = String(a.supabaseUid || a.id || '').toLowerCase();
            return !(
              emailLower.includes('guest') ||
              emailLower.includes('dummy') ||
              emailLower.includes('mock') ||
              unameLower.startsWith('guest') ||
              unameLower.startsWith('dummy') ||
              unameLower.startsWith('mock') ||
              uidLower.startsWith('guest') ||
              uidLower.startsWith('user_creator_')
            );
          });
          localStorage.setItem('ig_saved_accounts', JSON.stringify(cleaned));
        }
      }
    } catch {
      // safe
    }

    // 3. Subscribe to Real-Time Cloud Firestore Posts
    const unsubscribePosts = subscribeToFirestorePosts((livePosts) => {
      syncPostsAndReelsRef.current(livePosts);
    });

    // 4. Subscribe to Real-Time Cloud Firestore Users & Friends
    const unsubscribeUsers = subscribeToFirestoreUsers((liveUsers) => {
      if (liveUsers && liveUsers.length > 0) {
        setSearchableUsers(liveUsers);
      }
    });

    // 5. Listen for Supabase Storage media upload completion to bind permanent CDN URLs
    const handleMediaUrlUpdated = (e: Event) => {
      const customEvt = e as CustomEvent<{ postId: string; mediaUrl: string; downloadURL?: string }>;
      const { postId, mediaUrl, downloadURL } = customEvt.detail || {};
      if (!postId || !mediaUrl) return;
      if (moderationService.isPermanentlyDeleted(postId)) return;
      const cleanId = getCanonicalMediaId(postId);
      const validUrl = mediaUrl || downloadURL;

      setPosts((prev) =>
        prev.map((p) => {
          const pClean = p.id.replace(/^reel-/, '').replace(/^post-/, '');
          if (p.id === postId || p.id === `post-${postId}` || pClean === cleanId) {
            return { ...p, mediaUrl: validUrl, downloadURL: validUrl };
          }
          return p;
        })
      );

      setReels((prev) =>
        prev.map((r) => {
          const rClean = r.id.replace(/^reel-/, '').replace(/^post-/, '');
          if (r.id === postId || r.id === `reel-${postId}` || rClean === cleanId) {
            return { ...r, videoUrl: validUrl, downloadURL: validUrl };
          }
          return r;
        })
      );
    };

    window.addEventListener('jhalak:media_url_updated', handleMediaUrlUpdated);

    return () => {
      isMounted = false;
      if (unsubscribeAuth) unsubscribeAuth();
      if (unsubscribePosts) unsubscribePosts();
      if (unsubscribeUsers) unsubscribeUsers();
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('popstate', handlePopState);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('jhalak:media_url_updated', handleMediaUrlUpdated);
    };
  }, []);

  // Track live feed scroll position while feed is visible so OAuth/hydration can restore it
  useEffect(() => {
    const isFeedLoading = isProcessingOAuthCallback || isAuthHydrating || isGoogleAuthLoading;
    if (isFeedLoading) return;
    const handleScroll = () => {
      if (currentTab === 'home' || currentTab === 'explore') {
        latestScrollYRef.current = window.scrollY || 0;
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [currentTab, isProcessingOAuthCallback, isAuthHydrating, isGoogleAuthLoading]);

  // Restore preserved tab / scrollY / active reel position after OAuth callback or account hydration
  useEffect(() => {
    const isFeedLoading = isProcessingOAuthCallback || isAuthHydrating || isGoogleAuthLoading;
    if (isFeedLoading || showSplash) return;
    const saved = pendingRestoreViewRef.current;
    if (!saved) return;

    if (saved.tab === 'reels') {
      if (saved.reelId) setTargetReelId(saved.reelId);
      setTargetReelIndex(saved.reelIndex);
      pendingRestoreViewRef.current = null;
      clearPreservedViewState();
      return;
    }

    if ((saved.tab === 'home' || saved.tab === 'explore') && saved.scrollY > 0) {
      let attempts = 0;
      let cancelled = false;
      let timerId: number | null = null;

      const tryRestore = () => {
        if (cancelled) return;
        attempts += 1;
        const canReachTarget =
          document.documentElement.scrollHeight >= saved.scrollY + window.innerHeight * 0.25;
        if (canReachTarget || attempts >= 12) {
          window.scrollTo({ top: saved.scrollY, behavior: 'auto' });
          latestScrollYRef.current = saved.scrollY;
          pendingRestoreViewRef.current = null;
          clearPreservedViewState();
          return;
        }
        timerId = window.setTimeout(() => {
          window.requestAnimationFrame(tryRestore);
        }, 120);
      };

      window.requestAnimationFrame(tryRestore);
      return () => {
        cancelled = true;
        if (timerId !== null) window.clearTimeout(timerId);
      };
    }

    pendingRestoreViewRef.current = null;
    clearPreservedViewState();
  }, [
    isProcessingOAuthCallback,
    isAuthHydrating,
    isGoogleAuthLoading,
    showSplash,
    posts.length,
    currentTab,
  ]);

  const handleActiveReelChange = useCallback((reelId: string | null, index: number) => {
    latestReelIdRef.current = reelId;
    latestReelIndexRef.current = index;
  }, []);

  const showToast = (message: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMessage(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2800);
  };

  // Save language selection
  const handleLanguageChange = (lang: SupportedLanguage) => {
    setCurrentLanguage(lang);
    try {
      safeSetItem('jhalak_language', lang);
    } catch {
      // Gracefully handled for this session without warning banners
    }
    showToast(`Language switched to ${translations[lang].language}`);
  };

  // Helper: Synchronize posts and reels together from Firestore and local sessions
  const syncPostsAndReels = (livePosts: Post[]) => {
    const realLive = (livePosts || []).filter(isRealPost);

    // Read user likes & saved caches to keep state solid across refreshes
    let userLikedSet = new Set<string>();
    let userSavedSet = new Set<string>();
    try {
      const activeId = currentUser?.id || localStorage.getItem('ig_current_user_id') || 'me';
      const storedLikes = localStorage.getItem(`ig_user_likes_${activeId}`);
      if (storedLikes) {
        const parsed = JSON.parse(storedLikes);
        if (Array.isArray(parsed)) {
          userLikedSet = new Set(parsed);
        }
      }
      const storedSaved = localStorage.getItem(`ig_user_saved_${activeId}`);
      if (storedSaved) {
        const parsedSaved = JSON.parse(storedSaved);
        if (Array.isArray(parsedSaved)) {
          userSavedSet = new Set(parsedSaved);
        }
      }
    } catch {
      // safe
    }

    // Also merge any real local session uploads
    let localUploads: Post[] = [];
    try {
      const raw = localStorage.getItem('jhalak_uploaded_posts_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          localUploads = parsed.filter(isRealPost);
        }
      }
    } catch {
      // safe
    }

    const activeAuthId = auth.currentUser?.uid || currentUser?.id || '';
    const nowMs = Date.now();
    const resolveLikeState = (
      itemId: string,
      likedBy: string[] | undefined,
      dbLikesCount: number,
      fallbackLiked: boolean
    ): { isLiked: boolean; likesCount: number } => {
      const canonical = getCanonicalMediaId(itemId);
      const override = likeOverridesRef.current.get(canonical);
      if (override) {
        if (override.inFlight || nowMs - override.ts < 4000) {
          return { isLiked: override.isLiked, likesCount: override.likesCount };
        }
        likeOverridesRef.current.delete(canonical);
      }
      // For authenticated users with DB liked_by array, trust Supabase DB truth so refreshes never revert likes/unlikes
      if (Array.isArray(likedBy)) {
        const likedByUser = Boolean(
          (activeAuthId && likedBy.includes(activeAuthId)) ||
            (currentUser?.id && likedBy.includes(currentUser.id))
        );
        return {
          isLiked: likedByUser,
          likesCount: Math.max(0, Number(dbLikesCount ?? likedBy.length)),
        };
      }
      return {
        isLiked: Boolean(fallbackLiked || userLikedSet.has(itemId) || userLikedSet.has(canonical)),
        likesCount: Math.max(0, Number(dbLikesCount || 0)),
      };
    };

    const postMap = new Map<string, Post>();
    realLive.forEach((rawLp) => {
      const lp = ensurePermanentPostOnReload(rawLp);
      const cleanId = lp.id.replace(/^reel-/, '');
      const { isLiked, likesCount } = resolveLikeState(
        lp.id,
        Array.isArray(lp.likedBy) ? lp.likedBy : undefined,
        lp.likesCount || 0,
        Boolean(lp.isLiked)
      );

      // Merge cached comments if available so comments never disappear
      let postComments = Array.isArray(lp.comments) ? [...lp.comments] : [];
      try {
        const cached = localStorage.getItem(`ig_comments_${lp.id}`) || localStorage.getItem(`ig_comments_${cleanId}`);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed)) {
            const seen = new Set(postComments.map((c) => c.id));
            parsed.forEach((c) => {
              if (!seen.has(c.id)) {
                postComments.push(c);
                seen.add(c.id);
              }
            });
          }
        }
      } catch {
        // safe
      }

      const isSaved = Boolean(
        userSavedSet.has(lp.id) ||
        userSavedSet.has(cleanId) ||
        lp.isSaved
      );

      postMap.set(lp.id, {
        ...lp,
        isLiked,
        likesCount,
        isSaved,
        comments: postComments,
        commentsCount: Math.max(postComments.length, lp.commentsCount || 0),
      });
    });

    localUploads.forEach((rawUp) => {
      if (!rawUp || !rawUp.id || moderationService.isPermanentlyDeleted(rawUp.id)) return;
      const up = ensurePermanentPostOnReload(rawUp);
      const cleanId = getCanonicalMediaId(up.id);
      const alreadyExists = Array.from(postMap.values()).some((p) => isSameMediaId(p.id, up.id));
      if (!alreadyExists) {
        const isLiked = userLikedSet.has(up.id) || userLikedSet.has(cleanId) || Boolean(up.isLiked);
        const isSaved = userSavedSet.has(up.id) || userSavedSet.has(cleanId) || Boolean(up.isSaved);
        postMap.set(up.id, {
          ...up,
          isLiked,
          isSaved,
          comments: Array.isArray(up.comments) ? up.comments : [],
        });
      }
    });

    const finalPosts = Array.from(new Map(Array.from(postMap.values()).map((p) => [p.id, p])).values()).filter(
      (p) => !moderationService.isPermanentlyDeleted(p.id)
    );
    finalPosts.sort((a, b) => getItemTimestamp(b) - getItemTimestamp(a));
    setPosts(finalPosts);

    // Also merge video posts into Reels (strictly deduplicated)
    const videoPosts = finalPosts.filter((lp) => lp.mediaType === 'video');
    const mappedReels: Reel[] = videoPosts.map((vp) => {
      const cleanId = vp.id.replace(/^reel-/, '').replace(/^post-/, '');
      const normalizedReelId = vp.id.startsWith('reel-') ? vp.id : `reel-${cleanId}`;
      const isSaved = Boolean(
        userSavedSet.has(vp.id) ||
        userSavedSet.has(cleanId) ||
        userSavedSet.has(normalizedReelId) ||
        vp.isSaved
      );

      return {
        id: normalizedReelId,
        userId: vp.userId,
        authorId: vp.authorId || vp.userId,
        creatorId: vp.creatorId || vp.userId,
        username: vp.username,
        userAvatar: vp.userAvatar,
        isVerified: vp.isVerified,
        videoUrl: vp.mediaUrl,
        downloadURL: vp.downloadURL || vp.mediaUrl,
        thumbnailUrl: vp.thumbnailUrl,
        caption: vp.caption,
        category: vp.category,
        audioTitle: vp.audioTitle || 'Original Audio',
        audioArtist: vp.audioArtist || vp.username,
        audioUrl: vp.audioUrl,
        audioCover: vp.audioCover,
        language: vp.language,
        likesCount: vp.likesCount || 0,
        commentsCount: (vp.comments || []).length,
        sharesCount: 0,
        isLiked: Boolean(vp.isLiked),
        likedBy: vp.likedBy || [],
        isSaved,
        comments: vp.comments || [],
        tags: vp.tags || [],
        timestamp: vp.timestamp || 'Recently',
        createdAt: vp.createdAt,
        createdAtIso: vp.createdAtIso,
        userEmail: vp.userEmail,
        privacy: vp.privacy,
        isPrivate: vp.isPrivate,
        isUserCreated: vp.isUserCreated ?? true,
      };
    });

    // Also check local reel uploads
    let localReels: Reel[] = [];
    try {
      const rawReels = localStorage.getItem('jhalak_uploaded_reels_v1');
      if (rawReels) {
        const parsed = JSON.parse(rawReels);
        if (Array.isArray(parsed)) {
          localReels = parsed.filter(isRealReel);
        }
      }
    } catch {
      // safe
    }

    // Build a unique, deduplicated map of reels where live Supabase engagement stats win
    const reelMap = new Map<string, Reel>();
    const seenMediaUrls = new Set<string>();
    const FALLBACK_URL =
      'https://assets.mixkit.co/videos/preview/mixkit-young-woman-skater-performing-a-trick-in-a-skatepark-42861-large.mp4';

    const addReelIfUnique = (rawReel: Reel, isFromLiveDb: boolean) => {
      const r = ensurePermanentReelOnReload(rawReel);
      if (!r || !r.id || moderationService.isPermanentlyDeleted(r.id)) return;
      const cleanId = getCanonicalMediaId(r.id);
      const rawId = String(r.id).trim();
      const vUrl = String(r.videoUrl || r.downloadURL || '').trim();

      const existing = reelMap.get(rawId) || (cleanId ? reelMap.get(cleanId) : undefined);
      if (existing) {
        // Merge permanent HTTPS cloud/server URL from Firestore if existing entry only had a blob/relative URL
        const betterUrl = [r.downloadURL, r.videoUrl]
          .map((u) => normalizePlayableUrl(u))
          .find(
            (u) =>
              typeof u === 'string' &&
              !u.startsWith('blob:') &&
              !u.includes('localhost') &&
              !u.includes('127.0.0.1') &&
              (u.startsWith('https://') || u.startsWith('/api/media/'))
          );
        if (
          betterUrl &&
          (!existing.downloadURL ||
            existing.downloadURL.startsWith('blob:') ||
            (!existing.downloadURL.startsWith('https://') && betterUrl.startsWith('https://')))
        ) {
          existing.downloadURL = betterUrl;
          existing.videoUrl = betterUrl;
        }
        // Always update likes/likedBy/comments from authoritative live DB rows so stale local cache never wins
        if (isFromLiveDb) {
          existing.isLiked = r.isLiked;
          existing.likesCount = r.likesCount;
          existing.likedBy = r.likedBy;
          existing.comments = r.comments;
          existing.commentsCount = r.commentsCount;
        }
        return;
      }

      // Only deduplicate by URL for non-user-created items so newly uploaded videos are never dropped
      if (!r.isUserCreated && vUrl && vUrl !== FALLBACK_URL && seenMediaUrls.has(vUrl)) {
        return;
      }

      reelMap.set(rawId, { ...r });
      if (cleanId) reelMap.set(cleanId, reelMap.get(rawId)!);
      if (vUrl && vUrl !== FALLBACK_URL) seenMediaUrls.add(vUrl);
    };

    // First add local session reels (keeps immediate video previews)
    localReels.forEach((r) => addReelIfUnique(r, false));
    // Then merge live Supabase reels (updates permanent URLs and authoritative like/comment state)
    mappedReels.forEach((r) => addReelIfUnique(r, true));

    const finalReels = Array.from(new Set(reelMap.values()))
      .filter((r) => !moderationService.isPermanentlyDeleted(r.id))
      .map((r) => {
        const sanitized = ensurePermanentReelOnReload(r);
        const cId = getCanonicalMediaId(sanitized.id);
        const resolved = resolveLikeState(
          sanitized.id,
          Array.isArray(sanitized.likedBy) ? sanitized.likedBy : undefined,
          sanitized.likesCount || 0,
          Boolean(sanitized.isLiked)
        );
        const saved = Boolean(
          userSavedSet.has(sanitized.id) ||
          userSavedSet.has(cId) ||
          sanitized.isSaved
        );
        return resolved.isLiked === sanitized.isLiked &&
          resolved.likesCount === sanitized.likesCount &&
          saved === sanitized.isSaved
          ? sanitized
          : { ...sanitized, isLiked: resolved.isLiked, likesCount: resolved.likesCount, isSaved: saved };
      });
    finalReels.sort((a, b) => getItemTimestamp(b) - getItemTimestamp(a));
    setReels(finalReels);
  };
  syncPostsAndReelsRef.current = syncPostsAndReels;

  // Google Play Store Policy Deep Linking: auto-open Privacy Policy, Terms, or Account Deletion
  useEffect(() => {
    try {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      const page = params.get('page') || params.get('tab') || params.get('view');
      if (page === 'privacy' || page === 'privacy-policy') {
        setLegalModalTab('privacy');
        setIsLegalModalOpen(true);
      } else if (page === 'terms' || page === 'terms-of-service') {
        setLegalModalTab('terms');
        setIsLegalModalOpen(true);
      } else if (page === 'ugc' || page === 'community-guidelines') {
        setLegalModalTab('ugc');
        setIsLegalModalOpen(true);
      } else if (page === 'delete-account' || page === 'delete-data' || page === 'account-deletion') {
        setIsAccountDeletionModalOpen(true);
      }
    } catch {
      // safe fallback
    }
  }, []);

  // Initial load of users & friends from Firestore
  useEffect(() => {
    loadUsersFromFirestore().then((users) => {
      if (users && users.length > 0) {
        setSearchableUsers(users);
      }
    });
  }, []);

  // Feed Pull-To-Refresh for video reels: reloads latest posts & reels directly from Firestore silently
  const handleRefreshFeed = async () => {
    setIsRefreshingFeed(true);
    try {
      await testConnection();
      const [freshPosts, freshUsers] = await Promise.all([
        loadPostsFromFirestore(),
        loadUsersFromFirestore(),
      ]);
      if (freshPosts && freshPosts.length > 0) {
        syncPostsAndReels(freshPosts);
      }
      if (freshUsers && freshUsers.length > 0) {
        setSearchableUsers(freshUsers);
      }
    } catch {
      // Quiet reload without intrusive toast popups
    } finally {
      setTimeout(() => {
        setIsRefreshingFeed(false);
      }, 500);
    }
  };

  // Gesture Handling: Right-to-Left Swipe from Home to Reels & Pull-To-Refresh
  const handleHomeTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      touchStartPosRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        time: Date.now(),
      };
    }
  };

  const handleHomeTouchMove = () => {
    // Dedicated standard scrolling on home feed without pull-to-refresh interference
  };

  const handleHomeTouchEnd = (e: React.TouchEvent) => {
    if (e.changedTouches.length === 1) {
      const endX = e.changedTouches[0].clientX;
      const endY = e.changedTouches[0].clientY;
      const deltaX = endX - touchStartPosRef.current.x;
      const deltaY = endY - touchStartPosRef.current.y;

      // Right-to-left swipe from Home to open Reels
      if (deltaX < -110 && Math.abs(deltaY) < 28 && Math.abs(deltaX) > Math.abs(deltaY) * 2.5) {
        setCurrentTab('reels');
        return;
      }
    }
  };

  // Sync dark mode class on <html>
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      try {
        safeSetItem('ig_theme', 'dark');
      } catch {
        // quota handled
      }
    } else {
      document.documentElement.classList.remove('dark');
      try {
        safeSetItem('ig_theme', 'light');
      } catch {
        // quota handled
      }
    }
  }, [darkMode]);

  // Persist feed posts safely with try-catch
  useEffect(() => {
    try {
      safeSetItem('ig_feed_posts', JSON.stringify(posts));
    } catch {
      // Gracefully handled without warning banner
    }
  }, [posts]);

  // Persist reels safely with try-catch
  useEffect(() => {
    try {
      safeSetItem('ig_reels', JSON.stringify(reels));
    } catch {
      // Gracefully handled without warning banner
    }
  }, [reels]);

  // Persist current user and profile posts safely with try-catch
  useEffect(() => {
    try {
      safeSetItem('ig_current_user', JSON.stringify(currentUser));
      if (currentUser.id) {
        const postsToSync = (currentUser.userPosts || currentUser.posts || []).filter(
          (p) => p && p.id && !moderationService.isPermanentlyDeleted(p.id)
        );
        safeSetItem(`ig_user_posts_${currentUser.id}`, JSON.stringify(postsToSync));
        if (currentUser.username) {
          safeSetItem(`ig_user_posts_${currentUser.username}`, JSON.stringify(postsToSync));
        }
      }
    } catch {
      // Gracefully handled without warning banner
    }
  }, [currentUser]);

  // Persist conversations safely with try-catch
  useEffect(() => {
    try {
      safeSetItem('ig_conversations', JSON.stringify(conversations));
    } catch {
      // Gracefully handled without warning banner
    }
  }, [conversations]);

  // Subscribe to real-time Supabase conversations for authenticated user only
  useEffect(() => {
    if (!isAuthenticated || !currentUser?.id) return;
    const unsub = subscribeToFirestoreConversations(
      currentUser.id,
      currentUser.username,
      (firestoreConvs) => {
        if (firestoreConvs) {
          setConversations(firestoreConvs);
        }
      }
    );
    return () => unsub();
  }, [isAuthenticated, currentUser?.id, currentUser?.username]);

  // Persist stories safely with try-catch
  useEffect(() => {
    try {
      safeSetItem('ig_stories', JSON.stringify(stories));
    } catch {
      // Gracefully handled without warning banner
    }
  }, [stories]);

  // Open Immersive Full-Screen Media Viewer
  const handleOpenFullScreen = (post: Post, postList?: Post[], fromOwnProfile = false) => {
    const list = postList && postList.length > 0 ? postList : sortedFeedPosts;
    const isVideoItem = (item?: Post | null): boolean => {
      if (!item) return false;
      if (item.mediaType === 'video') return true;
      const url = String(item.mediaUrl || item.downloadURL || (item as any).videoUrl || '');
      return (
        Boolean((item as any).videoUrl) ||
        /\.(mp4|webm|mov|m4v|3gp)(\?|$)/i.test(url) ||
        String(item.id || '').startsWith('reel-')
      );
    };

    const normalizeViewerPost = (item: Post, notifyIfFallback = false): Post => {
      const isVid = isVideoItem(item);
      if (!isVid) return item;

      const cleanId = getCanonicalMediaId(item.id) || item.id;
      const rawMedia = String(item.mediaUrl || '').trim();
      const rawDownload = String(item.downloadURL || '').trim();
      const rawVideo = String((item as any).videoUrl || '').trim();

      const normMedia = normalizePlayableUrl(rawMedia);
      const normDownload = normalizePlayableUrl(rawDownload);
      const normVideo = normalizePlayableUrl(rawVideo);

      const validPermanent = [normDownload, normMedia, normVideo].find(
        (u) => Boolean(u) && !u.startsWith('blob:')
      );
      const fallbackWebm = `/api/media/${cleanId}.webm`;
      const resolvedUrl = validPermanent || fallbackWebm;

      const mediaMissingOrBlob = !rawMedia || rawMedia.startsWith('blob:');
      const downloadMissingOrBlob = !rawDownload || rawDownload.startsWith('blob:');

      if (mediaMissingOrBlob || downloadMissingOrBlob) {
        if (notifyIfFallback) {
          console.warn('[JhalakReels] Profile/Feed thumbnail missing or blob URL; applying fallback:', {
            postId: item.id,
            rawMedia,
            rawDownload,
            resolvedUrl,
          });
          if (!validPermanent) {
            showToast('Video URL missing/blob — /api/media fallback se chalu ho raha hai 🎬');
          }
        }
        return {
          ...item,
          mediaType: 'video',
          mediaUrl: mediaMissingOrBlob ? resolvedUrl : normMedia,
          downloadURL: downloadMissingOrBlob ? resolvedUrl : normDownload,
        };
      }

      return item.mediaType === 'video' ? item : { ...item, mediaType: 'video' };
    };

    const normalizedPost = normalizeViewerPost(post, true);
    const isVideo = isVideoItem(normalizedPost);

    // If opening a video reel, ensure the viewer scrolls seamlessly across all video reels starting at that exact video
    let targetList = list;
    if (isVideo) {
      const videoItems = list.filter((p) => isVideoItem(p));
      if (videoItems.some((p) => isSameMediaId(p.id, normalizedPost.id))) {
        targetList = videoItems;
      }
    }

    const updatedList = targetList.map((p) => {
      const norm = normalizeViewerPost(p, false);
      if (isSameMediaId(p.id, normalizedPost.id)) {
        return {
          ...norm,
          mediaUrl: normalizedPost.mediaUrl || norm.mediaUrl,
          downloadURL: normalizedPost.downloadURL || norm.downloadURL,
        };
      }
      return norm;
    });

    const matchedTarget = updatedList.find((p) => isSameMediaId(p.id, normalizedPost.id));
    const finalList = matchedTarget ? updatedList : [normalizedPost, ...updatedList];
    const initialId = matchedTarget ? matchedTarget.id : normalizedPost.id;

    pauseAllMedia();
    setFullScreenViewerState({
      isOpen: true,
      initialPostId: initialId,
      posts: finalList,
      fromOwnProfile,
    });
  };

  // Immediately redirect to full-screen ReelsView for short video post (or Watch Player for Long Video)
  const handleOpenReelFromPost = (post: Post) => {
    pauseAllMedia();
    if (post.videoType === 'long') {
      setActiveLongVideoPost(post);
      return;
    }
    const cleanPostId = getCanonicalMediaId(post.id) || post.id;
    const rawDownload = String(post.downloadURL || '').trim();
    const rawMedia = String(post.mediaUrl || '').trim();
    const rawVideo = String((post as any).videoUrl || '').trim();

    const normDownload = normalizePlayableUrl(rawDownload);
    const normMedia = normalizePlayableUrl(rawMedia);
    const normVideo = normalizePlayableUrl(rawVideo);

    const validPermanent = [normDownload, normMedia, normVideo].find(
      (u) => Boolean(u) && !u.startsWith('blob:')
    );
    const fallbackWebm = `/api/media/${cleanPostId}.webm`;
    const permanentUrl = validPermanent || fallbackWebm;

    if (
      !rawMedia ||
      rawMedia.startsWith('blob:') ||
      !rawDownload ||
      rawDownload.startsWith('blob:')
    ) {
      console.warn('[JhalakReels] handleOpenReelFromPost fallback applied:', {
        postId: post.id,
        rawMedia,
        rawDownload,
        permanentUrl,
      });
      if (!validPermanent) {
        showToast('Video URL missing/blob — /api/media fallback se chalu ho raha hai 🎬');
      }
    }

    // Check if matching reel exists
    const matchedReel = reels.find(
      (r) =>
        r.id === post.id ||
        r.id === `reel-${post.id}` ||
        r.id === `reel-${cleanPostId}` ||
        (typeof r.id === 'string' && getCanonicalMediaId(r.id) === cleanPostId) ||
        (permanentUrl && (r.videoUrl === permanentUrl || r.downloadURL === permanentUrl))
    );

    const activeReelId = matchedReel ? matchedReel.id : (post.id.startsWith('reel-') ? post.id : `reel-${cleanPostId}`);

    if (matchedReel) {
      if (
        !matchedReel.videoUrl ||
        matchedReel.videoUrl.startsWith('blob:') ||
        !matchedReel.downloadURL ||
        matchedReel.downloadURL.startsWith('blob:')
      ) {
        setReels((prev) =>
          prev.map((r) =>
            r.id === matchedReel.id
              ? {
                  ...r,
                  videoUrl: permanentUrl,
                  downloadURL: normDownload && !normDownload.startsWith('blob:') ? normDownload : permanentUrl,
                }
              : r
          )
        );
      }
    } else {
      const newReelObj: Reel = {
        id: activeReelId,
        userId: post.userId || currentUser.id,
        username: post.username || currentUser.username,
        userAvatar: post.userAvatar || currentUser.avatar,
        videoUrl: permanentUrl,
        downloadURL: normDownload && !normDownload.startsWith('blob:') ? normDownload : permanentUrl,
        thumbnailUrl: post.thumbnailUrl && !post.thumbnailUrl.startsWith('blob:') ? post.thumbnailUrl : '',
        caption: post.caption || '',
        category: post.category || 'Vlogging',
        audioTitle: post.audioTitle || 'Original Audio',
        audioArtist: post.username,
        likesCount: post.likesCount || 0,
        commentsCount: post.commentsCount || (post.comments || []).length || 0,
        sharesCount: 0,
        isLiked: Boolean(post.isLiked),
        isSaved: Boolean(post.isSaved),
        comments: post.comments || [],
        tags: post.tags || [],
        timestamp: post.timestamp || 'Recently',
      };
      setReels((prev) => [newReelObj, ...prev.filter((r) => r.id !== newReelObj.id)]);
    }

    setTargetReelId(activeReelId);
    setSelectedPostDetail(null);
    setFullScreenViewerState(null);
    setIsSearchOverlayOpen(false);
    setCurrentTab('reels');
    window.scrollTo({ top: 0, behavior: 'instant' as any });
  };

  // Toggle Like Handler (optimistic with Supabase persistence & rollback ONLY on DB failure)
  const handleToggleLike = (postId: string) => {
    if (!isAuthenticated) {
      handleTriggerGoogleAuth();
      return;
    }

    const post = posts.find((p) => p.id === postId || isSameMediaId(p.id, postId));
    const targetId = post?.id || postId;
    const cleanId = getCanonicalMediaId(targetId);
    const prevLiked = Boolean(post?.isLiked);
    const prevLikesCount = Math.max(0, post?.likesCount || 0);
    const prevLikedBy = Array.isArray(post?.likedBy) ? [...post.likedBy] : undefined;
    const nextLiked = !prevLiked;
    const nextLikesCount = nextLiked ? prevLikesCount + 1 : Math.max(0, prevLikesCount - 1);
    const activeId = auth.currentUser?.uid || currentUser.id;
    const cacheKey = `ig_user_likes_${currentUser.id || 'me'}`;

    const applyLikeToState = (
      isLikedValue: boolean,
      likesCountValue: number,
      likedByValue?: string[]
    ) => {
      setPosts((prev) =>
        prev.map((p) =>
          isSameMediaId(p.id, targetId)
            ? {
                ...p,
                isLiked: isLikedValue,
                likesCount: likesCountValue,
                ...(likedByValue ? { likedBy: likedByValue } : {}),
              }
            : p
        )
      );
      setReels((prev) =>
        prev.map((r) =>
          isSameMediaId(r.id, targetId)
            ? {
                ...r,
                isLiked: isLikedValue,
                likesCount: likesCountValue,
                ...(likedByValue ? { likedBy: likedByValue } : {}),
              }
            : r
        )
      );
      setSelectedPostDetail((prev) =>
        prev && isSameMediaId(prev.id, targetId)
          ? {
              ...prev,
              isLiked: isLikedValue,
              likesCount: likesCountValue,
              ...(likedByValue ? { likedBy: likedByValue } : {}),
            }
          : prev
      );
      setFullScreenViewerState((prev) =>
        prev && prev.isOpen
          ? {
              ...prev,
              posts: prev.posts.map((p) =>
                isSameMediaId(p.id, targetId)
                  ? {
                      ...p,
                      isLiked: isLikedValue,
                      likesCount: likesCountValue,
                      ...(likedByValue ? { likedBy: likedByValue } : {}),
                    }
                  : p
              ),
            }
          : prev
      );
    };

    const writeLocalLikeCache = (liked: boolean) => {
      try {
        const raw = localStorage.getItem(cacheKey);
        const list = raw ? JSON.parse(raw) : [];
        let updated = Array.isArray(list) ? list : [];
        if (liked) {
          updated = Array.from(new Set([...updated, targetId, cleanId]));
        } else {
          updated = updated.filter(
            (id: string) => id !== targetId && id !== cleanId && !isSameMediaId(id, targetId)
          );
        }
        localStorage.setItem(cacheKey, JSON.stringify(updated));
      } catch {}
    };

    likeOverridesRef.current.set(cleanId, {
      isLiked: nextLiked,
      likesCount: nextLikesCount,
      ts: Date.now(),
      inFlight: true,
    });
    const optimisticLikedBy = prevLikedBy
      ? Array.from(
          nextLiked
            ? new Set([...prevLikedBy, activeId])
            : new Set(prevLikedBy.filter((id) => id !== activeId && id !== currentUser.id))
        )
      : undefined;
    applyLikeToState(nextLiked, nextLikesCount, optimisticLikedBy);

    if (post && nextLiked) {
      const cat = post.category || inferCategory(post);
      recommendationEngine.recordInteraction(cat, 'like', post.id);
      recommendationEngine.recordLanguageInteraction(inferLanguage(post), 'like');
    }

    toggleLikeInFirestore(targetId, nextLiked, activeId, currentUser.username)
      .then((res) => {
        if (res && res.ok) {
          const finalCount = typeof res.likesCount === 'number' ? res.likesCount : nextLikesCount;
          const finalLikedBy = res.likedBy || optimisticLikedBy;
          likeOverridesRef.current.set(cleanId, {
            isLiked: nextLiked,
            likesCount: finalCount,
            ts: Date.now(),
            inFlight: false,
          });
          applyLikeToState(nextLiked, finalCount, finalLikedBy);
          writeLocalLikeCache(nextLiked);

          if (post && nextLiked) {
            const authorUsername = (post.username || '').replace(/^@/, '').toLowerCase().trim();
            const currentClean = (currentUser.username || '').replace(/^@/, '').toLowerCase().trim();
            if (post.userId && activeId && post.userId !== activeId) {
              recordCreatorCoinEvent({
                creatorUserId: post.userId,
                actorUserId: activeId,
                postId: cleanId || targetId,
                eventType: 'like',
                videoType: post.mediaType === 'video' ? (post.videoType === 'long' ? 'video' : 'reel') : 'post',
                videoTitle: (post.title || post.caption || '').slice(0, 120),
                thumbnailUrl: post.thumbnailUrl,
                idempotencyKey: `like:${activeId}:${cleanId || targetId}`,
              }).catch(() => {});
            }
            if (authorUsername && authorUsername !== currentClean) {
              createNotificationInFirestore({
                recipientUsername: authorUsername,
                recipientUserId: post.userId,
                senderUsername: currentUser.username,
                senderUserId: currentUser.id,
                senderAvatar: currentUser.avatar,
                type: 'like',
                title: `@${currentUser.username.replace(/^@/, '')} liked your ${post.mediaType === 'video' ? 'video reel' : 'post'}`,
                description: post.caption ? `Liked: "${post.caption}"` : 'Liked your video in Reels',
                postId: post.id,
              }).catch(() => {});
            }
          }
          return;
        }

        // Roll back cleanly ONLY when the Supabase request actually fails
        likeOverridesRef.current.delete(cleanId);
        applyLikeToState(prevLiked, prevLikesCount, prevLikedBy);
        writeLocalLikeCache(prevLiked);
        showToast(res?.error?.message || 'Could not save like. Please try again.');
      })
      .catch(() => {
        likeOverridesRef.current.delete(cleanId);
        applyLikeToState(prevLiked, prevLikesCount, prevLikedBy);
        writeLocalLikeCache(prevLiked);
        showToast('Network error while saving like.');
      });
  };

  // Toggle Save Handler
  const handleToggleSave = (postId: string) => {
    if (!isAuthenticated) {
      handleTriggerGoogleAuth();
      return;
    }

    const post = posts.find((p) => p.id === postId);
    const nextSaved = post ? !post.isSaved : true;
    const cleanId = getCanonicalMediaId(postId);

    try {
      const activeId = currentUser.id || localStorage.getItem('ig_current_user_id') || 'me';
      const cacheKey = `ig_user_saved_${activeId}`;
      const raw = localStorage.getItem(cacheKey);
      const list = raw ? JSON.parse(raw) : [];
      let updated = Array.isArray(list) ? list : [];
      if (nextSaved) {
        updated = Array.from(new Set([...updated, postId, cleanId]));
      } else {
        updated = updated.filter((id: string) => !isSameMediaId(id, postId));
      }
      localStorage.setItem(cacheKey, JSON.stringify(updated));
    } catch {
      // safe
    }

    if (post && !post.isSaved) {
      const cat = post.category || inferCategory(post);
      recommendationEngine.recordInteraction(cat, 'save', post.id);
    }

    setPosts((prev) =>
      prev.map((post) => {
        if (post.id === postId) {
          const isSaved = !post.isSaved;
          showToast(isSaved ? (t.postSaved || 'Post saved to collection') : (t.postUnsaved || 'Post removed from saved'));
          return { ...post, isSaved };
        }
        return post;
      })
    );

    setReels((prev) =>
      prev.map((reel) => (isSameMediaId(reel.id, postId) ? { ...reel, isSaved: nextSaved } : reel))
    );

    if (selectedPostDetail && selectedPostDetail.id === postId) {
      setSelectedPostDetail((prev) => {
        if (!prev) return null;
        return { ...prev, isSaved: !prev.isSaved };
      });
    }

    if (fullScreenViewerState && fullScreenViewerState.isOpen) {
      setFullScreenViewerState((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          posts: prev.posts.map((p) => (p.id === postId ? { ...p, isSaved: !p.isSaved } : p)),
        };
      });
    }
  };

  // Add Comment to Feed Post
  const handleAddComment = (
    postId: string,
    text: string,
    mediaUrl?: string,
    mediaType?: 'image' | 'gif'
  ) => {
    if (!isAuthenticated) {
      handleTriggerGoogleAuth();
      return;
    }

    // 1. Automatic Text Moderation (Banned Words Filter) for Comments
    const moderationCheck = moderationService.validateContent(text);
    if (!moderationCheck.isValid) {
      showToast('Comment cannot be published. Content violates our community guidelines regarding explicit or inappropriate language.');
      return;
    }

    const post = posts.find((p) => p.id === postId);
    if (post) {
      const cat = post.category || inferCategory(post);
      recommendationEngine.recordInteraction(cat, 'comment', post.id);
    }

    const newComment: Comment = {
      id: `c-${Date.now()}`,
      username: currentUser.username,
      avatar: currentUser.avatar,
      text,
      timestamp: 'Just now',
      likesCount: 0,
      isLiked: false,
      mediaUrl,
      mediaType,
    };

    setPosts((prev) =>
      prev.map((post) => {
        if (post.id === postId) {
          const existingComments = Array.isArray(post.comments) ? post.comments : [];
          return {
            ...post,
            comments: [...existingComments, newComment],
            commentsCount: existingComments.length + 1,
          };
        }
        return post;
      })
    );

    setReels((prev) =>
      prev.map((reel) => {
        if (isSameMediaId(reel.id, postId)) {
          const existingComments = Array.isArray(reel.comments) ? reel.comments : [];
          return {
            ...reel,
            comments: [...existingComments, newComment],
            commentsCount: existingComments.length + 1,
          };
        }
        return reel;
      })
    );

    // Save comment directly to Firestore post document
    addCommentToFirestore(postId, newComment).catch(() => {});

    // Save comment to local storage cache so it persists even on offline or reload
    try {
      const cleanId = postId.replace(/^reel-/, '');
      const cacheKey = `ig_comments_${cleanId}`;
      const raw = localStorage.getItem(cacheKey);
      const list = raw ? JSON.parse(raw) : [];
      const updated = Array.isArray(list) ? [...list, newComment] : [newComment];
      localStorage.setItem(cacheKey, JSON.stringify(updated));
      localStorage.setItem(`ig_comments_${postId}`, JSON.stringify(updated));
    } catch {
      // safe
    }

    if (selectedPostDetail && selectedPostDetail.id === postId) {
      setSelectedPostDetail((prev) => {
        if (!prev) return null;
        const existingComments = Array.isArray(prev.comments) ? prev.comments : [];
        return {
          ...prev,
          comments: [...existingComments, newComment],
        };
      });
    }

    if (fullScreenViewerState && fullScreenViewerState.isOpen) {
      setFullScreenViewerState((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          posts: prev.posts.map((p) => {
            if (p.id !== postId) return p;
            const existingComments = Array.isArray(p.comments) ? p.comments : [];
            return { ...p, comments: [...existingComments, newComment] };
          }),
        };
      });
    }

    showToast(t.commentPosted || 'Comment posted successfully');
  };

  // Feed Recommendation Tuning Handlers
  const handleNotInterestedPost = (postId: string, category?: ContentCategory) => {
    const cat = category || 'Travel';
    recommendationEngine.markNotInterested(postId, cat);
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    showToast(`${t.notInterested} (${t.tunedFeedToast})`);
  };

  const handleShowMorePost = (category?: ContentCategory) => {
    if (category) {
      recommendationEngine.markShowMore(category);
      showToast(`${t.showMoreLikeThis}: ${category} ✨`);
      setPosts((prev) => [...recommendationEngine.sortPosts(prev)]);
    }
  };

  // Sort Feed Posts automatically based on Watch-Time, Followed Friends, Language Engagement, and Moderation Filters
  const sortedFeedPosts = useMemo(() => {
    const uniquePosts = Array.from(new Map(posts.map((p) => [p.id, p])).values());
    const cleanPosts = uniquePosts.filter((p) => {
      if (moderationService.isUserBlocked(p.username) || moderationService.isItemReported(p.id)) {
        return false;
      }
      if (p.privacy === 'private' || p.isPrivate) {
        return (
          isSuperAdmin(currentUser) ||
          isPostOwnedByUser(p, currentUser, auth.currentUser?.uid, auth.currentUser?.email)
        );
      }
      return true;
    });

    // 1. "Following" feed: strictly show posts from followed friends or currentUser
    if (homeFeedFilter === 'following') {
      const followingPosts = cleanPosts.filter((p) => {
        const isSelf =
          (currentUser?.id && p.userId && currentUser.id === p.userId) ||
          (currentUser?.username && p.username &&
            currentUser.username.toLowerCase().replace(/^@/, '').trim() ===
              p.username.toLowerCase().replace(/^@/, '').trim());
        return isSelf || isUserFollowed(p.username, p.userId);
      });
      const sorted = recommendationEngine.sortPosts(followingPosts, currentLanguage);
      return Array.from(new Map(sorted.map((p) => [p.id, p])).values());
    }

    // 2. "For You" (all) feed: strictly newest-first (latest timestamp at the very top)
    const recSorted = recommendationEngine.sortPosts(cleanPosts, currentLanguage);
    const deduped = Array.from(new Map(recSorted.map((p) => [p.id, p])).values());

    if (homeMoodChip === 'All') {
      return deduped;
    }

    const chipKeywords: Record<Exclude<typeof homeMoodChip, 'All'>, string[]> = {
      Bhojpuri: ['bhojpuri'],
      Hindi: ['hindi'],
      Romantic: ['romantic', 'love', 'pyar', 'dil', 'ishq', 'mohabbat'],
      Bhakti: ['bhakti', 'devotional', 'aarti', 'bhajan', 'mahadev', 'shiv', 'ram', 'krishna', 'radhe', 'chhath', 'durga', 'hanuman'],
      Comedy: ['comedy', 'funny', 'joke', 'hasina', 'masti', 'skit', 'laugh'],
    };
    const needles = chipKeywords[homeMoodChip];

    return deduped.filter((p) => {
      const hay = [
        p.language,
        p.category,
        p.title,
        p.caption,
        p.description,
        p.audioTitle,
        p.audioArtist,
        ...(Array.isArray(p.tags) ? p.tags : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return needles.some((k) => hay.includes(k));
    });
  }, [posts, currentUser, blockedVersion, currentLanguage, recsVersion, homeFeedFilter, homeMoodChip, isUserFollowed]);

  // Trending posts for low-follower "Trending in Your Language" discovery card
  const trendingLanguagePosts = useMemo(() => {
    const publicPosts = posts.filter(
      (p) =>
        !(p.privacy === 'private' || p.isPrivate) &&
        !moderationService.isUserBlocked(p.username) &&
        !moderationService.isItemReported(p.id)
    );
    const target = homeMoodChip !== 'All' ? homeMoodChip.toLowerCase() : (currentLanguage || '').toLowerCase();
    const matched = target
      ? publicPosts.filter((p) =>
          [p.language, p.category, p.title, p.caption, p.audioTitle, ...(p.tags || [])]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(target)
        )
      : [];
    const pool = matched.length > 0 ? matched : publicPosts;
    return [...pool]
      .sort((a, b) => (b.viewsCount || 0) + (b.likesCount || 0) * 5 - ((a.viewsCount || 0) + (a.likesCount || 0) * 5))
      .slice(0, 6);
  }, [posts, homeMoodChip, currentLanguage, blockedVersion]);

  const showLowFollowerDiscovery =
    (currentUser?.followersCount ?? 0) < 500 ||
    Object.values(followedUsers).filter(Boolean).length < 5;

  // Interleave Google AdMob / AdSense Native Video Ads between feed posts (rotating every 3-4 posts)
  const feedItemsWithAds = useMemo(() => {
    const nativeAds = adMobService.getNativeFeedAds();
    return adMobService.insertNativeAds(sortedFeedPosts, nativeAds, ADMOB_CONFIG.FEED_AD_INTERVAL);
  }, [sortedFeedPosts, blockedVersion]);

  // Comprehensive searchable users list (strictly genuinely registered users from Firestore & content creators)
  const allSearchableUsers = useMemo<User[]>(() => {
    const userMap = new Map<string, User>();
    const seenIds = new Set<string>();

    const isDummyOrGuest = (u: { id?: string; username?: string }) => {
      const id = String(u?.id || '').toLowerCase().trim();
      const uname = String(u?.username || '').toLowerCase().replace(/^@/, '').trim();
      return (
        !id ||
        !uname ||
        id === 'guest' ||
        id === 'guest_user' ||
        id === 'guest-user' ||
        id.startsWith('guest_') ||
        id.startsWith('guest-') ||
        uname === 'guest' ||
        uname === 'guest_user' ||
        uname === 'guest-user' ||
        uname.startsWith('guest_') ||
        uname.startsWith('guest-') ||
        uname === 'demo' ||
        uname === 'demo_user' ||
        uname.startsWith('mock') ||
        uname.startsWith('dummy') ||
        id.startsWith('mock') ||
        id.startsWith('dummy') ||
        id === 'user-me' ||
        uname === 'you'
      );
    };

    const addUser = (u: User) => {
      if (!u || isDummyOrGuest(u)) return;
      const cleanUname = (u.username || '').toLowerCase().replace(/^@/, '').trim();
      const id = String(u.id || '').trim();
      if (!cleanUname && !id) return;
      if (id && seenIds.has(id)) return;
      if (cleanUname && userMap.has(cleanUname)) return;

      if (id) seenIds.add(id);
      if (cleanUname) {
        userMap.set(cleanUname, u);
      } else if (id) {
        userMap.set(id, u);
      }
    };

    // 1. Current user (ONLY if not a guest or dummy account)
    if (currentUser?.username || currentUser?.id) {
      if (!isDummyOrGuest(currentUser)) {
        addUser(currentUser);
      }
    }

    // 2. Firestore genuinely registered users & friends
    (searchableUsers || []).forEach(addUser);

    // 3. Genuine Creators from posts & reels
    posts.forEach((p) => {
      const uname = (p.username || '').toLowerCase().replace(/^@/, '').trim();
      const pUserId = String(p.userId || '').trim();
      if (isDummyOrGuest({ id: pUserId, username: uname })) return;
      if ((uname && userMap.has(uname)) || (pUserId && seenIds.has(pUserId))) return;
      addUser({
        id: p.userId || `user-${uname}`,
        username: p.username,
        name: p.username.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        avatar: p.userAvatar || `https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400`,
        bio: p.caption ? p.caption.slice(0, 80) : '',
        followersCount: 120,
        followingCount: 45,
        postsCount: 1,
        isVerified: Boolean(p.isVerified),
      });
    });

    reels.forEach((r) => {
      const uname = (r.username || '').toLowerCase().replace(/^@/, '').trim();
      const rUserId = String(r.userId || '').trim();
      if (isDummyOrGuest({ id: rUserId, username: uname })) return;
      if ((uname && userMap.has(uname)) || (rUserId && seenIds.has(rUserId))) return;
      addUser({
        id: r.userId || `user-${uname}`,
        username: r.username,
        name: r.username.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        avatar: r.userAvatar || `https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400`,
        bio: r.caption ? r.caption.slice(0, 80) : '',
        followersCount: 350,
        followingCount: 80,
        postsCount: 1,
        isVerified: Boolean(r.isVerified),
      });
    });

    return Array.from(userMap.values());
  }, [currentUser, searchableUsers, posts, reels]);

  // Derive real suggested creators & friends from registered users & posts (strictly no mock or guest accounts)
  const suggestedCreators = useMemo(() => {
    const creatorMap = new Map<
      string,
      { id: string; username: string; name?: string; avatar: string; subtitle?: string }
    >();
    const seenIds = new Set<string>();

    const isDummyOrGuest = (u: { id?: string; username?: string }) => {
      const id = String(u?.id || '').toLowerCase().trim();
      const uname = String(u?.username || '').toLowerCase().replace(/^@/, '').trim();
      return (
        !id ||
        !uname ||
        id === 'guest' ||
        id === 'guest_user' ||
        id === 'guest-user' ||
        id.startsWith('guest_') ||
        id.startsWith('guest-') ||
        uname === 'guest' ||
        uname === 'guest_user' ||
        uname === 'guest-user' ||
        uname.startsWith('guest_') ||
        uname.startsWith('guest-') ||
        uname === 'demo' ||
        uname === 'demo_user' ||
        uname.startsWith('mock') ||
        uname.startsWith('dummy') ||
        id.startsWith('mock') ||
        id.startsWith('dummy') ||
        id === 'user-me' ||
        uname === 'you'
      );
    };

    const currentClean = (currentUser?.username || '').toLowerCase().replace(/^@/, '').trim();
    const currentId = String(currentUser?.id || '').trim();
    if (currentId) seenIds.add(currentId);

    const addCreator = (item: { id: string; username: string; name?: string; avatar: string; subtitle?: string }) => {
      if (isDummyOrGuest(item)) return;
      const uname = (item.username || '').toLowerCase().replace(/^@/, '').trim();
      const uid = String(item.id || '').trim();
      if (!uname || uname === currentClean || uname === 'you' || uname === 'user-me') return;
      if (uid && (uid === currentId || uid === 'user-me' || seenIds.has(uid))) return;
      if (creatorMap.has(uname)) return;

      if (uid) seenIds.add(uid);
      creatorMap.set(uname, item);
    };

    // 1. Primary: Display registered users from Cloud Firestore
    (searchableUsers || []).forEach((u) => {
      if (isDummyOrGuest(u)) return;
      addCreator({
        id: u.id || u.username,
        username: u.username,
        name: u.name || u.username,
        avatar: u.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150',
        subtitle: u.followersCount ? `${u.followersCount} followers` : 'Friend on Jhalak',
      });
    });

    // 2. Creators from posts & reels
    posts.forEach((p) => {
      const uname = (p.username || '').toLowerCase().replace(/^@/, '').trim();
      const pUserId = String(p.userId || '').trim();
      if (isDummyOrGuest({ id: pUserId, username: uname })) return;
      addCreator({
        id: p.userId || p.username,
        username: p.username,
        name: p.username,
        avatar: p.userAvatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150',
        subtitle: `Shared ${p.category || 'Reels'}`,
      });
    });

    return Array.from(creatorMap.values()).slice(0, 10);
  }, [searchableUsers, posts, currentUser.username, currentUser.id]);

  // Clean Reels filtered against Blocked creators, Reported content, Private reels, and Duplicate IDs/Videos
  const unblockedReels = useMemo(() => {
    const seenIds = new Set<string>();
    const seenUrls = new Set<string>();
    const unique: Reel[] = [];

    for (const r of reels) {
      if (!r || !r.id) continue;
      if (moderationService.isUserBlocked(r.username) || moderationService.isItemReported(r.id)) {
        continue;
      }
      if (r.privacy === 'private' || r.isPrivate) {
        const isOwner =
          isSuperAdmin(currentUser) ||
          isPostOwnedByUser(r, currentUser, auth.currentUser?.uid, auth.currentUser?.email);
        if (!isOwner) continue;
      }

      const rawId = String(r.id).trim();
      const cleanId = rawId.replace(/^reel-/, '').replace(/^post-/, '').trim();
      const vUrl = String(r.videoUrl || r.downloadURL || '').trim();
      const FALLBACK_URL =
        'https://assets.mixkit.co/videos/preview/mixkit-young-woman-skater-performing-a-trick-in-a-skatepark-42861-large.mp4';

      // Deduplicate by ID and cleanId
      if (seenIds.has(rawId) || (cleanId && seenIds.has(cleanId))) {
        continue;
      }
      // Only deduplicate by URL for non-user-created items
      if (!r.isUserCreated && vUrl && vUrl !== FALLBACK_URL && seenUrls.has(vUrl)) {
        continue;
      }

      if (rawId) seenIds.add(rawId);
      if (cleanId) seenIds.add(cleanId);
      if (vUrl && vUrl !== FALLBACK_URL) seenUrls.add(vUrl);
      unique.push(r);
    }

    return unique.sort((a, b) => getItemTimestamp(b) - getItemTimestamp(a));
  }, [reels, currentUser, blockedVersion]);

  // Safety & Moderation Handlers
  const handleReportSubmitted = (id: string, reason: string = 'Inappropriate Content') => {
    const post = posts.find((p) => p.id === id) || reels.find((r) => r.id === id);
    moderationService.reportItem({
      id,
      type: 'post',
      username: post ? post.username : '',
      reason,
    });
    setPosts((prev) => prev.filter((p) => p.id !== id));
    setReels((prev) => prev.filter((r) => r.id !== id));
    setBlockedVersion((v) => v + 1);
    showToast('Thank you for reporting. This content has been submitted for review and hidden from your feed.');
  };

  const handleOpenReportPostModal = (post: Post) => {
    setReportTarget({
      id: post.id,
      type: 'post',
      username: post.username,
      caption: post.caption,
      mode: 'report',
    });
  };

  const handleOpenBlockUserModal = (username: string, caption?: string) => {
    const clean = username.toLowerCase().replace(/^@/, '').trim();
    setReportTarget({
      id: 'user-' + clean,
      type: 'post',
      username: clean,
      caption,
      mode: 'block',
    });
  };

  // Quick Report Handler for Feed 3-dots menu
  const handleQuickReportPost = (post: Post, reason: string = 'Inappropriate content') => {
    moderationService.reportItem({
      id: post.id,
      type: 'post',
      username: post.username,
      reason,
    });
    setPosts((prev) => prev.filter((p) => p.id !== post.id));
    setReels((prev) => prev.filter((r) => r.id !== post.id));
    setBlockedVersion((v) => v + 1);
    showToast(`Report received. Post by @${post.username} hidden from your feed 🛡️`);
  };

  const handleUserBlocked = (username: string) => {
    const clean = (username || '').toLowerCase().replace(/^@/, '').trim();
    moderationService.blockUser(clean);
    setPosts((prev) => prev.filter((p) => (p.username || '').toLowerCase().replace(/^@/, '').trim() !== clean));
    setReels((prev) => prev.filter((r) => (r.username || '').toLowerCase().replace(/^@/, '').trim() !== clean));
    setBlockedVersion((v) => v + 1);
    showToast(`Blocked @${clean}. Their content has been hidden from your feed 🚫`);
  };

  // 4. Admin Moderation Dashboard Handlers
  const handleAdminKeepPost = (id: string) => {
    moderationService.keepPost(id);
    setBlockedVersion((v) => v + 1);
    showToast('Post reports reset. Post restored to public visibility. ✅');
  };

  const purgeDeletedPostEverywhere = (postId: string, toastText: string) => {
    if (!postId) return;
    const cleanId = getCanonicalMediaId(postId);
    const idVariants = new Set(
      [postId, cleanId, `post-${cleanId}`, `reel-${cleanId}`, `reel-post-${cleanId}`].filter(Boolean)
    );
    const matchesTarget = (item: any) =>
      Boolean(item && item.id && (idVariants.has(item.id) || isSameMediaId(item.id, postId)));

    // 1. Tombstone permanently across all ID variants first so listeners/memos never resurrect it
    try {
      moderationService.deletePostPermanently(postId);
    } catch {}

    // 2. Immediately remove from active feed & reels state synchronously
    setPosts((prev) => prev.filter((p) => !matchesTarget(p)));
    setReels((prev) => prev.filter((r) => !matchesTarget(r)));
    setBlockedVersion((v) => v + 1);

    // 3. Clear from ALL localStorage post/reel/profile/comment/view caches
    try {
      const arrayKeys = new Set<string>([
        'jhalak_uploaded_posts_v1',
        'jhalak_uploaded_reels_v1',
        'ig_posts',
        'ig_feed_posts',
        'ig_reels',
        'ig_explore_posts',
        'ig_saved_posts',
      ]);
      const profileObjectKeys = new Set<string>(['ig_current_user']);

      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        if (key.startsWith('ig_user_posts_')) {
          arrayKeys.add(key);
        } else if (key.startsWith('ig_user_profile_')) {
          profileObjectKeys.add(key);
        }
      }

      arrayKeys.forEach((k) => {
        const stored = localStorage.getItem(k);
        if (!stored) return;
        try {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            const filtered = parsed.filter((p: any) => p && !matchesTarget(p));
            safeSetItem(k, JSON.stringify(filtered));
          }
        } catch {}
      });

      profileObjectKeys.forEach((k) => {
        const stored = localStorage.getItem(k);
        if (!stored) return;
        try {
          const parsed = JSON.parse(stored);
          if (parsed && typeof parsed === 'object') {
            const nextPosts = Array.isArray(parsed.posts)
              ? parsed.posts.filter((p: any) => p && !matchesTarget(p))
              : parsed.posts;
            const nextUserPosts = Array.isArray(parsed.userPosts)
              ? parsed.userPosts.filter((p: any) => p && !matchesTarget(p))
              : parsed.userPosts;
            const countSource = Array.isArray(nextUserPosts)
              ? nextUserPosts
              : Array.isArray(nextPosts)
              ? nextPosts
              : [];
            safeSetItem(
              k,
              JSON.stringify({
                ...parsed,
                posts: nextPosts,
                userPosts: nextUserPosts,
                postsCount: Array.isArray(nextUserPosts) || Array.isArray(nextPosts)
                  ? Math.max(0, countSource.length)
                  : parsed.postsCount,
              })
            );
          }
        } catch {}
      });

      idVariants.forEach((variant) => {
        try {
          localStorage.removeItem(`ig_comments_${variant}`);
        } catch {}
      });

      const viewsRaw = localStorage.getItem('jhalak_reel_views_v1');
      if (viewsRaw) {
        try {
          const viewsMap = JSON.parse(viewsRaw);
          if (viewsMap && typeof viewsMap === 'object') {
            idVariants.forEach((variant) => {
              delete viewsMap[variant];
            });
            safeSetItem('jhalak_reel_views_v1', JSON.stringify(viewsMap));
          }
        } catch {}
      }
    } catch {}

    // 4. Immediately update currentUser and selectedProfileUser posts & counts
    setCurrentUser((prev) => {
      const baseList = Array.isArray(prev.userPosts)
        ? prev.userPosts
        : Array.isArray(prev.posts)
        ? prev.posts
        : [];
      const updatedUserPosts = baseList.filter((p) => !matchesTarget(p));
      return {
        ...prev,
        postsCount: Math.max(0, updatedUserPosts.length),
        posts: updatedUserPosts,
        userPosts: updatedUserPosts,
      };
    });

    setSelectedProfileUser((prev) => {
      if (!prev) return prev;
      const nextPosts = Array.isArray(prev.posts)
        ? prev.posts.filter((p) => !matchesTarget(p))
        : prev.posts;
      const nextUserPosts = Array.isArray(prev.userPosts)
        ? prev.userPosts.filter((p) => !matchesTarget(p))
        : prev.userPosts;
      const countSource = Array.isArray(nextUserPosts)
        ? nextUserPosts
        : Array.isArray(nextPosts)
        ? nextPosts
        : null;
      return {
        ...prev,
        posts: nextPosts,
        userPosts: nextUserPosts,
        postsCount: countSource ? countSource.length : Math.max(0, (prev.postsCount || 0) - 1),
      };
    });

    // 5. Immediately close or update any open full screen viewer or post detail modal
    if (selectedPostDetail && matchesTarget(selectedPostDetail)) {
      setSelectedPostDetail(null);
    }
    if (fullScreenViewerState) {
      const remainingViewerPosts = fullScreenViewerState.posts.filter((p) => !matchesTarget(p));
      if (remainingViewerPosts.length === 0 || isSameMediaId(fullScreenViewerState.initialPostId, postId)) {
        setFullScreenViewerState(null);
      } else {
        setFullScreenViewerState({
          ...fullScreenViewerState,
          posts: remainingViewerPosts,
        });
      }
    }

    // 6. Clean up IndexedDB blob cache & server uploaded media file
    const requesterOwnerId = (auth.currentUser?.uid || currentUser?.id || '').trim();
    const requesterOwnerEmail = (auth.currentUser?.email || currentUser?.email || '').trim().toLowerCase();
    deleteMediaFromIndexedDB(postId).catch(() => {});
    if (cleanId || postId) {
      fetch(`/api/media/${encodeURIComponent(cleanId || postId)}`, {
        method: 'DELETE',
        headers: requesterOwnerId ? { 'X-Owner-Id': requesterOwnerId } : undefined,
      }).catch(() => {});
    }

    // 7. Permanent Cloud Firestore deletion + decrement user post count
    deletePostFromFirestore(postId, requesterOwnerId, requesterOwnerEmail).catch(() => {});
    if (currentUser?.id) {
      decrementUserPostsCount(currentUser.id).catch(() => {});
    }

    try {
      window.dispatchEvent(new CustomEvent('jhalak:post_deleted', { detail: { postId, cleanId } }));
    } catch {}

    showToast(toastText);
  };

  const handleAdminDeletePostPermanently = (id: string) => {
    purgeDeletedPostEverywhere(id, 'Post permanently deleted from Firestore & Jhalak. 🗑️');
  };

  const findPostOrReelRecord = (postId: string): Post | Reel | null => {
    if (!postId) return null;
    const matchIn = (list?: any[]): any => {
      if (!Array.isArray(list)) return null;
      return list.find((item) => item && item.id && isSameMediaId(item.id, postId)) || null;
    };

    const directMatch =
      matchIn(posts) ||
      matchIn(reels) ||
      matchIn(currentUser?.userPosts) ||
      matchIn(currentUser?.posts);
    if (directMatch) return directMatch;

    try {
      const storageKeys = [
        `ig_user_posts_${currentUser?.id || ''}`,
        'jhalak_uploaded_posts_v1',
        'jhalak_uploaded_reels_v1',
      ];
      for (const k of storageKeys) {
        if (!k) continue;
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        const found = matchIn(parsed);
        if (found) return found;
      }
    } catch {}

    return null;
  };

  const handleDeletePost = (
    postId: string,
    context?: { source?: 'profile'; item?: Post | Reel }
  ) => {
    if (!postId) return;

    if (context?.source !== 'profile') {
      showToast('Sirf apni profile ke andar se hi apna video delete kar sakte hain 🔒');
      return;
    }

    if (!isAuthenticated) {
      handleTriggerGoogleAuth();
      return;
    }

    const targetItem = context?.item || findPostOrReelRecord(postId);
    if (!targetItem) {
      showToast('Video record nahi mila ya pehle hi delete ho chuka hai.');
      return;
    }

    const isVerifiedOwner = isPostOwnedByUser(
      targetItem,
      currentUser,
      auth.currentUser?.uid,
      auth.currentUser?.email
    );
    if (!isVerifiedOwner) {
      showToast('Aap kisi doosre user ka video delete nahi kar sakte 🔒');
      return;
    }

    purgeDeletedPostEverywhere(postId, 'Post removed successfully. 🗑️');
  };

  const handleUpdatePostPrivacy = async (postId: string, privacy: 'public' | 'private') => {
    if (!postId) return;
    const cleanId = postId.replace(/^reel-/, '');
    const isPrivate = privacy === 'private';

    // 1. Optimistic update in posts state
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id === postId || p.id === cleanId || p.id === `reel-${cleanId}`) {
          return { ...p, privacy, isPrivate };
        }
        return p;
      })
    );

    // 2. Optimistic update in reels state
    setReels((prev) =>
      prev.map((r) => {
        if (r.id === postId || r.id === cleanId || r.id === `reel-${cleanId}`) {
          return { ...r, privacy, isPrivate };
        }
        return r;
      })
    );

    // 3. Optimistic update in currentUser
    setCurrentUser((prev) => {
      const updateList = (list?: Post[]) =>
        (list || []).map((p) => {
          if (p.id === postId || p.id === cleanId || p.id === `reel-${cleanId}`) {
            return { ...p, privacy, isPrivate };
          }
          return p;
        });
      return {
        ...prev,
        posts: updateList(prev.posts),
        userPosts: updateList(prev.userPosts),
      };
    });

    // 4. Update in local storage caches
    try {
      const targetUserId = currentUser?.id || '';
      const targetUsername = currentUser?.username || '';
      const keys = [
        `ig_user_posts_${targetUserId}`,
        `ig_user_posts_${targetUsername}`,
        'jhalak_uploaded_posts_v1',
        'jhalak_uploaded_reels_v1',
      ];
      keys.forEach((k) => {
        const stored = localStorage.getItem(k);
        if (stored) {
          try {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed)) {
              const updated = parsed.map((p: any) => {
                if (p && (p.id === postId || p.id === cleanId || p.id === `reel-${cleanId}`)) {
                  return { ...p, privacy, isPrivate };
                }
                return p;
              });
              localStorage.setItem(k, JSON.stringify(updated));
            }
          } catch {}
        }
      });
    } catch {}

    // 5. If post detail modal is currently showing this post, update it
    setSelectedPostDetail((prev) => {
      if (prev && (prev.id === postId || prev.id === cleanId || prev.id === `reel-${cleanId}`)) {
        return { ...prev, privacy, isPrivate };
      }
      return prev;
    });

    // 6. Update Firestore in the cloud
    try {
      await updatePostPrivacyInFirestore(cleanId, privacy);
    } catch (err) {
      console.error('Failed to update post privacy in Firestore:', err);
    }

    showToast(
      isPrivate
        ? '🔒 Post is now Private (Only visible in your profile)'
        : '🌐 Post is now Public! (Visible to everyone on feed & reels)'
    );
  };

  const handleAdminBanUser = (username: string) => {
    const clean = (username || '').toLowerCase().replace(/^@/, '').trim();
    moderationService.banUserAccount(clean);
    setPosts((prev) => prev.filter((p) => (p.username || '').toLowerCase().replace(/^@/, '').trim() !== clean));
    setReels((prev) => prev.filter((r) => (r.username || '').toLowerCase().replace(/^@/, '').trim() !== clean));
    setBlockedVersion((v) => v + 1);
    showToast(`User @${clean} account banned & all posts removed. 🚫`);
  };

  const handleAdminUnbanUser = (username: string) => {
    moderationService.unblockUser(username);
    setBlockedVersion((v) => v + 1);
    showToast(`User @${username} has been unbanned.`);
  };

  // Google Play Compliant Account & Data Deletion
  const handleDeleteAccount = () => {
    const usernameToDelete = currentUser.username;
    const userIdToDelete = currentUser.id;

    // Purge user's posts and comments from remaining posts
    const purgedPosts = posts
      .filter((p) => p.username !== usernameToDelete && p.userId !== userIdToDelete)
      .map((p) => ({
        ...p,
        comments: (p.comments || []).filter(
          (c) => c.username !== usernameToDelete
        ),
      }));

    // Purge user's reels and comments from reels
    const purgedReels = reels
      .filter((r) => r.username !== usernameToDelete && r.userId !== userIdToDelete)
      .map((r) => ({
        ...r,
        comments: (r.comments || []).filter(
          (c) => c.username !== usernameToDelete
        ),
      }));

    // Purge user's stories
    const purgedStories = stories.filter(
      (s) => s.username !== usernameToDelete && s.userId !== userIdToDelete
    );

    // Purge user's conversations
    const purgedConversations = conversations.filter(
      (c) => c.user.username !== usernameToDelete && c.user.id !== userIdToDelete
    );

    // Clear all storage keys to ensure clean purge
    const keysToRemove = [
      'ig_feed_posts',
      'ig_reels',
      'ig_stories',
      'ig_conversations',
      'ig_current_user',
      'ig_profile_highlights',
      'jhalak_uploaded_posts_v1',
      'jhalak_uploaded_reels_v1',
      'jhalak_user_posts',
      `ig_user_posts_${userIdToDelete}`,
      `ig_user_posts_${usernameToDelete}`,
      'jhalak_custom_created_posts_v1',
      'jhalak_auth_state',
      'jhalak_guest_mode',
      'jhalak_google_user',
      'jhalak_user_affinity',
      'jhalak_not_interested',
      'jhalak_saved_posts',
      'jhalak_draft_post',
      'jhalak_blocked_users',
      'jhalak_reports_history',
      'jhalak_report_counts',
      'jhalak_hidden_by_moderation',
      'jhalak_permanently_deleted',
    ];
    keysToRemove.forEach((key) => {
      try {
        localStorage.removeItem(key);
      } catch {
        // safe
      }
    });

    // Reset app state
    setCurrentUser(initialCurrentUser);
    setPosts(purgedPosts);
    setReels(purgedReels);
    setStories(purgedStories);
    setConversations(purgedConversations);

    // Log out user & return to Google Sign-In screen
    setIsAuthenticated(false);
    setIsGuestMode(false);
    setCurrentTab('home');

    // Close any open modals
    setIsSettingsModalOpen(false);
    setIsCreateModalOpen(false);
    setIsEditProfileOpen(false);
    setSelectedPostDetail(null);
    setSharePost(null);
    setActiveCommentsPostId(null);
    setActiveStoryIndex(null);
    setIsCreateStoryModalOpen(false);
    setIsNotificationsModalOpen(false);
    setIsAdminModDashboardOpen(false);
    setReportTarget(null);

    showToast('Your account and all associated personal data have been permanently deleted.');
  };

  const isGuestOrLoggedOutAccount = (u?: User | null): boolean => {
    if (!isAuthenticated || !u) return true;
    const id = String(u.id || '').toLowerCase().trim();
    const uname = String(u.username || '').toLowerCase().trim();
    return (
      !id ||
      id === 'user-me' ||
      id === 'guest' ||
      id === 'guest_user' ||
      id === 'guest-user' ||
      id.startsWith('guest_') ||
      id.startsWith('guest-') ||
      uname === 'guest' ||
      uname === 'guest_user' ||
      uname === 'guest-user'
    );
  };

  // Tab change handler (never auto-trigger OAuth redirect directly; open Sign in with Google modal on Profile when logged out)
  const handleTabChange = (tab: NavTab) => {
    pauseAllMedia();
    if (tab === 'profile' && !isAuthHydrating && isGuestOrLoggedOutAccount(currentUser)) {
      setGoogleAuthError(null);
      setIsGoogleAuthModalOpen(true);
      return;
    }
    setCurrentTab(tab);
  };

  // Open Dual Upload Picker (Short Reel 9:16 vs Long Video 16:9)
  const handleOpenCreateModal = () => {
    pauseAllMedia();
    setIsUploadPickerOpen(true);
  };

  // Handle "Use Audio" action from Reels - directly opens full-screen camera in REEL mode with audio pre-selected
  const handleUseAudio = (
    audioTitle: string,
    audioArtist?: string,
    audioUrl?: string,
    audioCover?: string
  ) => {
    pauseAllMedia();
    setCreateInitialAudio({
      title: audioTitle,
      artist: audioArtist,
      audioUrl,
      coverUrl: audioCover,
    });
    setIsCreateModalOpen(true);
    showToast(`Mix mode: ${audioTitle} 🎵`);
  };

  const handleUgcConsentAgreed = () => {
    setIsUgcConsentModalOpen(false);
    if (pendingAudioForUgcConsent) {
      setCreateInitialAudio(pendingAudioForUgcConsent);
      setPendingAudioForUgcConsent(null);
    }
    setIsCreateModalOpen(true);
  };

  const handleToggleCommentLike = (postId: string, commentId: string) => {
    setPosts((prev) =>
      prev.map((post) => {
        if (post.id === postId) {
          const existingComments = Array.isArray(post.comments) ? post.comments : [];
          return {
            ...post,
            comments: existingComments.map((c) => {
              if (c.id === commentId) {
                const isLiked = !c.isLiked;
                const likesCount = isLiked
                  ? (c.likesCount || 0) + 1
                  : Math.max(0, (c.likesCount || 1) - 1);
                return { ...c, isLiked, likesCount };
              }
              return c;
            }),
          };
        }
        return post;
      })
    );
  };

  // Create New Post or Reel Handler
  const handlePostCreated = (newPost: Post, newReel?: Reel) => {
    const now = Date.now();
    const inferredCat = newPost.category || inferCategory(newPost);

    // Ensure mediaUrl & downloadURL are valid and never write a dead blob: or localhost URL to Firestore
    const cleanMediaId = newPost.id.replace(/^reel-/, '').replace(/^post-/, '');
    const defaultExt = newPost.id.includes('cam-') ? 'webm' : 'mp4';
    const defaultFilename = cleanMediaId.startsWith('cam-')
      ? `${cleanMediaId}.${defaultExt}`
      : `post-${cleanMediaId}.${defaultExt}`;
    const normDownload = normalizePlayableUrl(newPost.downloadURL);
    const normMedia = normalizePlayableUrl(newPost.mediaUrl);
    const permanentStreamUrl =
      [normDownload, normMedia].find((u) => Boolean(u) && !u.startsWith('blob:')) ||
      (newPost.mediaType === 'video' ? `/api/media/${defaultFilename}` : '');

    const validMediaUrl =
      permanentStreamUrl ||
      (newPost.thumbnailUrl && !newPost.thumbnailUrl.startsWith('blob:') ? newPost.thumbnailUrl : '') ||
      createPhotoFallbackDataUrl(newPost.caption || 'Jhalak Post 📸');

    // 1. Tag post with currentUser's unique credentials
    const stampedPost: Post = {
      ...newPost,
      userId: currentUser.id,
      authorId: currentUser.id,
      creatorId: currentUser.id,
      userEmail: currentUser.email || newPost.userEmail || '',
      username: currentUser.username,
      userAvatar: currentUser.avatar,
      isVerified: currentUser.isVerified,
      mediaUrl: validMediaUrl,
      downloadURL:
        normDownload && !normDownload.startsWith('blob:') ? normDownload : validMediaUrl,
      thumbnailUrl:
        newPost.thumbnailUrl && !newPost.thumbnailUrl.startsWith('blob:')
          ? newPost.thumbnailUrl
          : newPost.mediaType === 'video'
          ? ''
          : validMediaUrl,
      createdAt: newPost.createdAt || now,
      createdAtIso: newPost.createdAtIso || new Date(newPost.createdAt || now).toISOString(),
      timestamp: 'Just now',
      isUserCreated: true,
      category: inferredCat,
    };

    // Prepend to active feed at the very top (unshift / reverse chronological order)
    setPosts((prev) => [stampedPost, ...prev.filter((p) => p.id !== stampedPost.id)]);

    // Save to real Cloud Firestore database
    savePostToFirestore(stampedPost).catch(() => {});

    // Record interaction so the category gets an immediate boost
    recommendationEngine.recordInteraction(inferredCat, 'boost', stampedPost.id);

    // 2. Load existing posts exclusively for this currentUser.id
    const profileKeyById = `ig_user_posts_${currentUser.id}`;
    let existingProfilePosts: Post[] = [];
    try {
      const stored = localStorage.getItem(profileKeyById);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) existingProfilePosts = parsed;
      }
    } catch {
      existingProfilePosts = [];
    }

    const updatedProfilePosts = [stampedPost, ...existingProfilePosts.filter((p) => p.id !== stampedPost.id)];

    const updatedUser: User = {
      ...currentUser,
      postsCount: updatedProfilePosts.length,
      posts: updatedProfilePosts,
      userPosts: updatedProfilePosts,
    };

    // Save exclusively under this user ID in localStorage
    try {
      safeSetItem('ig_current_user', JSON.stringify(updatedUser));
      safeSetItem(`ig_user_profile_${currentUser.id}`, JSON.stringify(updatedUser));
      safeSetItem(profileKeyById, JSON.stringify(updatedProfilePosts));

      const existingPostsStr = localStorage.getItem('jhalak_uploaded_posts_v1');
      const existingPosts: Post[] = existingPostsStr ? JSON.parse(existingPostsStr) : [];
      const updatedPosts = [stampedPost, ...existingPosts.filter((p) => p.id !== stampedPost.id)];
      safeSetItem('jhalak_uploaded_posts_v1', JSON.stringify(updatedPosts));
    } catch {
      // safe
    }

    // Update currentUser state
    setCurrentUser(updatedUser);

    // Ensure short video posts appear simultaneously in Reels Feed (Long Videos stay in Home feed Watch Player)
    const effectiveReel: Reel | undefined =
      newReel ||
      (stampedPost.mediaType === 'video' && stampedPost.videoType !== 'long'
        ? {
            id: stampedPost.id,
            userId: currentUser.id,
            authorId: currentUser.id,
            creatorId: currentUser.id,
            userEmail: currentUser.email || stampedPost.userEmail || '',
            username: currentUser.username,
            userAvatar: currentUser.avatar,
            isVerified: currentUser.isVerified,
            videoUrl: stampedPost.mediaUrl,
            thumbnailUrl: stampedPost.thumbnailUrl,
            caption: stampedPost.caption,
            category: stampedPost.category || inferredCat,
            audioTitle: stampedPost.audioTitle || 'Original Audio',
            audioArtist: stampedPost.audioArtist || currentUser.username,
            audioUrl: stampedPost.audioUrl,
            audioCover: stampedPost.audioCover,
            likesCount: 0,
            commentsCount: 0,
            sharesCount: 0,
            isLiked: false,
            isSaved: false,
            comments: [],
            tags: stampedPost.tags || [],
            timestamp: 'Just now',
            createdAt: now,
            isUserCreated: true,
          }
        : undefined);

    if (effectiveReel) {
      const stampedReel: Reel = {
        ...effectiveReel,
        id: stampedPost.id,
        videoUrl: stampedPost.mediaUrl,
        downloadURL: stampedPost.downloadURL || stampedPost.mediaUrl,
        thumbnailUrl: stampedPost.thumbnailUrl,
        userId: currentUser.id,
        authorId: currentUser.id,
        creatorId: currentUser.id,
        userEmail: currentUser.email || effectiveReel.userEmail || '',
        username: currentUser.username,
        userAvatar: currentUser.avatar,
        isVerified: currentUser.isVerified,
        createdAt: effectiveReel.createdAt || now,
        createdAtIso: effectiveReel.createdAtIso || new Date(effectiveReel.createdAt || now).toISOString(),
        timestamp: 'Just now',
        isUserCreated: true,
        category: effectiveReel.category || inferredCat,
      };

      // Always show newly created reel at the very top (unshift / reverse chronological order)
      setReels((prev) => [stampedReel, ...prev.filter((r) => r.id !== stampedReel.id)]);

      try {
        const existingReelsStr = localStorage.getItem('jhalak_uploaded_reels_v1');
        const existingReels: Reel[] = existingReelsStr ? JSON.parse(existingReelsStr) : [];
        const updatedReels = [stampedReel, ...existingReels.filter((r) => r.id !== stampedReel.id)];
        safeSetItem('jhalak_uploaded_reels_v1', JSON.stringify(updatedReels));
      } catch {
        // safe
      }
    }

    setTopUploadBar(null);

    if (newPost.mediaType === 'video' && newReel) {
      setTargetReelId(stampedPost.id);
      setCurrentTab('reels');
      showToast('Your Reel has been published at the top! 🎬');
    } else {
      setCurrentTab('home');
      try {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch {}
      showToast('Your post has been published at the top! 🎉');
    }
  };

  // Reels Handlers (optimistic with Supabase persistence & rollback ONLY on DB failure)
  const handleToggleLikeReel = (reelId: string) => {
    if (!isAuthenticated) {
      handleTriggerGoogleAuth();
      return;
    }

    const targetReel = reels.find((r) => r.id === reelId || isSameMediaId(r.id, reelId));
    const matchingPost = posts.find((p) => isSameMediaId(p.id, reelId));
    const canonicalPostId = matchingPost?.id || reelId.replace(/^reel-/, '');
    const cleanId = getCanonicalMediaId(reelId);
    const prevLiked = Boolean(targetReel?.isLiked ?? matchingPost?.isLiked);
    const prevLikesCount = Math.max(0, targetReel?.likesCount ?? matchingPost?.likesCount ?? 0);
    const prevLikedBy = Array.isArray(targetReel?.likedBy)
      ? [...targetReel.likedBy]
      : Array.isArray(matchingPost?.likedBy)
      ? [...matchingPost.likedBy]
      : undefined;
    const nextLiked = !prevLiked;
    const nextLikesCount = nextLiked ? prevLikesCount + 1 : Math.max(0, prevLikesCount - 1);
    const activeId = auth.currentUser?.uid || currentUser.id;
    const cacheKey = `ig_user_likes_${currentUser.id || 'me'}`;

    const applyReelLikeState = (
      isLikedValue: boolean,
      likesCountValue: number,
      likedByValue?: string[]
    ) => {
      setReels((prev) =>
        prev.map((reel) =>
          isSameMediaId(reel.id, reelId)
            ? {
                ...reel,
                isLiked: isLikedValue,
                likesCount: likesCountValue,
                ...(likedByValue ? { likedBy: likedByValue } : {}),
              }
            : reel
        )
      );
      setPosts((prev) =>
        prev.map((post) =>
          isSameMediaId(post.id, reelId)
            ? {
                ...post,
                isLiked: isLikedValue,
                likesCount: likesCountValue,
                ...(likedByValue ? { likedBy: likedByValue } : {}),
              }
            : post
        )
      );
    };

    const writeLocalLikeCache = (liked: boolean) => {
      try {
        const raw = localStorage.getItem(cacheKey);
        const list = raw ? JSON.parse(raw) : [];
        let updated = Array.isArray(list) ? list : [];
        if (liked) {
          updated = Array.from(new Set([...updated, reelId, canonicalPostId, cleanId]));
        } else {
          updated = updated.filter(
            (id: string) =>
              id !== reelId && id !== canonicalPostId && id !== cleanId && !isSameMediaId(id, reelId)
          );
        }
        localStorage.setItem(cacheKey, JSON.stringify(updated));
      } catch {}
    };

    likeOverridesRef.current.set(cleanId, {
      isLiked: nextLiked,
      likesCount: nextLikesCount,
      ts: Date.now(),
      inFlight: true,
    });
    const optimisticLikedBy = prevLikedBy
      ? Array.from(
          nextLiked
            ? new Set([...prevLikedBy, activeId])
            : new Set(prevLikedBy.filter((id) => id !== activeId && id !== currentUser.id))
        )
      : undefined;
    applyReelLikeState(nextLiked, nextLikesCount, optimisticLikedBy);

    if (targetReel && nextLiked) {
      const cat = targetReel.category || inferCategory(targetReel);
      recommendationEngine.recordInteraction(cat, 'like', targetReel.id);
      recommendationEngine.recordLanguageInteraction(inferLanguage(targetReel), 'like');
    }

    toggleLikeInFirestore(canonicalPostId, nextLiked, activeId, currentUser.username)
      .then((res) => {
        if (res && res.ok) {
          const finalCount = typeof res.likesCount === 'number' ? res.likesCount : nextLikesCount;
          const finalLikedBy = res.likedBy || optimisticLikedBy;
          likeOverridesRef.current.set(cleanId, {
            isLiked: nextLiked,
            likesCount: finalCount,
            ts: Date.now(),
            inFlight: false,
          });
          applyReelLikeState(nextLiked, finalCount, finalLikedBy);
          writeLocalLikeCache(nextLiked);

          if (targetReel && nextLiked) {
            const authorUsername = (targetReel.username || '').replace(/^@/, '').toLowerCase().trim();
            const currentClean = (currentUser.username || '').replace(/^@/, '').toLowerCase().trim();
            if (targetReel.userId && activeId && targetReel.userId !== activeId) {
              recordCreatorCoinEvent({
                creatorUserId: targetReel.userId,
                actorUserId: activeId,
                postId: cleanId || canonicalPostId,
                eventType: 'like',
                videoType: 'reel',
                videoTitle: (targetReel.caption || targetReel.audioTitle || '').slice(0, 120),
                thumbnailUrl: (targetReel as any).thumbnailUrl,
                idempotencyKey: `like:${activeId}:${cleanId || canonicalPostId}`,
              }).catch(() => {});
            }
            if (authorUsername && authorUsername !== currentClean) {
              createNotificationInFirestore({
                recipientUsername: authorUsername,
                recipientUserId: targetReel.userId,
                senderUsername: currentUser.username,
                senderUserId: currentUser.id,
                senderAvatar: currentUser.avatar,
                type: 'like',
                title: `@${currentUser.username.replace(/^@/, '')} liked your video reel`,
                description: targetReel.caption ? `Liked: "${targetReel.caption}"` : 'Liked your video in Reels',
                postId: canonicalPostId,
              }).catch(() => {});
            }
          }
          return;
        }

        likeOverridesRef.current.delete(cleanId);
        applyReelLikeState(prevLiked, prevLikesCount, prevLikedBy);
        writeLocalLikeCache(prevLiked);
        showToast(res?.error?.message || 'Could not save like. Please try again.');
      })
      .catch(() => {
        likeOverridesRef.current.delete(cleanId);
        applyReelLikeState(prevLiked, prevLikesCount, prevLikedBy);
        writeLocalLikeCache(prevLiked);
        showToast('Network error while saving like.');
      });
  };

  const handleToggleSaveReel = (reelId: string) => {
    if (!isAuthenticated) {
      handleTriggerGoogleAuth();
      return;
    }

    const targetReel = reels.find((r) => r.id === reelId);
    const nextSaved = targetReel ? !targetReel.isSaved : true;
    const cleanId = getCanonicalMediaId(reelId);

    try {
      const activeId = currentUser.id || localStorage.getItem('ig_current_user_id') || 'me';
      const cacheKey = `ig_user_saved_${activeId}`;
      const raw = localStorage.getItem(cacheKey);
      const list = raw ? JSON.parse(raw) : [];
      let updated = Array.isArray(list) ? list : [];
      if (nextSaved) {
        updated = Array.from(new Set([...updated, reelId, cleanId]));
      } else {
        updated = updated.filter((id: string) => !isSameMediaId(id, reelId));
      }
      localStorage.setItem(cacheKey, JSON.stringify(updated));
    } catch {
      // safe
    }

    if (targetReel) {
      const cat = targetReel.category || inferCategory(targetReel);
      recommendationEngine.recordInteraction(cat, 'save', targetReel.id);
    }

    setReels((prev) =>
      prev.map((reel) => {
        if (reel.id === reelId) {
          const isSaved = !reel.isSaved;
          showToast(isSaved ? (t.postSaved || 'Post saved to collection') : (t.postUnsaved || 'Post removed from saved'));
          return { ...reel, isSaved };
        }
        return reel;
      })
    );

    setPosts((prev) =>
      prev.map((post) => (isSameMediaId(post.id, reelId) ? { ...post, isSaved: nextSaved } : post))
    );
  };

  const handleAddReelComment = (
    reelId: string,
    text: string,
    mediaUrl?: string,
    mediaType?: 'image' | 'gif'
  ) => {
    if (!isAuthenticated) {
      handleTriggerGoogleAuth();
      return;
    }

    // 1. Automatic Text Moderation (Banned Words Filter) for Comments
    const moderationCheck = moderationService.validateContent(text);
    if (!moderationCheck.isValid) {
      showToast('Comment cannot be published. Content violates our community guidelines regarding explicit or inappropriate language.');
      return;
    }

    const targetReel = reels.find((r) => r.id === reelId);
    if (targetReel) {
      const cat = targetReel.category || inferCategory(targetReel);
      recommendationEngine.recordInteraction(cat, 'comment', targetReel.id);
    }

    const newComment: Comment = {
      id: `c-reel-${Date.now()}`,
      username: currentUser.username,
      avatar: currentUser.avatar,
      text,
      timestamp: 'Just now',
      likesCount: 0,
      isLiked: false,
      mediaUrl,
      mediaType,
    };

    setReels((prev) =>
      prev.map((reel) => {
        if (reel.id === reelId) {
          const existingComments = Array.isArray(reel.comments) ? reel.comments : [];
          return {
            ...reel,
            commentsCount: (reel.commentsCount || existingComments.length || 0) + 1,
            comments: [...existingComments, newComment],
          };
        }
        return reel;
      })
    );

    setPosts((prev) =>
      prev.map((post) => {
        if (isSameMediaId(post.id, reelId)) {
          const existingComments = Array.isArray(post.comments) ? post.comments : [];
          return {
            ...post,
            commentsCount: (post.commentsCount || existingComments.length || 0) + 1,
            comments: [...existingComments, newComment],
          };
        }
        return post;
      })
    );

    // Save comment directly to Firestore
    addCommentToFirestore(reelId, newComment).catch(() => {});

    // Save comment to local storage cache so it persists even on reload
    try {
      const cleanId = reelId.replace(/^reel-/, '');
      const cacheKey = `ig_comments_${cleanId}`;
      const raw = localStorage.getItem(cacheKey);
      const list = raw ? JSON.parse(raw) : [];
      const updated = Array.isArray(list) ? [...list, newComment] : [newComment];
      localStorage.setItem(cacheKey, JSON.stringify(updated));
      localStorage.setItem(`ig_comments_${reelId}`, JSON.stringify(updated));
    } catch {
      // safe
    }
    showToast(t.commentPosted || 'Comment posted successfully');
  };

  const handleShareReel = (reel: Reel) => {
    const cat = reel.category || inferCategory(reel);
    recommendationEngine.recordInteraction(cat, 'share', reel.id);

    const asPost: Post = {
      id: reel.id,
      userId: reel.userId,
      username: reel.username,
      userAvatar: reel.userAvatar,
      mediaUrl: reel.videoUrl,
      mediaType: 'video',
      caption: reel.caption,
      likesCount: reel.likesCount,
      comments: reel.comments,
      timestamp: reel.timestamp,
      isLiked: reel.isLiked,
      isSaved: reel.isSaved,
      location: reel.location,
      tags: [],
      audioTitle: reel.audioTitle,
    };
    setSharePost(asPost);
  };

  // Send Direct Message directly to Firestore collection
  const handleSendMessage = (conversationId: string, text: string) => {
    const newMessage: Message = {
      id: `msg-${Date.now()}`,
      senderId: currentUser.id,
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      isMine: true,
      isRead: true,
    };

    setConversations((prev) =>
      prev.map((conv) => {
        if (conv.id === conversationId) {
          return {
            ...conv,
            lastMessage: text,
            lastMessageTimestamp: 'Just now',
            messages: [...conv.messages, newMessage],
          };
        }
        return conv;
      })
    );

    const convTarget = conversations.find((c) => c.id === conversationId);
    sendFirestoreMessage(
      conversationId,
      newMessage,
      [currentUser.id, convTarget?.user?.id || 'contact'],
      convTarget?.user
    ).catch((err) => {
      console.warn('Could not sync message to Firestore:', err);
    });
  };

  // Google Login Handlers
  const handleGoogleLoginSuccess = (account: GoogleAccount) => {
    // Generate unique user ID for this account (prefer authentic Supabase UID)
    const rawId = account.email
      ? account.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '')
      : account.username.toLowerCase().replace(/[^a-z0-9_]/g, '');
    const newUserId = account.supabaseUid || `user-${rawId}`;

    // Load any saved profile for THIS specific user ID
    let savedProfile: Partial<User> | null = null;
    try {
      const rawProfile = localStorage.getItem(`ig_user_profile_${newUserId}`);
      if (rawProfile) savedProfile = JSON.parse(rawProfile);
    } catch {}

    // Load uploaded posts saved exclusively by THIS user ID in localStorage
    let savedUserPosts: Post[] = [];
    const userPostsKey = `ig_user_posts_${newUserId}`;
    try {
      const rawPosts = localStorage.getItem(userPostsKey);
      if (rawPosts) {
        const parsed = JSON.parse(rawPosts);
        if (Array.isArray(parsed)) savedUserPosts = parsed;
      } else {
        // If Super Admin, check legacy key
        const isSuperAdminAccount =
          account.email?.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase() ||
          account.username?.trim().toLowerCase() === 'brijmohan';
        if (isSuperAdminAccount) {
          const legacy =
            localStorage.getItem('ig_user_posts_user-me') ||
            localStorage.getItem('ig_user_posts_brijmohan');
          if (legacy) {
            const parsed = JSON.parse(legacy);
            if (Array.isArray(parsed)) savedUserPosts = parsed;
          }
        }
      }
    } catch {
      savedUserPosts = [];
    }

    const isGoogle = Boolean(account.email && account.email.includes('@'));
    const realDisplayName = (account.name || '').trim();
    // Prioritize real Google display name for username instead of user_xxxx
    let resolvedUsername = (account.username || realDisplayName).trim();
    if (!resolvedUsername || resolvedUsername.startsWith('user_') || resolvedUsername.startsWith('creator_')) {
      if (realDisplayName) {
        resolvedUsername = realDisplayName;
      } else if (savedProfile?.username && !savedProfile.username.startsWith('user_') && !savedProfile.username.startsWith('creator_')) {
        resolvedUsername = savedProfile.username;
      } else if (account.email) {
        resolvedUsername = account.email.split('@')[0];
      } else {
        resolvedUsername = 'User';
      }
    }

    const resolvedAvatar =
      account.avatar ||
      (savedProfile?.avatar && !savedProfile.avatar.includes('user_') && !savedProfile.avatar.includes('dicebear') ? savedProfile.avatar : '') ||
      'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400';

    const updatedUser: User = {
      id: newUserId,
      name: realDisplayName || savedProfile?.name || resolvedUsername,
      email: account.email || '',
      username: resolvedUsername,
      avatar: resolvedAvatar,
      isGoogleAuth: isGoogle,
      bio: savedProfile?.bio || (isGoogle ? 'Creator on Jhalak Reels 🇮🇳' : 'Exploring Jhalak Reels 🇮🇳'),
      website: savedProfile?.website || '',
      postsCount: savedUserPosts.length,
      posts: savedUserPosts,
      userPosts: savedUserPosts,
      followersCount: savedProfile?.followersCount || 0,
      followingCount: savedProfile?.followingCount || 0,
      isVerified: savedProfile?.isVerified ?? false,
    };

    setCurrentUser(updatedUser);
    setIsAuthenticated(true);
    setIsGuestMode(false);
    setSelectedProfileUser(null);
    setGoogleAuthError(null);
    setIsGoogleAuthModalOpen(false);

    // Load this specific account's followed creators from Supabase without reverting active Follow overrides
    loadFollowedUsersFromFirestore(newUserId).then((followedList) => {
      if (Array.isArray(followedList)) {
        const map: Record<string, boolean> = {};
        followedList.forEach((u) => {
          if (u) {
            map[u] = true;
            map[u.toLowerCase()] = true;
            map[`@${u}`] = true;
            map[`@${u.toLowerCase()}`] = true;
          }
        });
        const merged = applyFollowOverrides(map);
        setFollowedUsers(merged);
        try {
          localStorage.setItem('ig_followed_users', JSON.stringify(merged));
          localStorage.setItem(`ig_following_${newUserId}`, JSON.stringify(merged));
        } catch {}
      }
    }).catch(() => {});

    try {
      safeSetItem('jhalak_auth_state', 'true');
      safeSetItem('jhalak_guest_mode', 'false');
      safeSetItem('ig_current_user_id', newUserId);
      safeSetItem('ig_current_user', JSON.stringify(updatedUser));
      safeSetItem(`ig_user_profile_${newUserId}`, JSON.stringify(updatedUser));
      safeSetItem(userPostsKey, JSON.stringify(savedUserPosts));
    } catch {
      // quota handled
    }

    // Sync profile safely (deduplicated; never overwrites existing DB username or blocks Follow/Like)
    syncUserProfile({
      id: newUserId,
      name: updatedUser.name,
      username: updatedUser.username,
      avatar: updatedUser.avatar,
      bio: updatedUser.bio,
      email: updatedUser.email,
      followersCount: updatedUser.followersCount,
      watchHours: updatedUser.watchHours,
    })
      .then((remoteProfile) => {
        if (remoteProfile) {
          setCurrentUser((prev) =>
            prev.id === newUserId
              ? {
                  ...prev,
                  username: remoteProfile.username || prev.username,
                  followersCount: remoteProfile.followersCount ?? prev.followersCount,
                  followingCount: remoteProfile.followingCount ?? prev.followingCount,
                  watchHours: remoteProfile.watchHours ?? prev.watchHours,
                  dailyReelsCount: remoteProfile.dailyReelsCount ?? prev.dailyReelsCount,
                  dailyPhotosCount: remoteProfile.dailyPhotosCount ?? prev.dailyPhotosCount,
                }
              : prev
          );
        }
      })
      .catch(() => {});

  };

  // Supabase Google OAuth trigger (direct redirect to clean ${origin}/auth/callback; iframe guard shows modal)
  const handleTriggerGoogleAuth = async () => {
    if (isEmbeddedPreview()) {
      setGoogleAuthError(null);
      setIsGoogleAuthLoading(false);
      setIsAuthHydrating(false);
      setIsGoogleAuthModalOpen(true);
      return;
    }
    // Preserve current feed scroll / reel index before navigating away to Google OAuth
    savePreservedViewState({
      tab: currentTab,
      scrollY: Math.max(latestScrollYRef.current, window.scrollY || 0),
      reelId: latestReelIdRef.current,
      reelIndex: latestReelIndexRef.current,
    });
    setGoogleAuthError(null);
    setIsGoogleAuthModalOpen(false);
    setIsGoogleAuthLoading(true);
    setIsAuthHydrating(true);
    let redirectedToGoogle = false;
    try {
      await signInWithGoogle();
      redirectedToGoogle = true;
    } catch {
      setGoogleAuthError(null);
      setIsGoogleAuthModalOpen(false);
      setIsAuthHydrating(false);
      setIsGuestMode(false);
    } finally {
      if (!redirectedToGoogle) {
        setIsGoogleAuthLoading(false);
        setIsAuthHydrating(false);
      }
    }
  };

  const handleLogout = () => {
    setIsAuthenticated(false);
    setIsGuestMode(false);
    setIsSettingsModalOpen(false);
    logOutSupabase().catch(() => {});
    try {
      localStorage.removeItem('ig_current_user_id');
      localStorage.removeItem('ig_current_user');
      localStorage.removeItem('ig_followed_users');
      localStorage.removeItem(SUPABASE_AUTH_STORAGE_KEY);
      safeSetItem('jhalak_auth_state', 'false');
      safeSetItem('jhalak_guest_mode', 'false');
    } catch {
      // quota handled
    }
    setCurrentUser(DEFAULT_GUEST_USER);
    setFollowedUsers({});
    setSelectedProfileUser(null);
    setCurrentTab('home');
  };

  const handleExploreAsGuest = (guestName?: string) => {
    const name = guestName?.trim() || 'Guest User';
    const cleanUsername = name.toLowerCase().replace(/[^a-z0-9_]/g, '') || `user_${Math.floor(1000 + Math.random() * 9000)}`;
    const guestUser: User = {
      id: `guest-${cleanUsername}`,
      name: name,
      username: cleanUsername,
      email: '',
      avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(cleanUsername)}`,
      bio: 'Exploring Jhalak Reels 🇮🇳 Tap Edit Profile to customize.',
      website: '',
      postsCount: 0,
      posts: [],
      userPosts: [],
      followersCount: 0,
      followingCount: 0,
      isVerified: false,
      isGoogleAuth: false,
    };

    setCurrentUser(guestUser);
    setIsGuestMode(true);
    setIsAuthenticated(false);
    setGoogleAuthError(null);
    setIsGoogleAuthLoading(false);
    setIsGoogleAuthModalOpen(false);
    try {
      safeSetItem('jhalak_guest_mode', 'true');
      safeSetItem('jhalak_auth_state', 'false');
      safeSetItem('ig_current_user', JSON.stringify(guestUser));
      safeSetItem('ig_current_user_id', guestUser.id);
    } catch {
      // quota handled
    }
  };

  // Mark Story as seen
  const handleMarkStorySeen = useCallback((groupId: string) => {
    setStories((prev) => {
      const target = prev.find((g) => g.id === groupId);
      if (!target || !target.hasUnseen) return prev;
      return prev.map((group) => {
        if (group.id === groupId) {
          return { ...group, hasUnseen: false };
        }
        return group;
      });
    });
  }, []);

  // Add a story (prompting sign-in if guest)
  const handleAddStory = () => {
    if (!isAuthenticated) {
      handleTriggerGoogleAuth();
      return;
    }
    setIsCreateStoryModalOpen(true);
  };

  const handleAddStorySlide = (mediaUrl: string, mediaType: 'image' | 'video', caption: string) => {
    const newSlide = {
      id: `s-new-${Date.now()}`,
      mediaUrl,
      mediaType,
      timestamp: 'Just now',
      caption,
    };

    setStories((prev) => {
      const userGroupIndex = prev.findIndex((g) => g.userId === currentUser.id);
      if (userGroupIndex !== -1) {
        return prev.map((g, idx) =>
          idx === userGroupIndex
            ? {
                ...g,
                avatar: currentUser.avatar,
                hasUnseen: true,
                slides: [newSlide, ...g.slides],
              }
            : g
        );
      }
      return [
        {
          id: `story-${currentUser.id}`,
          userId: currentUser.id,
          username: 'Your Story',
          avatar: currentUser.avatar,
          hasUnseen: true,
          slides: [newSlide],
        },
        ...prev,
      ];
    });

    showToast('Added to your story! 📸');
    setActiveStoryIndex(0);
  };

  // Edit Profile Save Handler
  const handleSaveProfile = (updatedUser: User) => {
    const verifiedPosts = updatedUser.userPosts || updatedUser.posts || currentUser.userPosts || currentUser.posts || [];
    const verifiedCount = verifiedPosts.length;
    const finalized: User = {
      ...updatedUser,
      postsCount: verifiedCount,
      posts: verifiedPosts,
      userPosts: verifiedPosts,
    };
    setCurrentUser(finalized);

    // Save directly to Supabase users table and update Supabase Auth user metadata
    if (finalized.id) {
      updateUserProfileInAuthAndFirestore(finalized.id, {
        name: finalized.name,
        username: finalized.username,
        avatar: finalized.avatar,
        bio: finalized.bio,
        website: finalized.website,
      }).catch((err) => {
        console.warn('Error syncing profile update to Supabase:', err);
      });
    }

    try {
      safeSetItem('ig_current_user', JSON.stringify(finalized));
      safeSetItem(`ig_user_profile_${finalized.id}`, JSON.stringify(finalized));
      safeSetItem(`ig_user_posts_${finalized.id}`, JSON.stringify(verifiedPosts));
    } catch {
      // safe
    }
    setPosts((prev) =>
      prev.map((p) =>
        p.userId === updatedUser.id
          ? { ...p, username: updatedUser.username, userAvatar: updatedUser.avatar }
          : p
      )
    );
    showToast(t.profileUpdated || t.profileUpdatedSuccess || 'Profile updated successfully');
  };

  // View User Profile handler - strictly isolates target user by targetUserId (never falls back to logged-in user)
  const handleViewUser = (rawUsername: string, userObj?: User) => {
    pauseAllMedia();
    const cleanUsername = (rawUsername || userObj?.username || '').replace(/^@/, '').trim();
    const providedId = (userObj?.id || '').trim();
    if (!cleanUsername && !providedId) return;

    // Strictly compare IDs when both sides have IDs; only compare username if target has no explicit ID
    const isCurrentLoggedInUser = Boolean(
      isAuthenticated &&
        currentUser?.id &&
        (providedId
          ? providedId.toLowerCase() === currentUser.id.toLowerCase()
          : Boolean(
              cleanUsername &&
                currentUser.username &&
                cleanUsername.toLowerCase() ===
                  (currentUser.username || '').replace(/^@/, '').toLowerCase()
            ))
    );

    if (isCurrentLoggedInUser) {
      setSelectedProfileUser(null);
      setCurrentTab('profile');
      return;
    }

    // Find in allSearchableUsers strictly matching providedId first, otherwise exact username
    const matchingFromList =
      userObj ||
      (providedId
        ? allSearchableUsers.find((u) => u.id && u.id.toLowerCase() === providedId.toLowerCase())
        : allSearchableUsers.find(
            (u) =>
              (u.username || '').replace(/^@/, '').toLowerCase() === cleanUsername.toLowerCase()
          ));

    // Find a post or reel belonging strictly to this target user
    const matchingPost = providedId
      ? posts.find((p) => (p.userId || '').toLowerCase() === providedId.toLowerCase())
      : posts.find(
          (p) =>
            (p.username || '').replace(/^@/, '').toLowerCase() === cleanUsername.toLowerCase()
        );
    const matchingReel = providedId
      ? reels.find((r) => (r.userId || '').toLowerCase() === providedId.toLowerCase())
      : reels.find(
          (r) =>
            (r.username || '').replace(/^@/, '').toLowerCase() === cleanUsername.toLowerCase()
        );

    const targetUserId =
      providedId || matchingFromList?.id || matchingPost?.userId || matchingReel?.userId || '';
    const resolvedUsername =
      cleanUsername ||
      matchingFromList?.username ||
      matchingPost?.username ||
      matchingReel?.username ||
      '';

    const avatar =
      userObj?.avatar ||
      matchingFromList?.avatar ||
      matchingPost?.userAvatar ||
      matchingReel?.userAvatar ||
      `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
        resolvedUsername || targetUserId
      )}`;

    const name = userObj?.name || matchingFromList?.name || resolvedUsername;
    const isVerified = Boolean(
      userObj?.isVerified ||
        matchingFromList?.isVerified ||
        matchingPost?.isVerified ||
        matchingReel?.isVerified
    );

    const targetUser: User = {
      id: targetUserId,
      username: resolvedUsername,
      name,
      avatar,
      bannerUrl: userObj?.bannerUrl || matchingFromList?.bannerUrl || '',
      bio: matchingFromList?.bio || '',
      website: matchingFromList?.website || '',
      postsCount: matchingFromList?.postsCount ?? 0,
      followersCount: matchingFromList?.followersCount ?? 0,
      followingCount: matchingFromList?.followingCount ?? 0,
      isVerified,
    };

    // Close any conflicting sub-modals
    setSelectedPostDetail(null);
    setFullScreenViewerState(null);
    setActiveCommentsPostId(null);
    setIsSearchOverlayOpen(false);

    setSelectedProfileUser(targetUser);

    // Fetch authoritative target user profile strictly from Supabase (never falls back to currentUser)
    const lookupKey = targetUserId || resolvedUsername;
    if (lookupKey && !lookupKey.startsWith('guest')) {
      getUserProfile(lookupKey, undefined, { strictById: Boolean(targetUserId) })
        .then((remoteProfile) => {
          if (!remoteProfile) return;
          setSelectedProfileUser((prev) => {
            if (!prev) return prev;
            const sameTarget = targetUserId
              ? prev.id === targetUserId
              : prev.username.toLowerCase() === resolvedUsername.toLowerCase();
            if (!sameTarget) return prev;
            return {
              ...prev,
              ...remoteProfile,
              id: remoteProfile.id || prev.id,
              username: remoteProfile.username || prev.username,
              name: remoteProfile.name || prev.name,
              avatar: remoteProfile.avatar || prev.avatar,
              bannerUrl: remoteProfile.bannerUrl ?? prev.bannerUrl ?? '',
              bio: remoteProfile.bio ?? prev.bio,
              website: remoteProfile.website ?? prev.website,
              followersCount: remoteProfile.followersCount ?? prev.followersCount,
              followingCount: remoteProfile.followingCount ?? prev.followingCount,
              postsCount: remoteProfile.postsCount ?? prev.postsCount,
              isVerified: remoteProfile.isVerified ?? prev.isVerified,
            };
          });
        })
        .catch(() => {});
    }
  };

  useEffect(() => {
    const handleBannerUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ userId?: string; bannerUrl?: string }>).detail;
      const uid = (detail?.userId || '').trim();
      if (!uid) return;
      const nextBanner = (detail?.bannerUrl || '').trim();

      setCurrentUser((prev) => {
        if (!prev?.id || prev.id !== uid) return prev;
        if ((prev.bannerUrl || '') === nextBanner) return prev;
        const updated = { ...prev, bannerUrl: nextBanner };
        try {
          safeSetItem('ig_current_user', JSON.stringify(updated));
        } catch {}
        return updated;
      });

      setSelectedProfileUser((prev) => {
        if (!prev?.id || prev.id !== uid) return prev;
        if ((prev.bannerUrl || '') === nextBanner) return prev;
        return { ...prev, bannerUrl: nextBanner };
      });
    };
    window.addEventListener('jhalak:banner-updated', handleBannerUpdated);
    return () => window.removeEventListener('jhalak:banner-updated', handleBannerUpdated);
  }, []);

  const userPosts = useMemo(() => {
    const postMap = new Map<string, Post>();

    const isMatchingAppUser = (p: any): boolean => {
      if (!p || typeof p !== 'object' || !p.id) return false;
      return isPostOwnedByUser(p, currentUser, auth.currentUser?.uid, auth.currentUser?.email);
    };

    // 1. Check user-specific localStorage key: ig_user_posts_${currentUser.id}
    try {
      const userPostsKey = `ig_user_posts_${currentUser.id}`;
      const raw = localStorage.getItem(userPostsKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((p: Post) => {
            if (p && p.id && !moderationService.isPermanentlyDeleted(p.id) && isMatchingAppUser(p)) {
              postMap.set(getCanonicalMediaId(p.id) || p.id, p);
            }
          });
        }
      }

      // Check global uploaded posts cache strictly matching user
      const rawAll = localStorage.getItem('jhalak_uploaded_posts_v1');
      if (rawAll) {
        const parsedAll = JSON.parse(rawAll);
        if (Array.isArray(parsedAll)) {
          parsedAll.forEach((p: Post) => {
            if (p && p.id && !moderationService.isPermanentlyDeleted(p.id) && isMatchingAppUser(p)) {
              const key = getCanonicalMediaId(p.id) || p.id;
              if (!postMap.has(key)) postMap.set(key, p);
            }
          });
        }
      }
    } catch {
      // safe fallback
    }

    // 2. Posts stored directly under current user profile
    (currentUser.userPosts || currentUser.posts || []).forEach((p) => {
      if (p && p.id && !moderationService.isPermanentlyDeleted(p.id) && isMatchingAppUser(p)) {
        const key = getCanonicalMediaId(p.id) || p.id;
        if (!postMap.has(key)) {
          postMap.set(key, p);
        }
      }
    });

    // 3. Current active posts matching user ID or username
    posts.forEach((p) => {
      if (p && p.id && !moderationService.isPermanentlyDeleted(p.id) && isMatchingAppUser(p)) {
        const key = getCanonicalMediaId(p.id) || p.id;
        if (!postMap.has(key)) {
          postMap.set(key, p);
        }
      }
    });

    return Array.from(postMap.values()).sort((a, b) => getItemTimestamp(b) - getItemTimestamp(a));
  }, [posts, currentUser, blockedVersion]);

  const selectedUserPosts = useMemo(() => {
    if (!selectedProfileUser) return [];
    const targetUsername = (selectedProfileUser.username || '').replace(/^@/, '').toLowerCase();
    const targetId = (selectedProfileUser.id || '').toLowerCase();
    const isViewingSelf = isSameUserProfile(
      selectedProfileUser,
      currentUser,
      auth.currentUser?.uid,
      auth.currentUser?.email
    );

    const postMap = new Map<string, Post>();

    posts.forEach((p) => {
      if (!p || !p.id || moderationService.isPermanentlyDeleted(p.id)) return;
      const pUsername = (p.username || '').replace(/^@/, '').toLowerCase();
      const pUserId = (p.userId || p.authorId || (p as any).creatorId || '').toLowerCase();
      const matchesTarget =
        targetId && pUserId
          ? pUserId === targetId
          : Boolean(pUsername && targetUsername && pUsername === targetUsername);
      if (matchesTarget) {
        if (isViewingSelf || (p.privacy !== 'private' && !p.isPrivate)) {
          postMap.set(getCanonicalMediaId(p.id) || p.id, p);
        }
      }
    });

    reels.forEach((r) => {
      if (!r || !r.id || moderationService.isPermanentlyDeleted(r.id)) return;
      const rUsername = (r.username || '').replace(/^@/, '').toLowerCase();
      const rUserId = (r.userId || r.authorId || r.creatorId || '').toLowerCase();
      const matchesTarget =
        targetId && rUserId
          ? rUserId === targetId
          : Boolean(rUsername && targetUsername && rUsername === targetUsername);
      if (matchesTarget) {
        if (isViewingSelf || (r.privacy !== 'private' && !r.isPrivate)) {
          const key = getCanonicalMediaId(r.id) || r.id;
          if (!postMap.has(key)) {
            postMap.set(key, {
              id: r.id,
              userId: r.userId,
              authorId: r.authorId,
              creatorId: r.creatorId,
              username: r.username,
              userAvatar: r.userAvatar,
              isVerified: r.isVerified,
              location: r.location,
              mediaUrl: r.videoUrl,
              downloadURL: r.downloadURL || r.videoUrl,
              thumbnailUrl: r.thumbnailUrl || r.videoUrl,
              mediaType: 'video',
              caption: r.caption,
              tags: r.tags || [],
              category: r.category,
              likesCount: r.likesCount,
              isLiked: r.isLiked,
              isSaved: r.isSaved,
              comments: r.comments || [],
              commentsCount: r.commentsCount,
              timestamp: r.timestamp,
              audioTitle: r.audioTitle,
              audioArtist: r.audioArtist,
              audioUrl: r.audioUrl,
              audioCover: r.audioCover,
              language: r.language,
              productTag: r.productTag,
              createdAt: r.createdAt,
              createdAtIso: r.createdAtIso,
              userEmail: r.userEmail,
              privacy: r.privacy,
              isPrivate: r.isPrivate,
              isUserCreated: r.isUserCreated,
            });
          }
        }
      }
    });

    return Array.from(postMap.values()).sort((a, b) => getItemTimestamp(b) - getItemTimestamp(a));
  }, [selectedProfileUser, currentUser, posts, reels, blockedVersion]);

  const savedPosts = posts.filter((p) => p.isSaved);
  const totalUnreadMessages = conversations.reduce((acc, c) => acc + c.unreadCount, 0);

  // Real Explore items from Supabase / uploaded posts (private items hidden from non-owners)
  const allExploreItems = useMemo(() => {
    return posts
      .filter((p) => {
        if (moderationService.isUserBlocked(p.username) || moderationService.isItemReported(p.id)) {
          return false;
        }
        if (p.privacy === 'private' || p.isPrivate) {
          return (
            isSuperAdmin(currentUser) ||
            isPostOwnedByUser(p, currentUser, auth.currentUser?.uid, auth.currentUser?.email)
          );
        }
        return true;
      })
      .sort((a, b) => getItemTimestamp(b) - getItemTimestamp(a));
  }, [posts, currentUser, blockedVersion]);

  // Full-width loading screen during OAuth redirect, callback, and account switching (never shows sidebar or shifted feed)
  if (isProcessingOAuthCallback || isAuthHydrating || isGoogleAuthLoading) {
    return (
      <div
        id="oauth-callback-loading"
        role="status"
        aria-live="polite"
        className="fixed inset-0 z-[200] w-screen h-[100dvh] overflow-hidden bg-neutral-950 text-white flex flex-col items-center justify-center p-6 gap-4"
      >
        <JhalakLogo size={56} showGlow />
        <div className="flex items-center gap-2.5 text-sm font-medium text-neutral-300">
          <div className="w-4 h-4 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
          <span>Signing in...</span>
        </div>
      </div>
    );
  }

  // Show the Google Welcome & Sign-In Screen first until Supabase Google OAuth login succeeds
  if (!isAuthenticated) {
    return (
      <div className={`min-h-screen ${darkMode ? 'dark bg-black text-white' : 'bg-neutral-50 text-neutral-900'}`}>
        {showSplash && <SplashScreen onFinished={() => setShowSplash(false)} />}
        <GoogleWelcomeScreen
          onContinueWithGoogle={handleTriggerGoogleAuth}
          isLoading={isGoogleAuthLoading}
          onExploreAsGuest={handleExploreAsGuest}
          onQuickLogin={handleGoogleLoginSuccess}
          onOpenLegalPolicy={(tab) => {
            setLegalModalTab(tab);
            setIsLegalModalOpen(true);
          }}
        />
        <GoogleAuthModal
          isOpen={isGoogleAuthModalOpen}
          onClose={() => {
            setGoogleAuthError(null);
            setIsGoogleAuthModalOpen(false);
          }}
          onLoginSuccess={handleGoogleLoginSuccess}
          onContinueAsGuest={handleExploreAsGuest}
          onShowToast={showToast}
          initialError={googleAuthError}
          onClearError={() => setGoogleAuthError(null)}
          onOpenLegalPolicy={(tab) => {
            setLegalModalTab(tab);
            setIsLegalModalOpen(true);
          }}
        />
        {/* In-App Legal Policies Modal accessible from welcome screen */}
        <LegalPoliciesModal
          isOpen={isLegalModalOpen}
          onClose={() => setIsLegalModalOpen(false)}
          initialTab={legalModalTab}
          onOpenDeleteAccount={() => {
            setIsLegalModalOpen(false);
            setIsAccountDeletionModalOpen(true);
          }}
        />
        {/* Account Deletion Modal accessible from welcome screen */}
        <AccountDeletionModal
          isOpen={isAccountDeletionModalOpen}
          onClose={() => setIsAccountDeletionModalOpen(false)}
          currentUser={currentUser}
          postsCount={0}
          reelsCount={0}
          commentsCount={0}
          onConfirmDelete={() => {
            setIsAccountDeletionModalOpen(false);
            handleDeleteAccount();
          }}
        />
      </div>
    );
  }

  return (
    <div
      id="app-shell"
      className="min-h-screen w-full max-w-[100vw] overflow-x-clip bg-neutral-50 dark:bg-black text-neutral-900 dark:text-neutral-100 font-sans transition-colors duration-200"
    >
      {/* 1.5s Top Upload Progress Bar with Green Checkmark */}
      {topUploadBar && (
        <aside
          aria-label="Upload progress"
          className="fixed top-0 inset-x-0 z-[100] overflow-hidden select-none pointer-events-none"
        >
          {/* Progress bar line */}
          <div className="w-full h-1.5 bg-black/20">
            <div
              className={`h-full transition-all duration-75 ease-out ${
                topUploadBar.completed
                  ? 'bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.9)]'
                  : 'bg-gradient-to-r from-sky-500 via-emerald-400 to-emerald-500'
              }`}
              style={{ width: `${topUploadBar.progress}%` }}
            />
          </div>

          {/* Top banner pill */}
          <div className="flex items-center justify-center py-2 bg-neutral-900/95 text-white backdrop-blur-md shadow-2xl border-b border-neutral-800">
            <div className="flex items-center gap-2 text-xs font-semibold">
              {topUploadBar.completed ? (
                <div className="flex items-center gap-2 text-emerald-400 font-bold">
                  <div className="w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-500 flex items-center justify-center">
                    <Check className="w-3.5 h-3.5 text-emerald-400 stroke-[3]" />
                  </div>
                  <span>Post uploaded successfully!</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-neutral-200">
                  <div className="w-3.5 h-3.5 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
                  <span>{topUploadBar.title} {topUploadBar.progress}%</span>
                </div>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* Launch Splash Screen */}
      {showSplash && <SplashScreen onFinished={() => setShowSplash(false)} />}

      {/* Non-auth Toast Notification (positioned cleanly below mobile header) */}
      {toastMessage && (
        <div className={`fixed ${isMobileLayout ? 'top-16' : 'top-16 lg:top-5'} left-1/2 -translate-x-1/2 z-[150] pointer-events-none bg-neutral-900/90 dark:bg-white/95 text-white dark:text-neutral-900 px-5 py-2.5 rounded-full text-xs font-semibold shadow-xl border border-white/10 dark:border-black/10 transition transform animate-fade-in select-none`}>
          {toastMessage}
        </div>
      )}

      {/* Main Layout (suspended with display:none when fullscreen camera is open to keep recording 30fps smooth) */}
      <div
        id="main-layout-container"
        className={isCreateModalOpen ? 'hidden' : 'flex w-full max-w-[100vw] min-h-screen overflow-x-clip'}
      >
        {/* Left Sidebar (Strictly desktop only: width >= 1024px AND non-coarse pointer) */}
        {!isMobileLayout && (
          <Sidebar
            currentTab={currentTab}
          onTabChange={handleTabChange}
          currentUser={currentUser}
          unreadMessagesCount={totalUnreadMessages}
          unreadAlertsCount={unreadAlertsCount}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onOpenCreateModal={handleOpenCreateModal}
          onOpenPhotoToReel={ENABLE_PHOTO_TO_REEL_ENTRY ? () => setIsPhotoToReelOpen(true) : undefined}
          onOpenNotifications={() => {
            setIsNotificationsModalOpen(true);
            setUnreadAlertsCount(0);
          }}
          onOpenGoogleLogin={handleTriggerGoogleAuth}
          onOpenSettings={() => setIsSettingsModalOpen(true)}
          onOpenLegalPolicies={() => {
            setLegalModalTab('privacy');
            setIsLegalModalOpen(true);
          }}
          onOpenSearch={() => setIsSearchOverlayOpen(true)}
          onOpenAdminPanel={() => {
            if (isSuperAdmin(currentUser)) {
              setIsAdminModDashboardOpen(true);
            }
          }}
          onLogout={handleLogout}
          isAuthenticated={isAuthenticated}
          currentLanguage={currentLanguage}
          />
        )}

        {/* Content Area */}
        <main
          id="main-content-area"
          className={`flex-1 flex flex-col min-w-0 w-full max-w-[100vw] overflow-x-clip ${currentTab === 'reels' ? 'h-[100dvh] pb-0 overflow-hidden' : isMobileLayout ? 'pb-28 scroll-smooth' : 'pb-28 lg:pb-16 scroll-smooth'}`}
        >
          {/* Mobile Top Header (hidden on reels for true edge-to-edge full-screen layout) */}
          {currentTab !== 'reels' && (
            <MobileHeader
              isMobileLayout={isMobileLayout}
              currentTab={currentTab}
              onTabChange={handleTabChange}
              currentUser={currentUser}
              unreadMessagesCount={totalUnreadMessages}
              unreadAlertsCount={unreadAlertsCount}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              onOpenCreateModal={handleOpenCreateModal}
              onOpenPhotoToReel={ENABLE_PHOTO_TO_REEL_ENTRY ? () => setIsPhotoToReelOpen(true) : undefined}
              onShowNotifications={() => {
                setIsNotificationsModalOpen(true);
                setUnreadAlertsCount(0);
              }}
              onOpenGoogleLogin={handleTriggerGoogleAuth}
              onOpenSettings={() => setIsSettingsModalOpen(true)}
              onOpenLegalPolicies={() => {
                setLegalModalTab('privacy');
                setIsLegalModalOpen(true);
              }}
              onOpenSearch={(query) => {
                setSearchOverlayInitialQuery(query || '');
                setIsSearchOverlayOpen(true);
              }}
              onOpenAdminPanel={() => {
                if (isSuperAdmin(currentUser)) {
                  setIsAdminModDashboardOpen(true);
                }
              }}
              currentLanguage={currentLanguage}
              searchableUsers={allSearchableUsers}
              onViewUser={handleViewUser}
            />
          )}

          {/* Tab 1: HOME FEED */}
          {currentTab === 'home' && (
            <div
              id="home-feed-scroll-container"
              onTouchStart={handleHomeTouchStart}
              onTouchMove={handleHomeTouchMove}
              onTouchEnd={handleHomeTouchEnd}
              className={`flex justify-center w-full ${isMobileLayout ? 'max-w-[100vw] px-0 py-0' : 'max-w-6xl mx-auto px-0 sm:px-4 py-0 lg:py-6'} overflow-x-clip touch-pan-y scroll-smooth overscroll-y-contain`}
            >
              {/* Feed Column */}
              <div
                id="home-feed-column"
                className={`w-full ${isMobileLayout ? 'max-w-[100vw]' : 'max-w-[470px] sm:max-w-[540px]'} shrink-0 flex flex-col overflow-x-clip`}
              >
                {/* Instagram-style Stories Strip */}
                <StoriesBar
                  stories={stories}
                  currentUser={currentUser}
                  onOpenStory={(idx) => setActiveStoryIndex(idx)}
                  onAddStory={handleAddStory}
                />

                {/* Language-First & Mood Filter Chips (compact row cleanly below Stories strip) */}
                <div
                  id="home-mood-chips-bar"
                  role="tablist"
                  aria-label="Feed language and mood filters"
                  className="w-full flex items-center gap-1.5 overflow-x-auto no-scrollbar px-3 py-2 bg-white dark:bg-neutral-950 border-b border-neutral-200/80 dark:border-neutral-800/80"
                >
                  {(['All', 'Bhojpuri', 'Hindi', 'Romantic', 'Bhakti', 'Comedy'] as const).map(
                    (chip) => {
                      const active = homeMoodChip === chip;
                      return (
                        <button
                          key={chip}
                          id={`home-mood-chip-${chip.toLowerCase()}`}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setHomeMoodChip(chip)}
                          className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer active:scale-95 border ${
                            active
                              ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-neutral-900 dark:border-white shadow-xs'
                              : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200/80 dark:border-neutral-800 hover:bg-neutral-200/70 dark:hover:bg-neutral-800'
                          }`}
                        >
                          {chip}
                        </button>
                      );
                    }
                  )}
                </div>

                {/* Discovery Cards for Low-Follower Users */}
                {showLowFollowerDiscovery && (
                  <HomeDiscoveryCards
                    activeMood={homeMoodChip}
                    preferredLanguage={currentLanguage}
                    trendingPosts={trendingLanguagePosts}
                    newCreators={suggestedCreators}
                    followedUsers={followedUsers}
                    onOpenPost={(p) => {
                      if (p.mediaType === 'video') {
                        if (p.videoType === 'long') {
                          pauseAllMedia();
                          setActiveLongVideoPost(p);
                          return;
                        }
                        handleOpenReelFromPost(p);
                        return;
                      }
                      pauseAllMedia();
                      setSelectedPostDetail(p);
                    }}
                    onViewUser={handleViewUser}
                    onToggleFollow={handleToggleFollow}
                  />
                )}

                {/* Posts Feed */}
                <div className="space-y-2">
                  {sortedFeedPosts.length === 0 ? (
                    <div
                      id="feed-empty-state"
                      className="flex flex-col items-center justify-center p-8 py-14 text-center bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl my-3 shadow-xs"
                    >
                      <div className="w-16 h-16 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-500 flex items-center justify-center mb-4 border border-rose-200 dark:border-rose-900/60 shadow-xs">
                        <Sparkles className="w-8 h-8 stroke-[1.8]" />
                      </div>
                      <h3 className="text-base font-bold text-neutral-900 dark:text-white mb-1.5">
                        {homeMoodChip !== 'All'
                          ? `Abhi "${homeMoodChip}" category mein koi post nahi hai.`
                          : 'Abhi koi reel ya post nahi hai. Pehli post karein!'}
                      </h3>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-xs mb-5 leading-relaxed">
                        {homeMoodChip !== 'All'
                          ? 'Sabhi posts dekhne ke liye "All" chip chunein ya nayi post upload karein!'
                          : 'Niche diye gaye button par click karke apni pehli photo ya video upload karein!'}
                      </p>
                      <div className="flex items-center gap-2">
                        {homeMoodChip !== 'All' && (
                          <button
                            type="button"
                            onClick={() => setHomeMoodChip('All')}
                            className="px-5 py-3 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-neutral-900 dark:text-white text-xs font-bold transition active:scale-95 cursor-pointer"
                          >
                            Show All Posts
                          </button>
                        )}
                        <button
                          id="empty-feed-create-post-btn"
                          onClick={handleOpenCreateModal}
                          className="px-6 py-3 rounded-xl bg-gradient-to-r from-amber-500 via-rose-500 to-fuchsia-600 hover:opacity-95 text-white text-xs font-bold shadow-md transition active:scale-95 flex items-center gap-2 cursor-pointer"
                        >
                          <Plus className="w-4 h-4 stroke-[3]" />
                          <span>Upload First Post</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    feedItemsWithAds.map((item, idx) => {
                      if (adMobService.isAdItem(item)) {
                        return (
                          <AdMobNativeFeedAd
                            key={`feed-ad-${item.id}`}
                            ad={item}
                            onHideAd={(id) => {
                              adMobService.hideAd(id);
                              setBlockedVersion((v) => v + 1);
                            }}
                          />
                        );
                      }
                      const post = item as Post;
                      return (
                        <FeedPostCard
                          key={post.id}
                          post={post}
                          currentUser={currentUser}
                          onToggleLike={handleToggleLike}
                          onToggleSave={handleToggleSave}
                          onAddComment={handleAddComment}
                          isFollowing={Boolean(
                            followedUsers[post.username] ||
                            (post.userId && followedUsers[post.userId])
                          )}
                          onToggleFollow={() => handleToggleFollow(post.username, post.userId)}
                          onShare={(p) => {
                            setSharePost(p);
                            recommendationEngine.recordInteraction(p.category || 'Vlogging', 'share');
                          }}
                          onOpenDetail={(p) => {
                            if (p.mediaType === 'video') {
                              if (p.videoType === 'long') {
                                pauseAllMedia();
                                setActiveLongVideoPost(p);
                                return;
                              }
                              handleOpenReelFromPost(p);
                              return;
                            }
                            pauseAllMedia();
                            setSelectedPostDetail(p);
                          }}
                          onOpenReel={handleOpenReelFromPost}
                          onOpenLongVideo={(p) => {
                            pauseAllMedia();
                            setActiveLongVideoPost(p);
                          }}
                          onOpenAudio={(p) => {
                            pauseAllMedia();
                            setActiveAudioSheet({
                              audioTitle: p.audioTitle || p.title || 'Original Audio',
                              audioArtist: p.audioArtist || p.username,
                              audioUrl: p.audioUrl,
                              audioCoverUrl: p.audioCover || p.thumbnailUrl || p.userAvatar,
                              reelId: p.id,
                            });
                          }}
                          onOpenFullScreen={(p) => {
                            if (p.mediaType === 'video') {
                              if (p.videoType === 'long') {
                                pauseAllMedia();
                                setActiveLongVideoPost(p);
                                return;
                              }
                              handleOpenReelFromPost(p);
                              return;
                            }
                            handleOpenFullScreen(p, sortedFeedPosts);
                          }}
                          onOpenComments={(p) => {
                            if (!isAuthenticated) {
                              handleTriggerGoogleAuth();
                              return;
                            }
                            setActiveCommentsPostId(p.id);
                          }}
                          onViewUser={handleViewUser}
                          onNotInterested={handleNotInterestedPost}
                          onShowMore={handleShowMorePost}
                          onReportPost={handleQuickReportPost}
                          onBlockUser={handleUserBlocked}
                          onUpdatePostPrivacy={handleUpdatePostPrivacy}
                          currentLanguage={currentLanguage}
                        />
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right Suggestions Column (Strictly desktop only) */}
              {!isMobileLayout && (
                <RightSuggestionsSidebar
                  currentUser={currentUser}
                  onViewUser={handleViewUser}
                  creators={suggestedCreators}
                  currentLanguage={currentLanguage}
                  followedUsers={followedUsers}
                  onToggleFollow={handleToggleFollow}
                  onSeeAll={() => handleTabChange('explore')}
                  onOpenLegalPolicies={(tab) => {
                    setLegalModalTab(tab || 'privacy');
                    setIsLegalModalOpen(true);
                  }}
                  onDeleteAccount={() => setIsAccountDeletionModalOpen(true)}
                />
              )}
            </div>
          )}

          {/* Tab 2: EXPLORE GRID */}
          {currentTab === 'explore' && (
            <ErrorBoundary compact fallbackTitle="Explore Feed">
              <ExploreView
                posts={allExploreItems}
                currentUser={currentUser}
                searchableUsers={allSearchableUsers}
                followedUsers={followedUsers}
                onToggleFollow={handleToggleFollow}
                onSelectPost={(p) => {
                  if (p.mediaType === 'video') {
                    handleOpenReelFromPost(p);
                  } else {
                    handleOpenFullScreen(p, allExploreItems);
                  }
                }}
                onViewUser={handleViewUser}
                onUseAudio={handleUseAudio}
                currentLanguage={currentLanguage}
              />
            </ErrorBoundary>
          )}

          {/* Tab 3: REELS FEED */}
          {currentTab === 'reels' && (
            <div className="w-full h-[100dvh] flex-1 flex justify-center items-center p-0 m-0 bg-black overflow-hidden">
              <ErrorBoundary compact fallbackTitle="Reels Player">
                <ReelsView
                  reels={unblockedReels}
                  currentUser={currentUser}
                  initialReelId={targetReelId}
                  initialReelIndex={targetReelIndex}
                  onActiveReelChange={handleActiveReelChange}
                  onBack={() => setCurrentTab('home')}
                  isActive={
                    currentTab === 'reels' &&
                    !isCreateModalOpen &&
                    !isCreateStoryModalOpen &&
                    activeStoryIndex === null &&
                    !selectedPostDetail &&
                    !(fullScreenViewerState && fullScreenViewerState.isOpen) &&
                    !isUgcConsentModalOpen &&
                    !isGoogleAuthModalOpen
                  }
                  onToggleLike={handleToggleLikeReel}
                  onToggleSave={handleToggleSaveReel}
                  onAddComment={handleAddReelComment}
                  onShare={handleShareReel}
                  onViewUser={handleViewUser}
                  onToggleFollow={handleToggleFollow}
                  followedUsers={followedUsers}
                  onUseAudio={handleUseAudio}
                  onReportReel={(r, reason) => handleReportSubmitted(r.id, reason)}
                  onBlockUser={(u) => handleUserBlocked(u)}
                  canDeleteFromProfile={false}
                  onUpdatePostPrivacy={handleUpdatePostPrivacy}
                  onUploadReel={handleOpenCreateModal}
                  onRefreshReels={handleRefreshFeed}
                  isRefreshing={isRefreshingFeed}
                  onRequireAuth={() => {
                    handleTriggerGoogleAuth();
                  }}
                  currentLanguage={currentLanguage}
                />
              </ErrorBoundary>
            </div>
          )}

          {/* Tab 4: DIRECT MESSAGES */}
          {currentTab === 'messages' && (
            <DirectMessagesView
              currentUser={currentUser}
              conversations={conversations}
              onSendMessage={handleSendMessage}
            />
          )}

          {/* Tab 5: USER PROFILE */}
          {currentTab === 'profile' && (
            isGuestOrLoggedOutAccount(currentUser) ? (
              <div
                id="profile-signin-required-card"
                className="max-w-md mx-auto my-12 px-6 py-10 rounded-3xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xl text-center flex flex-col items-center gap-4"
              >
                <JhalakLogo size={52} showGlow={false} />
                <div className="space-y-1.5">
                  <h2 className="text-xl font-bold text-neutral-900 dark:text-white">
                    Sign in to your Profile
                  </h2>
                  <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 leading-relaxed">
                    Sign in with Google to manage your Jhalak Reels profile, uploads, and saved posts.
                  </p>
                </div>
                <button
                  id="profile-signin-google-btn"
                  type="button"
                  onClick={handleTriggerGoogleAuth}
                  className="w-full py-3.5 px-5 bg-white dark:bg-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-700 text-neutral-900 dark:text-white border border-neutral-300 dark:border-neutral-700 rounded-2xl font-bold text-sm shadow-xs transition flex items-center justify-center gap-3 cursor-pointer active:scale-98"
                >
                  <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" />
                    <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
                  </svg>
                  <span>Sign in with Google</span>
                </button>
              </div>
            ) : (
            <ProfileView
              user={currentUser}
              currentUser={currentUser}
              isOwnProfile={true}
              followedUsers={followedUsers}
              onToggleFollow={handleToggleFollow}
              onSelectUser={(u, _id, userObj) => handleViewUser(u, userObj)}
              userPosts={userPosts}
              savedPosts={savedPosts}
              onOpenEditProfile={() => setIsEditProfileOpen(true)}
              onOpenSettings={() => setIsSettingsModalOpen(true)}
              requestedTab={profileTabRequest}
              onSelectPost={(p, contextList) => {
                const isOwnItem = isPostOwnedByUser(
                  p,
                  currentUser,
                  auth.currentUser?.uid,
                  auth.currentUser?.email
                );
                const isVid =
                  p.mediaType === 'video' ||
                  Boolean((p as any).videoUrl) ||
                  /\.(mp4|webm|mov|m4v|3gp)(\?|$)/i.test(p.mediaUrl || p.downloadURL || '') ||
                  String(p.id || '').startsWith('reel-');
                const fallbackList =
                  contextList && contextList.length > 0
                    ? contextList
                    : [...userPosts, ...savedPosts];
                if (isVid && !isOwnItem) {
                  handleOpenReelFromPost(p);
                } else {
                  handleOpenFullScreen(p, fallbackList, isOwnItem);
                }
              }}
              onDeletePost={(postId) => handleDeletePost(postId, { source: 'profile' })}
              onUpdatePostPrivacy={handleUpdatePostPrivacy}
              onOpenStoryModal={() => {
                if (stories.length > 0) setActiveStoryIndex(0);
                else showToast('No active stories 📸');
              }}
              onOpenGoogleLogin={handleTriggerGoogleAuth}
              onOpenLegalPolicies={() => {
                setLegalModalTab('privacy');
                setIsLegalModalOpen(true);
              }}
              onDeleteAccount={() => setIsAccountDeletionModalOpen(true)}
              onOpenAdminPanel={() => {
                if (isSuperAdmin(currentUser)) {
                  setIsAdminModDashboardOpen(true);
                }
              }}
              onLogout={handleLogout}
              currentLanguage={currentLanguage}
            />
            )
          )}
        </main>

        {/* 1. Google AdMob / AdSense Banner Ad at the bottom (Unit ca-app-pub-7598643408736998/4957139129) */}
        {activeStoryIndex === null && currentTab !== 'reels' && (
          <AdMobBannerAd isMobileLayout={isMobileLayout} />
        )}

        {/* Mobile Bottom Navigation Bar */}
        <MobileBottomNav
          isMobileLayout={isMobileLayout}
          currentTab={currentTab}
          onTabChange={handleTabChange}
          currentUser={currentUser}
          unreadMessagesCount={totalUnreadMessages}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onOpenCreateModal={handleOpenCreateModal}
          currentLanguage={currentLanguage}
        />
      </div>

      {/* MODAL 1: Story Viewer Fullscreen */}
      {activeStoryIndex !== null && stories.length > 0 && !!stories[activeStoryIndex] && (
        <StoryViewerModal
          stories={stories}
          initialGroupIndex={activeStoryIndex}
          onClose={() => setActiveStoryIndex(null)}
          onMarkSeen={handleMarkStorySeen}
        />
      )}

      {/* MODAL 1B: Dual Upload Picker (Short Reel 9:16 vs Long Video 16:9) */}
      <DualUploadPickerModal
        isOpen={isUploadPickerOpen}
        onClose={() => setIsUploadPickerOpen(false)}
        onSelectShortReel={() => {
          setIsUploadPickerOpen(false);
          setIsCreateModalOpen(true);
        }}
        onSelectLongVideo={() => {
          setIsUploadPickerOpen(false);
          setIsLongVideoUploadOpen(true);
        }}
      />

      {/* MODAL 1C: YouTube-style Long Video Uploader */}
      <LongVideoUploadModal
        isOpen={isLongVideoUploadOpen}
        currentUser={currentUser}
        onClose={() => setIsLongVideoUploadOpen(false)}
        onPostCreated={(newPost) => {
          handlePostCreated(newPost);
          setIsLongVideoUploadOpen(false);
          setCurrentTab('home');
        }}
        onShowToast={showToast}
      />

      {/* MODAL 1D: YouTube-style Long Video Watch Player */}
      <LongVideoWatchModal
        post={
          activeLongVideoPost
            ? posts.find((p) => p.id === activeLongVideoPost.id) || activeLongVideoPost
            : null
        }
        onClose={() => setActiveLongVideoPost(null)}
        onToggleLike={handleToggleLike}
        onToggleSave={handleToggleSave}
        onShare={(p) => setSharePost(p)}
        onViewUser={(username) => {
          setActiveLongVideoPost(null);
          handleViewUser(username);
        }}
        onOpenAudio={(p) => {
          pauseAllMedia();
          setActiveAudioSheet({
            audioTitle: p.audioTitle || p.title || 'Original Audio',
            audioArtist: p.audioArtist || p.username,
            audioUrl: p.audioUrl,
            audioCoverUrl: p.audioCover || p.thumbnailUrl || p.userAvatar,
            reelId: p.id,
          });
        }}
      />

      {/* MODAL 1E: Shared Audio & Remix Hub Sheet (opened from Feed Cards or Long Video Watch Player) */}
      {activeAudioSheet && (
        <AudioDetailSheet
          isOpen={Boolean(activeAudioSheet)}
          onClose={() => setActiveAudioSheet(null)}
          audioTitle={activeAudioSheet.audioTitle}
          audioArtist={activeAudioSheet.audioArtist}
          audioUrl={activeAudioSheet.audioUrl}
          audioCoverUrl={activeAudioSheet.audioCoverUrl}
          currentReelId={activeAudioSheet.reelId}
          allReels={reels}
          onUseAudio={(audioTitle, audioArtist, audioUrl, audioCover) => {
            setActiveAudioSheet(null);
            handleUseAudio(audioTitle, audioArtist, audioUrl, audioCover);
          }}
          onSelectReel={(reelId) => {
            setActiveAudioSheet(null);
            const found =
              posts.find((p) => p.id === reelId || p.id === `reel-${reelId}`) ||
              reels.find((r) => r.id === reelId || r.id === `reel-${reelId}`);
            if (found) {
              handleOpenReelFromPost(found as any);
            }
          }}
        />
      )}

      {/* MODAL 2: Full-Screen Instagram Camera (directly in REEL mode, no white modal dialog) */}
      {isCreateModalOpen && (
        <CameraModal
          initialMode="REEL"
          initialAudio={createInitialAudio}
          currentUser={currentUser}
          onClose={() => {
            setIsCreateModalOpen(false);
            setCreateInitialAudio(undefined);
          }}
          onPostCreated={(newPost, newReel) => {
            handlePostCreated(newPost, newReel);
            setIsCreateModalOpen(false);
            setCreateInitialAudio(undefined);
          }}
          onAddStory={(mediaUrl, mediaType, caption) => {
            handleAddStorySlide(mediaUrl, mediaType, caption);
            setIsCreateModalOpen(false);
            setCreateInitialAudio(undefined);
          }}
          onShowToast={showToast}
        />
      )}

      {/* MODAL 2B: Photo + Audio to Reel Creator (disabled via ENABLE_PHOTO_TO_REEL_ENTRY flag) */}
      {ENABLE_PHOTO_TO_REEL_ENTRY && (
        <PhotoToReelModal
          isOpen={isPhotoToReelOpen}
          currentUser={currentUser}
          onClose={() => setIsPhotoToReelOpen(false)}
          onPostCreated={(newPost, newReel) => {
            handlePostCreated(newPost, newReel);
            setIsPhotoToReelOpen(false);
          }}
          onShowToast={showToast}
        />
      )}

      {/* MODAL 3: Post Detail View */}
      {selectedPostDetail && (
        <PostDetailModal
          post={selectedPostDetail}
          currentUser={currentUser}
          onClose={() => setSelectedPostDetail(null)}
          onToggleLike={handleToggleLike}
          onToggleSave={handleToggleSave}
          onAddComment={handleAddComment}
          onShare={(p) => setSharePost(p)}
          onViewUser={handleViewUser}
          onOpenFullScreen={(p) => handleOpenFullScreen(p, posts)}
          onReportPost={(p) => {
            setSelectedPostDetail(null);
            handleQuickReportPost(p);
          }}
          onBlockUser={(u) => {
            setSelectedPostDetail(null);
            handleUserBlocked(u);
          }}
          canDelete={false}
          onUpdatePostPrivacy={handleUpdatePostPrivacy}
        />
      )}

      {/* MODAL: Full-Screen Media Viewer (Reels / TikTok Vertical Scroll) */}
      {fullScreenViewerState && fullScreenViewerState.isOpen && (
        <ErrorBoundary
          compact
          fallbackTitle="Video Player"
          onReset={() => setFullScreenViewerState(null)}
        >
          <FullScreenMediaViewer
            posts={fullScreenViewerState.posts}
            initialPostId={fullScreenViewerState.initialPostId}
            currentUser={currentUser}
            onClose={() => setFullScreenViewerState(null)}
            onToggleLike={handleToggleLike}
            onToggleSave={handleToggleSave}
            onAddComment={handleAddComment}
            onShare={(p) => setSharePost(p)}
            onViewUser={handleViewUser}
            onReportPost={(p) => {
              setFullScreenViewerState(null);
              handleQuickReportPost(p);
            }}
            onBlockUser={(u) => {
              setFullScreenViewerState(null);
              handleUserBlocked(u);
            }}
            canDelete={Boolean(fullScreenViewerState.fromOwnProfile)}
            onDeletePost={
              fullScreenViewerState.fromOwnProfile
                ? (postId) => handleDeletePost(postId, { source: 'profile' })
                : undefined
            }
            onUpdatePostPrivacy={handleUpdatePostPrivacy}
            onShowToast={showToast}
          />
        </ErrorBoundary>
      )}

      {/* MODAL 4: Share Modal */}
      {sharePost && (
        <ShareModal
          post={sharePost}
          conversations={conversations}
          onClose={() => setSharePost(null)}
          onSendToChat={(convId, msg) => {
            handleSendMessage(convId, msg);
            showToast('Message sent!');
          }}
        />
      )}

      {/* MODAL 5: Edit Profile */}
      {isEditProfileOpen && (
        <EditProfileModal
          user={currentUser}
          onClose={() => setIsEditProfileOpen(false)}
          onSave={handleSaveProfile}
          currentLanguage={currentLanguage}
        />
      )}

      {/* MODAL 6: Profile Settings & Language Switcher Modal */}
      <ProfileSettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        currentUser={currentUser}
        currentLanguage={currentLanguage}
        onLanguageChange={handleLanguageChange}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onOpenEditProfile={() => {
          setIsSettingsModalOpen(false);
          setIsEditProfileOpen(true);
        }}
        onOpenSavedPosts={() => {
          setIsSettingsModalOpen(false);
          setProfileTabRequest({ tab: 'saved', key: Date.now() });
          setCurrentTab('profile');
        }}
        onOpenMonetization={() => {
          setIsSettingsModalOpen(false);
          setProfileTabRequest({ tab: 'earn', key: Date.now() });
          setCurrentTab('profile');
        }}
        onOpenLegalPolicies={(tab) => {
          setLegalModalTab(tab || 'privacy');
          setIsLegalModalOpen(true);
        }}
        onOpenModerationDashboard={() => {
          setIsSettingsModalOpen(false);
          if (isSuperAdmin(currentUser)) {
            setIsAdminModDashboardOpen(true);
          }
        }}
        onDeleteAccount={handleDeleteAccount}
        onLogout={handleLogout}
        postsCount={posts.filter((p) => p.username === currentUser.username || p.userId === currentUser.id).length}
        reelsCount={reels.filter((r) => r.username === currentUser.username || r.userId === currentUser.id).length}
        commentsCount={
          posts.reduce((acc, p) => acc + (p.comments?.filter((c) => c.username === currentUser.username).length || 0), 0) +
          reels.reduce((acc, r) => acc + (r.comments?.filter((c) => c.username === currentUser.username).length || 0), 0)
        }
      />

      {/* MODAL 7: Google Account & Login Modal */}
      <GoogleAuthModal
        isOpen={isGoogleAuthModalOpen}
        onClose={() => {
          setGoogleAuthError(null);
          setIsGoogleAuthModalOpen(false);
        }}
        onLoginSuccess={handleGoogleLoginSuccess}
        onContinueAsGuest={handleExploreAsGuest}
        onShowToast={showToast}
        initialError={googleAuthError}
        onClearError={() => setGoogleAuthError(null)}
        onOpenLegalPolicy={(tab) => {
          setLegalModalTab(tab);
          setIsLegalModalOpen(true);
        }}
      />

      {/* MODAL 8: Instagram Modern Mobile Bottom-Sheet Comments */}
      {activeCommentsPost && (
        <CommentsBottomSheet
          isOpen={true}
          onClose={() => setActiveCommentsPostId(null)}
          comments={activeCommentsPost.comments}
          currentUser={currentUser}
          targetAuthorUsername={activeCommentsPost.username}
          onAddComment={(text, mediaUrl, mediaType) => {
            handleAddComment(activeCommentsPost.id, text, mediaUrl, mediaType);
          }}
          onToggleCommentLike={(commentId) => {
            handleToggleCommentLike(activeCommentsPost.id, commentId);
          }}
          onViewUser={(username) => {
            setActiveCommentsPostId(null);
            handleViewUser(username);
          }}
        />
      )}

      {/* MODAL 9: Safety & Moderation (Report / Block) */}
      <ReportModal
        isOpen={!!reportTarget}
        onClose={() => setReportTarget(null)}
        target={reportTarget}
        initialMode={reportTarget?.mode || 'report'}
        onReportSubmitted={handleReportSubmitted}
        onUserBlocked={handleUserBlocked}
      />

      {/* MODAL 10: In-App Privacy Policy & Terms of Service (Play Store Compliance) */}
      <LegalPoliciesModal
        isOpen={isLegalModalOpen}
        onClose={() => setIsLegalModalOpen(false)}
        initialTab={legalModalTab}
        onOpenDeleteAccount={() => {
          setIsLegalModalOpen(false);
          setIsAccountDeletionModalOpen(true);
        }}
      />

      {/* MODAL: Direct Google Play Compliant Account & Data Deletion Modal */}
      <AccountDeletionModal
        isOpen={isAccountDeletionModalOpen}
        onClose={() => setIsAccountDeletionModalOpen(false)}
        currentUser={currentUser}
        postsCount={userPosts.length}
        reelsCount={reels.filter((r) => r.username === currentUser.username || r.userId === currentUser.id).length}
        commentsCount={
          posts.reduce((acc, p) => acc + (p.comments?.filter((c) => c.username === currentUser.username).length || 0), 0) +
          reels.reduce((acc, r) => acc + (r.comments?.filter((c) => c.username === currentUser.username).length || 0), 0)
        }
        onConfirmDelete={() => {
          setIsAccountDeletionModalOpen(false);
          handleDeleteAccount();
        }}
      />

      {/* MODAL 11: First-Time UGC Community Guidelines & Creator Terms Consent (Play Store UGC Policy Compliance) */}
      <UGCCommunityGuidelinesModal
        isOpen={isUgcConsentModalOpen}
        onAccept={handleUgcConsentAgreed}
        onDecline={() => {
          setIsUgcConsentModalOpen(false);
          setPendingAudioForUgcConsent(null);
        }}
        onOpenFullPolicy={(tab) => {
          setLegalModalTab(tab);
          setIsLegalModalOpen(true);
        }}
      />

      {/* OVERLAY: Live Search & Explore Overlay */}
      {isSearchOverlayOpen && (
        <div
          id="search-explore-overlay"
          className="fixed inset-0 z-50 bg-white dark:bg-neutral-950 flex flex-col overflow-y-auto animate-in fade-in slide-in-from-top-2 duration-150 select-none"
        >
          {/* Top Navigation Bar of Search Overlay */}
          <div className="sticky top-0 z-30 bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md border-b border-neutral-200/80 dark:border-neutral-800/80 px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 shadow-2xs">
            <div className="flex items-center gap-2.5">
              <button
                id="close-search-overlay-btn"
                type="button"
                onClick={() => setIsSearchOverlayOpen(false)}
                className="p-1.5 sm:p-2 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 transition cursor-pointer active:scale-95"
                aria-label="Back"
                title="Back"
              >
                <ArrowLeft className="w-5 h-5 stroke-[2]" />
              </button>
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-rose-500 via-amber-500 to-rose-600 flex items-center justify-center text-white shadow-xs">
                  <Search className="w-3.5 h-3.5 stroke-[2.5]" />
                </div>
                <div className="flex flex-col text-left">
                  <h2 className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-white leading-tight">
                    Search Bhojpuri Reels & Stars
                  </h2>
                  <span className="text-[10px] sm:text-[11px] font-bold text-amber-500 dark:text-amber-400 uppercase tracking-wider leading-none">
                    Trending Creators, Tags & Music
                  </span>
                </div>
              </div>
            </div>
            <button
              id="done-search-overlay-btn"
              type="button"
              onClick={() => setIsSearchOverlayOpen(false)}
              className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 transition cursor-pointer"
            >
              Done
            </button>
          </div>

          {/* Explore & Search View Body */}
          <div className="flex-1 pb-16">
            <ErrorBoundary compact fallbackTitle="Search & Explore" onReset={() => setIsSearchOverlayOpen(false)}>
              <ExploreView
                posts={allExploreItems}
                currentUser={currentUser}
                searchableUsers={allSearchableUsers}
                followedUsers={followedUsers}
                onToggleFollow={handleToggleFollow}
                initialQuery={searchOverlayInitialQuery}
                onSelectPost={(p) => {
                  setIsSearchOverlayOpen(false);
                  handleOpenFullScreen(p, allExploreItems);
                }}
                onViewUser={(username) => {
                  setIsSearchOverlayOpen(false);
                  handleViewUser(username);
                }}
                onUseAudio={(title, artist, audioUrl, coverUrl) => {
                  setIsSearchOverlayOpen(false);
                  handleUseAudio(title, artist, audioUrl, coverUrl);
                }}
                onClose={() => setIsSearchOverlayOpen(false)}
                currentLanguage={currentLanguage}
                autoFocusSearch={true}
              />
            </ErrorBoundary>
          </div>
        </div>
      )}

      {/* MODAL 11: Real User Story Creator */}
      <CreateStoryModal
        isOpen={isCreateStoryModalOpen}
        onClose={() => setIsCreateStoryModalOpen(false)}
        onAddStory={handleAddStorySlide}
        currentUser={currentUser}
      />

      {/* MODAL 12: Notifications Clean View */}
      <NotificationsModal
        isOpen={isNotificationsModalOpen}
        onClose={() => setIsNotificationsModalOpen(false)}
        currentUser={currentUser}
        unreadCount={unreadAlertsCount}
        onMarkAllAsRead={() => setUnreadAlertsCount(0)}
        onSelectUser={(u) => handleViewUser(u)}
        onSelectPost={(postId) => {
          const found =
            posts.find((p) => p.id === postId || p.id === `reel-${postId}`) ||
            reels.find((r) => r.id === postId || r.id === `reel-${postId}`);
          if (found) {
            if ((found as any).mediaType === 'video' || 'videoUrl' in found) {
              handleOpenReelFromPost(found as any);
            } else {
              setSelectedPostDetail(found as Post);
            }
          }
        }}
        currentLanguage={currentLanguage}
      />

      {/* MODAL 13: Admin Moderation Dashboard (Auto-flagged & Multi-Report Queue, Super Admin strictly for Brijmohan83097@gmail.com) */}
      {isSuperAdmin(currentUser) && (
        <AdminModerationDashboard
          isOpen={isAdminModDashboardOpen}
          onClose={() => setIsAdminModDashboardOpen(false)}
          currentUser={currentUser}
          posts={posts}
          reels={reels}
          onKeepPost={handleAdminKeepPost}
          onDeletePostPermanently={handleAdminDeletePostPermanently}
          onBanUserAccount={handleAdminBanUser}
          onUnbanUser={handleAdminUnbanUser}
        />
      )}

      {/* MODAL 14: Instagram-Style User Profile View */}
      {selectedProfileUser && (
        <div
          id="user-profile-view-modal"
          className="fixed inset-0 z-50 bg-white dark:bg-black overflow-y-auto"
        >
          {/* Top Sticky Header */}
          <div className="sticky top-0 z-40 bg-white/95 dark:bg-black/95 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 px-4 py-3 flex items-center justify-between max-w-4xl mx-auto">
            <div className="flex items-center gap-3">
              <button
                id="user-profile-back-btn"
                onClick={() => setSelectedProfileUser(null)}
                className="p-2 -ml-2 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 transition cursor-pointer"
                aria-label="Back"
                title="Go back"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div>
                <h2 className="font-bold text-sm sm:text-base text-neutral-900 dark:text-white flex items-center gap-1.5">
                  <span>{selectedProfileUser.username}</span>
                  {selectedProfileUser.isVerified && (
                    <BadgeCheck className="w-4 h-4 text-sky-500 fill-sky-500" />
                  )}
                </h2>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  {selectedUserPosts.length} {t.posts || 'posts'}
                </p>
              </div>
            </div>

            {(() => {
              const isSelf = Boolean(
                isAuthenticated &&
                  selectedProfileUser.id &&
                  currentUser.id &&
                  selectedProfileUser.id.toLowerCase() === currentUser.id.toLowerCase()
              );

              return !isSelf ? (
                <button
                  id={`modal-follow-top-btn-${selectedProfileUser.username}`}
                  onClick={() => {
                    handleToggleFollow(selectedProfileUser.username, selectedProfileUser.id);
                  }}
                  className={`px-4 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 cursor-pointer shadow-sm ${
                    followedUsers[selectedProfileUser.username] ||
                    followedUsers[`@${selectedProfileUser.username}`] ||
                    (selectedProfileUser.id && followedUsers[selectedProfileUser.id])
                      ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                      : 'bg-gradient-to-r from-rose-500 to-pink-500 hover:from-rose-600 hover:to-pink-600 text-white shadow-rose-500/20'
                  }`}
                >
                  {followedUsers[selectedProfileUser.username] ||
                  followedUsers[`@${selectedProfileUser.username}`] ||
                  (selectedProfileUser.id && followedUsers[selectedProfileUser.id])
                    ? (t.following || 'Following')
                    : (t.follow || 'Follow')}
                </button>
              ) : null;
            })()}
          </div>

          <div className="pt-2 pb-16">
            {(() => {
              const isSelf = Boolean(
                isAuthenticated &&
                  selectedProfileUser.id &&
                  currentUser.id &&
                  selectedProfileUser.id.toLowerCase() === currentUser.id.toLowerCase()
              );

              return (
                <ProfileView
                  user={selectedProfileUser}
                  currentUser={currentUser}
                  isOwnProfile={isSelf}
                  isFollowing={!isSelf && Boolean(
                    followedUsers[selectedProfileUser.username] ||
                      followedUsers[`@${selectedProfileUser.username}`] ||
                      (selectedProfileUser.id && followedUsers[selectedProfileUser.id])
                  )}
                  followedUsers={followedUsers}
                  onToggleFollow={(u, id) => handleToggleFollow(u, id)}
                  onSelectUser={(u, _id, userObj) => handleViewUser(u, userObj)}
                  onBack={() => setSelectedProfileUser(null)}
                  onStartChat={(targetUser) => {
                    setSelectedProfileUser(null);
                    setCurrentTab('messages');
                  }}
                  userPosts={selectedUserPosts}
                  savedPosts={[]}
                  onOpenEditProfile={() => setIsEditProfileOpen(true)}
                  onOpenSettings={() => setIsSettingsModalOpen(true)}
                  onSelectPost={(p, contextList) => {
                    const isVid =
                      p.mediaType === 'video' ||
                      Boolean((p as any).videoUrl) ||
                      /\.(mp4|webm|mov|m4v|3gp)(\?|$)/i.test(p.mediaUrl || p.downloadURL || '') ||
                      String(p.id || '').startsWith('reel-');
                    const fallbackList =
                      contextList && contextList.length > 0
                        ? contextList
                        : selectedUserPosts;
                    if (isVid && !isSelf) {
                      setSelectedProfileUser(null);
                      handleOpenReelFromPost(p);
                    } else {
                      handleOpenFullScreen(p, fallbackList, isSelf);
                    }
                  }}
                  onOpenStoryModal={() => {
                    if (stories.length > 0) setActiveStoryIndex(0);
                    else showToast('No active stories 📸');
                  }}
                  onDeletePost={
                    isSelf
                      ? (postId) => handleDeletePost(postId, { source: 'profile' })
                      : undefined
                  }
                  onUpdatePostPrivacy={handleUpdatePostPrivacy}
                  currentLanguage={currentLanguage}
                />
              );
            })()}
          </div>
        </div>
      )}

      {/* Quick Report Confirmation Dialog */}
      {quickReportDialogInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="relative w-full max-w-sm bg-white dark:bg-neutral-900 rounded-2xl overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800 p-6 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
              <CheckCircle className="w-8 h-8" />
            </div>
            <div className="space-y-1.5">
              <h3 className="font-bold text-base text-neutral-900 dark:text-white">
                Report Submitted
              </h3>
              <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                Thank you for reporting. This post has been submitted for review and hidden from your feed.
              </p>
            </div>
            <div className="pt-2 flex flex-col gap-2">
              <button
                id="btn-confirm-report-ack"
                type="button"
                onClick={() => setQuickReportDialogInfo(null)}
                className="w-full py-2.5 px-4 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-semibold text-xs transition active:scale-[0.99] cursor-pointer"
              >
                Done
              </button>
              <button
                id="btn-report-specify-reason"
                type="button"
                onClick={() => {
                  const targetInfo = quickReportDialogInfo;
                  setQuickReportDialogInfo(null);
                  setReportTarget({
                    id: targetInfo.id,
                    type: 'post',
                    username: targetInfo.username,
                    mode: 'report',
                  });
                }}
                className="w-full py-2 px-4 rounded-xl text-xs text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 font-medium transition cursor-pointer"
              >
                Specify Violation Reason (Optional)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Creator Niche Setup Modal - Show only once on first app setup */}
      <CreatorNicheSetupModal
        isOpen={showNicheSetup}
        currentNiche={currentUser.creatorCategory || 'Vlogging'}
        onSaveNiche={handleSaveCreatorNiche}
      />
    </div>
  );
}
