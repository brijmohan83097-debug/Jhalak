import React, { useState, useEffect, useRef } from 'react';
import {
  Grid,
  Bookmark,
  Tag,
  Settings,
  BadgeCheck,
  ExternalLink,
  Plus,
  Camera,
  Film,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  ArrowLeft,
  X,
  Users,
  UserCheck,
  UserPlus,
  Search,
  Loader2,
  IndianRupee,
  Image as ImageIcon,
  Upload,
  Coins,
} from 'lucide-react';
import { User, Post } from '../types';
import { SupportedLanguage, translations, SUPPORTED_LANGUAGES } from '../translations';
import { safeSetItem } from '../utils/safeStorage';
import { isSuperAdmin } from '../constants/admin';
import { moderationService } from '../services/moderationService';
import {
  auth,
  subscribeToFollowersList,
  subscribeToFollowingList,
  toggleFollowUser as toggleFollowUserInFirestore,
  loadUserPosts as loadUserPostsFromFirestore,
  getUserProfile,
  updateUserBanner,
  uploadProfileBanner,
  fetchPublicUserBanner,
  fetchCreatorCoinBalance,
} from '../services/supabaseService';
import { isPostOwnedByUser, isSameUserProfile } from '../utils/ownership';
import {
  createVideoFallbackDataUrl,
  createPhotoFallbackDataUrl,
} from '../utils/imageCompressor';
import {
  deleteMediaFromIndexedDB,
  getVideoPlaybackCandidates,
} from '../utils/persistentMediaStore';
import { JhalakLogo } from './JhalakLogo';
import { CreatorMonetizationView } from './CreatorMonetizationView';
import { CoinHistoryModal } from './CoinHistoryModal';

interface ProfileViewProps {
  user: User;
  currentUser?: User;
  isOwnProfile?: boolean;
  isFollowing?: boolean;
  followedUsers?: Record<string, boolean>;
  onToggleFollow?: (username: string, userId?: string) => void;
  onSelectUser?: (username: string, userId?: string, userObj?: User) => void;
  onBack?: () => void;
  onStartChat?: (user: User) => void;
  userPosts: Post[];
  savedPosts: Post[];
  onOpenEditProfile: () => void;
  onOpenSettings: () => void;
  onSelectPost: (post: Post, contextList?: Post[]) => void;
  onDeletePost?: (postId: string) => void;
  onUpdatePostPrivacy?: (postId: string, privacy: 'public' | 'private') => void;
  onOpenStoryModal?: () => void;
  onOpenGoogleLogin?: () => void;
  onOpenLegalPolicies?: () => void;
  onOpenAdminPanel?: () => void;
  onDeleteAccount?: () => void;
  onLogout?: () => void;
  currentLanguage?: SupportedLanguage;
  requestedTab?: { tab: 'posts' | 'reels' | 'videos' | 'saved' | 'tagged' | 'earn'; key: number } | null;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  currentUser,
  isOwnProfile = true,
  isFollowing = false,
  followedUsers,
  onToggleFollow,
  onSelectUser,
  onBack,
  onStartChat,
  userPosts,
  savedPosts,
  onOpenEditProfile,
  onOpenSettings,
  onSelectPost,
  onDeletePost,
  onUpdatePostPrivacy,
  onOpenStoryModal,
  onOpenGoogleLogin,
  onOpenLegalPolicies,
  onOpenAdminPanel,
  onDeleteAccount: _onDeleteAccount,
  onLogout: _onLogout,
  currentLanguage = 'en',
  requestedTab,
}) => {
  const [activeTab, setActiveTab] = useState<'posts' | 'reels' | 'videos' | 'saved' | 'tagged' | 'earn'>(
    requestedTab?.tab || 'posts'
  );
  const [bannerUrl, setBannerUrl] = useState<string>(() => (user?.bannerUrl || '').trim());
  const [isLoadingBanner, setIsLoadingBanner] = useState<boolean>(false);
  const [isUploadingBanner, setIsUploadingBanner] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const [showCoinHistoryModal, setShowCoinHistoryModal] = useState(false);
  const [coinBalance, setCoinBalance] = useState<number>(() => {
    if (typeof user?.coinsBalance === 'number' && Number.isFinite(user.coinsBalance)) {
      return Math.max(0, Math.floor(user.coinsBalance));
    }
    const uid = (user?.id || '').trim();
    if (!uid) return 0;
    try {
      const raw = localStorage.getItem(`jhalak_coins_${uid}`);
      const parsed = raw !== null ? Number(raw) : NaN;
      return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    const uid = (user?.id || '').trim();
    const readBalance = () => {
      if (typeof user?.coinsBalance === 'number' && Number.isFinite(user.coinsBalance)) {
        setCoinBalance(Math.max(0, Math.floor(user.coinsBalance)));
        return;
      }
      if (!uid) {
        setCoinBalance(0);
        return;
      }
      try {
        const raw = localStorage.getItem(`jhalak_coins_${uid}`);
        const parsed = raw !== null ? Number(raw) : NaN;
        setCoinBalance(Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0);
      } catch {
        setCoinBalance(0);
      }
    };
    readBalance();

    let active = true;
    if (uid) {
      fetchCreatorCoinBalance(uid)
        .then(({ coinsBalance: remoteBal, tableAvailable }) => {
          if (!active) return;
          if (tableAvailable) {
            setCoinBalance(remoteBal);
          }
        })
        .catch(() => {});
    }

    const handleStorage = (evt: StorageEvent) => {
      if (!uid || evt.key === `jhalak_coins_${uid}`) readBalance();
    };
    const handleCustom = (evt: Event) => {
      const detail = (evt as CustomEvent<{ userId?: string }>).detail;
      if (!detail?.userId || detail.userId === uid) readBalance();
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener('jhalak:coins-updated', handleCustom);
    return () => {
      active = false;
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('jhalak:coins-updated', handleCustom);
    };
  }, [user?.id, user?.coinsBalance]);

  useEffect(() => {
    setShowCoinHistoryModal(false);
  }, [user?.id]);

  const lastBannerFetchKeyRef = useRef<string>('');

  useEffect(() => {
    const uid = (user?.id || '').trim();
    const uname = (user?.username || '').replace(/^@/, '').trim();
    if (!uid && !uname) {
      setBannerUrl('');
      setIsLoadingBanner(false);
      lastBannerFetchKeyRef.current = '';
      return;
    }

    const propBanner = (user?.bannerUrl || '').trim();
    const profileKey = `${uid}::${uname.toLowerCase()}`;
    const isSameProfile = lastBannerFetchKeyRef.current === profileKey;

    if (isSameProfile) {
      if (propBanner) {
        setBannerUrl((prev) => (prev === propBanner ? prev : propBanner));
      }
      setIsLoadingBanner(false);
      return;
    }

    // Immediately sync to this profile's own banner (never reuse another creator's banner)
    setBannerUrl(propBanner);
    setBannerError(null);
    setIsLoadingBanner(!propBanner);

    let cancelled = false;
    const viewingOwn = Boolean(isOwnProfile && (!currentUser?.id || (uid && currentUser.id === uid)));

    fetchPublicUserBanner(uid, uname)
      .then((res) => {
        if (cancelled) return;
        lastBannerFetchKeyRef.current = profileKey;
        const dbBanner = (res.bannerUrl || '').trim();
        if (dbBanner) {
          setBannerUrl(dbBanner);
          if (viewingOwn && uid) {
            safeSetItem(`jhalak_profile_banner_${uid}`, dbBanner);
          }
          if (dbBanner !== propBanner && (res.userId || uid)) {
            window.dispatchEvent(
              new CustomEvent('jhalak:banner-updated', {
                detail: { userId: res.userId || uid, bannerUrl: dbBanner },
              })
            );
          }
          return;
        }
        // Only fall back to per-user local cache on the signed-in owner's own profile
        if (viewingOwn && uid) {
          try {
            const localSaved = localStorage.getItem(`jhalak_profile_banner_${uid}`);
            setBannerUrl((localSaved || '').trim());
          } catch {
            setBannerUrl('');
          }
        } else {
          // Row found with empty banner_url or not found -> keep clean empty state
          setBannerUrl(res.found ? '' : propBanner);
        }
      })
      .catch(() => {
        if (cancelled) return;
        if (viewingOwn && uid) {
          try {
            const localSaved = localStorage.getItem(`jhalak_profile_banner_${uid}`);
            setBannerUrl((localSaved || propBanner || '').trim());
          } catch {
            setBannerUrl(propBanner);
          }
        } else {
          setBannerUrl(propBanner);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingBanner(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.username, user?.bannerUrl, isOwnProfile, currentUser?.id]);

  useEffect(() => {
    const uid = (user?.id || '').trim();
    const handleBannerUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ userId?: string; bannerUrl?: string }>).detail;
      if (!detail?.userId) return;
      if (uid && detail.userId !== uid) return;
      const updatedUrl = (detail.bannerUrl || '').trim();
      setBannerUrl((prev) => (prev === updatedUrl ? prev : updatedUrl));
    };
    window.addEventListener('jhalak:banner-updated', handleBannerUpdated);
    return () => window.removeEventListener('jhalak:banner-updated', handleBannerUpdated);
  }, [user?.id]);

  const handleBannerFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user?.id || !isOwnProfile) return;
    if (currentUser?.id && currentUser.id !== user.id) return;

    if (!file.type.startsWith('image/')) {
      setBannerError('Please select an image file (JPG, PNG, or WebP).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setBannerError('Banner image should be under 10 MB.');
      return;
    }

    setBannerError(null);
    setIsUploadingBanner(true);

    try {
      // Resize and compress wide poster so both cloud upload & per-user local fallback stay fast and within quota
      const { uploadDataUrl, localDataUrl } = await new Promise<{
        uploadDataUrl: string;
        localDataUrl: string;
      }>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read image.'));
        reader.onload = () => {
          const img = new window.Image();
          img.onerror = () => reject(new Error('Invalid image file.'));
          img.onload = () => {
            const encode = (maxW: number, quality: number) => {
              const scale = img.width > maxW ? maxW / img.width : 1;
              const canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.round(img.width * scale));
              canvas.height = Math.max(1, Math.round(img.height * scale));
              const ctx = canvas.getContext('2d');
              if (!ctx) return String(reader.result || '');
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              return canvas.toDataURL('image/jpeg', quality);
            };
            const highQuality = encode(1280, 0.8);
            let compact = highQuality;
            if (compact.length > 180000) compact = encode(960, 0.65);
            if (compact.length > 180000) compact = encode(760, 0.52);
            resolve({ uploadDataUrl: highQuality, localDataUrl: compact });
          };
          img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
      });

      let finalUrl = localDataUrl;
      let uploadedToCloud = false;
      let persistedDb = false;
      let missingColumn = false;
      let syncErrMsg: string | undefined;

      try {
        const rawExt = file.name.split('.').pop()?.toLowerCase() || '';
        const ext = rawExt === 'png' || rawExt === 'webp' || rawExt === 'gif' ? rawExt : 'jpg';
        const uploadMime =
          ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
        const sourceBlob =
          ext === 'gif' || file.size <= 3 * 1024 * 1024
            ? file
            : await (await fetch(uploadDataUrl)).blob();
        const uploadFile = new File([sourceBlob], `banner.${ext}`, {
          type: sourceBlob.type || uploadMime,
        });

        const bannerRes = await uploadProfileBanner(uploadFile, user.id);
        if (bannerRes.ok && bannerRes.url) {
          finalUrl = bannerRes.url;
          uploadedToCloud = true;
          persistedDb = Boolean(bannerRes.persistedDb);
          missingColumn = Boolean(bannerRes.missingColumn);
          syncErrMsg = bannerRes.error;
        } else {
          syncErrMsg = bannerRes.error;
        }
      } catch {
        // Keep compact local preview fallback if storage is temporarily unavailable
      }

      setBannerUrl(finalUrl);
      safeSetItem(`jhalak_profile_banner_${user.id}`, uploadedToCloud ? finalUrl : localDataUrl);

      let syncedDbBanner = uploadedToCloud ? finalUrl : '';
      if (!uploadedToCloud) {
        const dbRes = await updateUserBanner(user.id, finalUrl);
        if (dbRes.ok && typeof dbRes.bannerUrl === 'string') {
          syncedDbBanner = dbRes.bannerUrl;
          setBannerUrl(syncedDbBanner);
          safeSetItem(`jhalak_profile_banner_${user.id}`, syncedDbBanner);
        } else if (!dbRes.ok && !dbRes.missingColumn && (dbRes.error || syncErrMsg)) {
          setBannerError(syncErrMsg || dbRes.error || 'Saved locally, but cloud banner sync failed.');
        }
      } else if (!persistedDb && !missingColumn && syncErrMsg) {
        setBannerError('Banner uploaded, but profile link sync failed.');
      }

      if (syncedDbBanner) {
        window.dispatchEvent(
          new CustomEvent('jhalak:banner-updated', {
            detail: { userId: user.id, bannerUrl: syncedDbBanner },
          })
        );
      }
    } catch {
      setBannerError('Banner upload failed. Please try another image.');
    } finally {
      setIsUploadingBanner(false);
    }
  };

  const handleRemoveBanner = async () => {
    if (!user?.id || !isOwnProfile) return;
    if (currentUser?.id && currentUser.id !== user.id) return;

    setBannerUrl('');
    setBannerError(null);
    try {
      localStorage.removeItem(`jhalak_profile_banner_${user.id}`);
    } catch {
      // ignore
    }
    const res = await updateUserBanner(user.id, '');
    window.dispatchEvent(
      new CustomEvent('jhalak:banner-updated', {
        detail: { userId: user.id, bannerUrl: res.ok ? (res.bannerUrl || '') : '' },
      })
    );
  };

  useEffect(() => {
    if (requestedTab?.tab) {
      setActiveTab(requestedTab.tab);
    }
  }, [requestedTab?.key, requestedTab?.tab]);
  // Follower & Following live synced state
  const [activeListModal, setActiveListModal] = useState<'followers' | 'following' | null>(null);
  const [followersList, setFollowersList] = useState<User[]>([]);
  const [followingList, setFollowingList] = useState<User[]>([]);
  const [hasLoadedFollowers, setHasLoadedFollowers] = useState(false);
  const [hasLoadedFollowing, setHasLoadedFollowing] = useState(false);
  const [listSearchQuery, setListSearchQuery] = useState('');
  const [localFollowedMap, setLocalFollowedMap] = useState<Record<string, boolean>>({});

  // Real-time Firestore subscription for both Followers and Following lists so header counts & modal list always match
  useEffect(() => {
    const targetUserId = user?.id || '';
    const targetUsername = user?.username || '';
    if (!targetUserId && !targetUsername) {
      setFollowersList([]);
      setFollowingList([]);
      setHasLoadedFollowers(true);
      setHasLoadedFollowing(true);
      return;
    }

    setFollowersList([]);
    setFollowingList([]);
    setLocalFollowedMap({});
    setHasLoadedFollowers(false);
    setHasLoadedFollowing(false);

    const unsubFollowers = subscribeToFollowersList(
      targetUserId,
      (users) => {
        setFollowersList(users || []);
        setHasLoadedFollowers(true);
      },
      targetUsername
    );

    const unsubFollowing = subscribeToFollowingList(
      targetUserId,
      (users) => {
        setFollowingList(users || []);
        setHasLoadedFollowing(true);
      },
      targetUsername
    );

    return () => {
      unsubFollowers();
      unsubFollowing();
    };
  }, [user?.id, user?.username]);

  // Reset search when switching/closing modal
  useEffect(() => {
    setListSearchQuery('');
  }, [activeListModal]);

  const modalUsers = React.useMemo(() => {
    if (activeListModal === 'followers') return followersList;
    if (activeListModal === 'following') return followingList;
    return [];
  }, [activeListModal, followersList, followingList]);

  const isLoadingModalList =
    (activeListModal === 'followers' && !hasLoadedFollowers) ||
    (activeListModal === 'following' && !hasLoadedFollowing);

  const filteredModalUsers = React.useMemo(() => {
    if (!listSearchQuery.trim()) return modalUsers;
    const q = listSearchQuery.trim().toLowerCase().replace(/^@/, '');
    return modalUsers.filter(
      (u) =>
        (u.username || '').toLowerCase().includes(q) ||
        (u.name || '').toLowerCase().includes(q)
    );
  }, [modalUsers, listSearchQuery]);

  const checkIsUserFollowed = React.useCallback(
    (targetUser: User): boolean => {
      const rawUname = (targetUser.username || '').trim();
      const clean = rawUname.replace(/^@/, '').toLowerCase();
      if (followedUsers) {
        if (
          rawUname in followedUsers ||
          clean in followedUsers ||
          `@${clean}` in followedUsers ||
          (targetUser.id && targetUser.id in followedUsers)
        ) {
          return Boolean(
            followedUsers[rawUname] ||
              (clean && followedUsers[clean]) ||
              (clean && followedUsers[`@${clean}`]) ||
              (targetUser.id && followedUsers[targetUser.id])
          );
        }
      }
      if (rawUname in localFollowedMap || (clean && clean in localFollowedMap)) {
        return Boolean(localFollowedMap[rawUname] ?? (clean && localFollowedMap[clean]));
      }
      if (isOwnProfile) {
        return followingList.some((fu) => {
          const fuClean = (fu.username || '').replace(/^@/, '').toLowerCase().trim();
          return (clean && fuClean === clean) || (targetUser.id && fu.id === targetUser.id);
        });
      }
      return false;
    },
    [followedUsers, localFollowedMap, isOwnProfile, followingList]
  );

  const handleToggleFollowInModal = (targetUser: User) => {
    const clean = (targetUser.username || '').replace(/^@/, '').toLowerCase().trim();
    const isCurrentlyFollowing = checkIsUserFollowed(targetUser);
    const nextFollowing = !isCurrentlyFollowing;

    if (nextFollowing && moderationService.isUserBlocked(clean)) {
      setToastMsg(`Cannot follow @${clean} because this user is blocked`);
      setTimeout(() => setToastMsg(null), 2500);
      return;
    }

    if (onToggleFollow) {
      // Delegate to parent App.tsx so rollback & Supabase persistence stay in one source of truth
      onToggleFollow(targetUser.username, targetUser.id);
      return;
    }

    if (
      !currentUser?.id ||
      currentUser.id === 'user-me' ||
      currentUser.id.startsWith('guest') ||
      !auth.currentUser?.uid
    ) {
      if (onOpenGoogleLogin) onOpenGoogleLogin();
      return;
    }

    const prevFollowingListSnapshot = followingList;
    const prevLocalMapSnapshot = { ...localFollowedMap };

    setLocalFollowedMap((prev) => ({
      ...prev,
      [targetUser.username]: nextFollowing,
      [clean]: nextFollowing,
      ...(targetUser.id ? { [targetUser.id]: nextFollowing } : {}),
    }));

    if (isOwnProfile) {
      setFollowingList((prev) => {
        const matchesTarget = (u: User) => {
          const uClean = (u.username || '').replace(/^@/, '').toLowerCase().trim();
          return (clean && uClean === clean) || (targetUser.id && u.id === targetUser.id);
        };
        if (nextFollowing) {
          if (prev.some(matchesTarget)) return prev;
          return [targetUser, ...prev];
        }
        return prev.filter((u) => !matchesTarget(u));
      });
    }

    toggleFollowUserInFirestore(
      currentUser.id,
      currentUser.username || 'creator',
      targetUser.username,
      targetUser.id,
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
          setToastMsg(nextFollowing ? `Following @${clean}` : `Unfollowed @${clean}`);
          setTimeout(() => setToastMsg(null), 2500);
          return;
        }
        // Roll back cleanly only if DB request fails
        setLocalFollowedMap(prevLocalMapSnapshot);
        if (isOwnProfile) setFollowingList(prevFollowingListSnapshot);
        if (res?.error?.code === 'AUTH_REQUIRED') {
          if (onOpenGoogleLogin) onOpenGoogleLogin();
          return;
        }
        setToastMsg(res?.error?.message || 'Could not update follow status.');
        setTimeout(() => setToastMsg(null), 2800);
      })
      .catch(() => {
        setLocalFollowedMap(prevLocalMapSnapshot);
        if (isOwnProfile) setFollowingList(prevFollowingListSnapshot);
        setToastMsg('Network error while updating follow status.');
        setTimeout(() => setToastMsg(null), 2800);
      });
  };

  const handleViewUserFromList = (targetUser: User) => {
    setActiveListModal(null);
    if (onSelectUser) {
      onSelectUser(targetUser.username, targetUser.id, targetUser);
    }
  };

  const [highlights, setHighlights] = useState<any[]>(() => {
    try {
      if (!user?.id) return [];
      const saved = localStorage.getItem(`ig_profile_highlights_${user.id}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
      return [];
    } catch {
      return [];
    }
  });

  // Re-sync highlights when user changes
  useEffect(() => {
    try {
      const userKey = user?.id ? `ig_profile_highlights_${user.id}` : 'ig_profile_highlights';
      const saved = localStorage.getItem(userKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setHighlights(parsed);
          return;
        }
      }
      setHighlights([]);
    } catch {
      setHighlights([]);
    }
  }, [user?.id]);
  const [firestoreUserPosts, setFirestoreUserPosts] = useState<Post[]>([]);

  // Load and keep Supabase posts strictly synced for this profile (never show previous user's stale posts)
  useEffect(() => {
    setFirestoreUserPosts([]);
    if (!user?.id && !user?.username) return;
    let isMounted = true;
    const fetchUserPosts = () => {
      const strictById = !isOwnProfile && Boolean(user.id);
      loadUserPostsFromFirestore(
        user.id,
        isOwnProfile ? user.email : undefined,
        user.username,
        { strictById }
      )
        .then((posts) => {
          if (isMounted && Array.isArray(posts)) {
            setFirestoreUserPosts(
              posts.filter((p) => {
                if (!p || !p.id || moderationService.isPermanentlyDeleted(p.id)) return false;
                if (!isOwnProfile && (p.privacy === 'private' || p.isPrivate)) return false;
                return true;
              })
            );
          }
        })
        .catch(() => {});
    };

    fetchUserPosts();

    const handleGlobalRefresh = () => {
      fetchUserPosts();
    };

    window.addEventListener('jhalak:refresh_feed', handleGlobalRefresh);
    window.addEventListener('jhalak:new_post_created', handleGlobalRefresh);
    return () => {
      isMounted = false;
      window.removeEventListener('jhalak:refresh_feed', handleGlobalRefresh);
      window.removeEventListener('jhalak:new_post_created', handleGlobalRefresh);
    };
  }, [user?.id, user?.username, user?.email, isOwnProfile]);

  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const t = translations[currentLanguage] || translations.en;
  const activeLangObj = SUPPORTED_LANGUAGES.find((l) => l.code === currentLanguage);

  const [postToDeleteConfirm, setPostToDeleteConfirm] = useState<Post | null>(null);

  const activeAuthUid = (currentUser?.id || auth.currentUser?.uid || '').trim().toLowerCase();
  const profileUserIdLower = (user?.id || '').trim().toLowerCase();
  const canManageOwnProfile = Boolean(
    isOwnProfile &&
      activeAuthUid &&
      profileUserIdLower &&
      activeAuthUid === profileUserIdLower &&
      isSameUserProfile(user, currentUser, auth.currentUser?.uid, auth.currentUser?.email)
  );

  // Helper to determine if a post belongs strictly to the target profile user (never falls back to currentUser)
  const isMatchingUser = React.useCallback((p: any): boolean => {
    if (!p || typeof p !== 'object' || !p.id) return false;
    const targetUserId = (user?.id || '').trim().toLowerCase();
    const targetUsername = (user?.username || '').replace(/^@/, '').trim().toLowerCase();
    const targetEmail = canManageOwnProfile ? (user?.email || '').trim().toLowerCase() : '';

    const postUserId = (p.userId || p.authorId || p.creatorId || '').trim().toLowerCase();
    const postUsername = (p.username || '').replace(/^@/, '').trim().toLowerCase();
    const postEmail = (p.userEmail || p.email || '').trim().toLowerCase();

    if (targetUserId && postUserId) {
      return targetUserId === postUserId;
    }
    if (canManageOwnProfile && targetEmail && postEmail) {
      return targetEmail === postEmail;
    }
    if (targetUsername && postUsername && !postUserId) {
      return targetUsername === postUsername;
    }
    return false;
  }, [canManageOwnProfile, user?.id, user?.username, user?.email]);

  // Load and display strictly this target profile user's posts/reels
  const resolvedUserPosts = React.useMemo(() => {
    const targetUserId = (user?.id || '').trim();
    const targetUsername = (user?.username || '').trim();
    if (!targetUserId && !targetUsername) return [];
    const postMap = new Map<string, Post>();

    const getCanonicalId = (id?: string) => String(id || '').replace(/^(?:reel|post)-/i, '').trim();
    const hasPermanentUrl = (p: any) => {
      const m = String(p?.mediaUrl || '').trim();
      const d = String(p?.downloadURL || '').trim();
      return (Boolean(m) && !m.startsWith('blob:')) || (Boolean(d) && !d.startsWith('blob:'));
    };

    const addIfMatching = (p: any) => {
      if (!p || !p.id || !isMatchingUser(p) || moderationService.isPermanentlyDeleted(p.id)) return;
      if (!canManageOwnProfile && (p.privacy === 'private' || p.isPrivate)) return;
      const key = getCanonicalId(p.id) || p.id;
      const existing = postMap.get(key);
      if (!existing || (!hasPermanentUrl(existing) && hasPermanentUrl(p))) {
        postMap.set(key, p);
      }
    };

    // 1. Prefer fresh Supabase remote posts for the target user
    (firestoreUserPosts || []).forEach(addIfMatching);

    // 2. Posts from props that strictly match the target user
    (userPosts || []).forEach(addIfMatching);

    // 3. Posts directly attached to target profile user object
    (user.userPosts || user.posts || []).forEach(addIfMatching);

    // 4. Local cache fallback ONLY on the logged-in user's own profile (never leak local uploads onto another user's profile)
    if (canManageOwnProfile && targetUserId) {
      try {
        const raw = localStorage.getItem(`ig_user_posts_${targetUserId}`);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) parsed.forEach(addIfMatching);
        }
      } catch {}

      try {
        const rawAll = localStorage.getItem('jhalak_uploaded_posts_v1');
        if (rawAll) {
          const parsedAll = JSON.parse(rawAll);
          if (Array.isArray(parsedAll)) parsedAll.forEach(addIfMatching);
        }
      } catch {}
    }

    return Array.from(postMap.values());
  }, [userPosts, user, canManageOwnProfile, firestoreUserPosts, isMatchingUser]);

  const [deletedPostIds, setDeletedPostIds] = useState<string[]>([]);

  // Direct instant delete from Profile (strictly owner-only & inside own profile)
  const handleDeleteDirect = (postId: string, e?: React.MouseEvent, candidatePost?: Post | null) => {
    if (e) e.stopPropagation();

    const actingUser = currentUser || user;
    const targetPost =
      candidatePost ||
      resolvedUserPosts.find((p) => p.id === postId) ||
      postToDeleteConfirm;

    if (!canManageOwnProfile) {
      setToastMsg('Sirf apni profile se hi apna video delete kiya ja sakta hai 🔒');
      setTimeout(() => setToastMsg(null), 2800);
      return;
    }

    if (
      !targetPost ||
      !isPostOwnedByUser(targetPost, actingUser, auth.currentUser?.uid, auth.currentUser?.email)
    ) {
      setToastMsg('Aap kisi doosre user ka video delete nahi kar sakte 🔒');
      setTimeout(() => setToastMsg(null), 2800);
      return;
    }

    const cleanId = String(postId || '').replace(/^(?:reel|post)-/i, '').trim();
    const variants = Array.from(
      new Set([postId, cleanId, `post-${cleanId}`, `reel-${cleanId}`, `reel-post-${cleanId}`].filter(Boolean))
    );
    const matchesTarget = (item: any) => {
      if (!item || !item.id) return false;
      const itemClean = String(item.id).replace(/^(?:reel|post)-/i, '').trim();
      return variants.includes(item.id) || (Boolean(cleanId) && itemClean === cleanId);
    };

    // 1. Immediately hide from profile UI state with 0 latency
    setDeletedPostIds((prev) => Array.from(new Set([...prev, ...variants])));
    setFirestoreUserPosts((prev) => prev.filter((p) => !matchesTarget(p)));

    // 2. Mark as permanently deleted in moderation service & clear media blob cache
    try {
      moderationService.deletePostPermanently(postId);
    } catch {}
    deleteMediaFromIndexedDB(postId).catch(() => {});

    // 3. Clear from all potential localStorage post stores
    try {
      const arrayKeys = new Set<string>([
        'jhalak_uploaded_posts_v1',
        'jhalak_uploaded_reels_v1',
        'ig_posts',
        'ig_feed_posts',
        'ig_reels',
      ]);
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('ig_user_posts_')) arrayKeys.add(k);
      }
      arrayKeys.forEach((k) => {
        const raw = localStorage.getItem(k);
        if (raw) {
          try {
            const list = JSON.parse(raw);
            if (Array.isArray(list)) {
              safeSetItem(k, JSON.stringify(list.filter((x: any) => x && !matchesTarget(x))));
            }
          } catch {}
        }
      });
    } catch {}

    // 4. Trigger parent delete handler (which also deletes from Firestore & App state)
    if (onDeletePost) {
      onDeletePost(postId);
    }
  };

  const safeResolvedPosts = React.useMemo(() => {
    const deletedSet = new Set(deletedPostIds);
    const list = (Array.isArray(resolvedUserPosts) ? resolvedUserPosts : []).filter((p) => {
      if (!isMatchingUser(p) || moderationService.isPermanentlyDeleted(p.id)) return false;
      const cleanId = String(p.id).replace(/^(?:reel|post)-/i, '').trim();
      return !deletedSet.has(p.id) && !(cleanId && deletedSet.has(cleanId));
    });
    return Array.from(new Map(list.map((p) => [p.id, p])).values());
  }, [resolvedUserPosts, deletedPostIds, isMatchingUser]);

  const safeSavedPosts = React.useMemo(() => {
    const list = (Array.isArray(savedPosts) ? savedPosts : []).filter(
      (p) => !deletedPostIds.includes(p.id) && !moderationService.isPermanentlyDeleted(p.id)
    );
    return Array.from(new Map(list.map((p) => [p.id, p])).values());
  }, [savedPosts, deletedPostIds]);

  const isActuallyFollowing = Boolean(
    isFollowing ||
      (followedUsers &&
        ((user?.username &&
          (followedUsers[user.username] ||
            followedUsers[`@${user.username}`] ||
            followedUsers[user.username.replace(/^@/, '')])) ||
          (user?.id && followedUsers[user.id])))
  );

  const effectivePostsCount = safeResolvedPosts.length;
  const effectiveFollowersCount = hasLoadedFollowers
    ? followersList.length
    : Math.max(0, user?.followersCount || 0);
  const effectiveFollowingCount = hasLoadedFollowing
    ? followingList.length
    : Math.max(0, user?.followingCount || 0);

  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});

  const isVideoPost = React.useCallback((p?: Post | null): boolean => {
    if (!p) return false;
    if (p.mediaType === 'video') return true;
    if ((p as any).videoUrl) return true;
    const candidate = `${p.mediaUrl || ''} ${p.downloadURL || ''}`;
    if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(candidate)) return true;
    return String(p.id || '').startsWith('reel-');
  }, []);

  const videoPosts = React.useMemo(() => {
    const list = safeResolvedPosts.filter((p) => isVideoPost(p));
    return Array.from(new Map(list.map((p) => [p.id, p])).values());
  }, [safeResolvedPosts, isVideoPost]);

  const displayPosts =
    activeTab === 'posts'
      ? safeResolvedPosts
      : (activeTab === 'reels' || activeTab === 'videos')
      ? videoPosts
      : activeTab === 'saved'
      ? safeSavedPosts
      : [];

  const handleThumbnailClick = (clickedPost: Post) => {
    const isVid = isVideoPost(clickedPost) || activeTab === 'reels' || activeTab === 'videos';
    const cleanId = String(clickedPost.id || '').replace(/^(?:reel|post)-/i, '').trim() || clickedPost.id;
    const rawMedia = String(clickedPost.mediaUrl || '').trim();
    const rawDownload = String(clickedPost.downloadURL || '').trim();
    const rawVideo = String((clickedPost as any).videoUrl || '').trim();

    const fallbackWebm = `/api/media/${cleanId}.webm`;
    let normalizedPost: Post = isVid
      ? { ...clickedPost, mediaType: 'video' }
      : { ...clickedPost };

    const isMediaMissingOrBlob = !rawMedia || rawMedia.startsWith('blob:');
    const isDownloadMissingOrBlob = !rawDownload || rawDownload.startsWith('blob:');
    const isVideoMissingOrBlob = !rawVideo || rawVideo.startsWith('blob:');

    if (isVid && isMediaMissingOrBlob && isDownloadMissingOrBlob && isVideoMissingOrBlob) {
      console.warn('[ProfileView] Video mediaUrl & downloadURL missing or dead blob:, opening player with fallback:', {
        postId: clickedPost.id,
        fallbackWebm,
        mediaUrl: rawMedia,
        downloadURL: rawDownload,
      });
      setToastMsg('Video URL missing/blob tha — /api/media fallback se chalu ho raha hai 🎬');
      setTimeout(() => setToastMsg(null), 3000);
      normalizedPost = {
        ...normalizedPost,
        mediaUrl: fallbackWebm,
        downloadURL: fallbackWebm,
      };
    } else if (isVid && (isMediaMissingOrBlob || isDownloadMissingOrBlob)) {
      const safeUrl =
        (!isDownloadMissingOrBlob ? rawDownload : '') ||
        (!isMediaMissingOrBlob ? rawMedia : '') ||
        (!isVideoMissingOrBlob ? rawVideo : '') ||
        fallbackWebm;
      console.warn('[ProfileView] Video URL missing/blob: detected, normalized to playable fallback:', {
        postId: clickedPost.id,
        safeUrl,
      });
      if (isMediaMissingOrBlob) {
        setToastMsg('Purana blob/missing URL mila — permanent link se play ho raha hai 🎬');
        setTimeout(() => setToastMsg(null), 2600);
      }
      normalizedPost = {
        ...normalizedPost,
        mediaUrl: !isMediaMissingOrBlob ? rawMedia : safeUrl,
        downloadURL: !isDownloadMissingOrBlob ? rawDownload : safeUrl,
      };
    }

    const normalizedContext = (displayPosts || []).map((item) => {
      if (item.id === normalizedPost.id) return normalizedPost;
      return isVideoPost(item) && item.mediaType !== 'video'
        ? { ...item, mediaType: 'video' as const }
        : item;
    });

    if (onSelectPost) {
      onSelectPost(normalizedPost, normalizedContext);
    } else {
      console.error('[ProfileView] onSelectPost handler is missing for post:', normalizedPost.id);
      setToastMsg('Player open karne ke liye handler unavailable hai ⚠️');
      setTimeout(() => setToastMsg(null), 2600);
    }
  };

  const handleAddHighlight = () => {
    let title: string | null = null;
    try {
      title = window.prompt('Enter highlight name:', 'Moments ✨');
    } catch {
      title = 'Moments ✨';
    }
    if (!title || !title.trim()) {
      title = `Highlight ${(highlights || []).length + 1}`;
    }
    const newHighlight = {
      id: `hl-${Date.now()}`,
      title: title.trim(),
      cover:
        safeResolvedPosts[0]?.mediaUrl ||
        user?.avatar ||
        'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400&auto=format&fit=crop&q=80',
    };
    const updated = [...(highlights || []), newHighlight];
    setHighlights(updated);
    try {
      const userKey = user?.id ? `ig_profile_highlights_${user.id}` : 'ig_profile_highlights';
      safeSetItem(userKey, JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  return (
    <div id="profile-view" className="w-full max-w-4xl mx-auto px-4 py-6">
      {/* Back button if opened as a dedicated user profile */}
      {onBack && (
        <button
          id="profile-back-arrow-btn"
          onClick={onBack}
          className="mb-4 -ml-1 py-1.5 px-3 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 transition flex items-center gap-2 text-sm font-semibold cursor-pointer border border-neutral-200 dark:border-neutral-800 w-fit"
          aria-label="Back"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>
      )}

      {/* Guest Mode Gate (never display fake "guest / Guest User" own profile) */}
      {canManageOwnProfile &&
        (!user?.id ||
          user.id.toLowerCase().startsWith('guest') ||
          user.username?.toLowerCase() === 'guest' ||
          (!user?.email && !user?.isGoogleAuth)) && (
          <div
            id="profile-guest-signin-gate"
            className="max-w-md mx-auto my-8 px-6 py-10 rounded-3xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-xl text-center flex flex-col items-center gap-4"
          >
            <div className="space-y-1.5">
              <h3 className="text-lg font-bold text-neutral-900 dark:text-white">
                Sign in to your Profile
              </h3>
              <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
                Sign in with Google to save reels, like posts, and manage your creator profile.
              </p>
            </div>
            {onOpenGoogleLogin && (
              <button
                id="profile-guest-google-btn"
                type="button"
                onClick={onOpenGoogleLogin}
                className="w-full py-3 px-4 rounded-2xl bg-white dark:bg-neutral-800 text-neutral-900 dark:text-white border border-neutral-300 dark:border-neutral-700 text-sm font-bold shadow-xs hover:bg-neutral-50 dark:hover:bg-neutral-700 transition flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" />
                  <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" />
                </svg>
                <span>Sign in with Google</span>
              </button>
            )}
          </div>
        )}

      {/* Hide profile header/tabs when gated for logged-out own profile */}
      {!(
        canManageOwnProfile &&
        (!user?.id ||
          user.id.toLowerCase().startsWith('guest') ||
          user.username?.toLowerCase() === 'guest' ||
          (!user?.email && !user?.isGoogleAuth))
      ) && (<>

      {/* YouTube / Channel-Style Profile Header */}
      <div className="mb-6">
        <input
          ref={bannerInputRef}
          type="file"
          accept="image/*"
          onChange={handleBannerFileSelect}
          className="hidden"
        />

        {/* 1. Top Full-Width Banner Poster (strictly per-user; neutral dark gradient when empty) */}
        <div
          id="profile-banner-slot"
          className="relative w-full aspect-[16/5] min-h-[125px] sm:min-h-[175px] max-h-[240px] rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-gradient-to-br from-neutral-900 via-neutral-950 to-zinc-900 shadow-sm group"
        >
          {bannerUrl ? (
            <>
              <img
                src={bannerUrl}
                alt={`${user?.username || 'Creator'} channel banner`}
                onError={() => setBannerUrl('')}
                className="w-full h-full object-cover object-center"
              />
              {/* Subtle dark gradient scrim for crisp contrast */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-black/20 pointer-events-none" />
            </>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center px-4 text-center bg-gradient-to-br from-neutral-900 via-neutral-950 to-neutral-800">
              {canManageOwnProfile ? (
                <button
                  id="profile-banner-empty-upload-btn"
                  type="button"
                  disabled={isUploadingBanner}
                  onClick={() => bannerInputRef.current?.click()}
                  className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md text-white text-xs font-semibold flex items-center gap-2 border border-white/20 cursor-pointer transition active:scale-95"
                >
                  {isUploadingBanner ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>Upload Poster</span>
                </button>
              ) : isLoadingBanner ? (
                <div className="w-full h-full animate-pulse bg-gradient-to-r from-neutral-900 via-neutral-800/70 to-neutral-900" />
              ) : (
                <span className="text-[11px] font-medium text-neutral-500 tracking-wide">
                  No banner uploaded yet
                </span>
              )}
            </div>
          )}

          {canManageOwnProfile && bannerUrl && (
            <div className="absolute top-2 right-2 sm:top-2.5 sm:right-2.5 z-20 flex items-center gap-1.5 opacity-95 transition-opacity">
              <button
                id="profile-banner-replace-btn"
                type="button"
                disabled={isUploadingBanner}
                onClick={() => bannerInputRef.current?.click()}
                className="px-2.5 py-1 rounded-full bg-black/75 hover:bg-black/90 backdrop-blur-md text-white text-[11px] font-semibold flex items-center gap-1 border border-white/25 shadow-sm cursor-pointer transition"
              >
                {isUploadingBanner ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Upload className="w-3 h-3" />
                )}
                <span>Replace</span>
              </button>
              <button
                id="profile-banner-remove-btn"
                type="button"
                disabled={isUploadingBanner}
                onClick={handleRemoveBanner}
                aria-label="Remove banner"
                title="Remove banner"
                className="p-1.5 rounded-full bg-black/75 hover:bg-rose-600/90 backdrop-blur-md text-white border border-white/25 shadow-sm cursor-pointer transition disabled:opacity-50"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {bannerError && (
          <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 mt-1.5 px-1">
            {bannerError}
          </p>
        )}

        {/* 2. Circular Logo Avatar (Overlapping bottom-left of banner) + Action Buttons Row */}
        <div className="relative z-10 -mt-10 sm:-mt-14 px-3 sm:px-5 flex flex-wrap items-end justify-between gap-3">
          <div className="relative flex-shrink-0">
            <div
              onClick={canManageOwnProfile ? onOpenStoryModal : undefined}
              className={`p-[3px] rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600 shadow-xl transition ${
                canManageOwnProfile ? 'cursor-pointer hover:scale-[1.03]' : ''
              }`}
              title={canManageOwnProfile ? 'View user story' : user?.username || 'Profile'}
            >
              <div className="bg-white dark:bg-black p-[3px] rounded-full">
                <img
                  src={user?.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400&auto=format&fit=crop&q=80'}
                  alt={user?.name || user?.username || 'User'}
                  className="w-20 h-20 sm:w-28 sm:h-28 rounded-full object-cover"
                />
              </div>
            </div>
            {canManageOwnProfile && (
              <button
                type="button"
                onClick={onOpenEditProfile}
                aria-label="Change profile photo"
                title="Change profile photo"
                className="absolute bottom-0.5 right-0.5 p-1.5 sm:p-2 bg-neutral-900 dark:bg-neutral-800 text-white rounded-full border-2 border-white dark:border-black shadow-md hover:scale-110 transition cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
            )}
          </div>

          {/* Right Action Buttons (Coin Pill + Settings Gear for owner; Follow + Message for visitors) */}
          <div className="pb-1 pt-2 flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
            {!canManageOwnProfile ? (
              <>
                <button
                  id={`profile-follow-btn-${user?.username}`}
                  onClick={() => {
                    if (onToggleFollow) onToggleFollow(user.username, user.id);
                  }}
                  className={`px-5 py-2 rounded-xl text-xs sm:text-sm font-bold transition active:scale-95 cursor-pointer shadow-sm flex items-center gap-1.5 ${
                    isActuallyFollowing
                      ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                      : 'bg-gradient-to-r from-rose-500 to-pink-500 hover:from-rose-600 hover:to-pink-600 text-white shadow-rose-500/20'
                  }`}
                >
                  <span>{isActuallyFollowing ? (t.following || 'Following') : (t.follow || 'Follow')}</span>
                </button>
                {onStartChat && (
                  <button
                    id="profile-message-btn"
                    onClick={() => onStartChat(user)}
                    className="px-4 py-2 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-900 dark:text-white rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer border border-neutral-200 dark:border-neutral-700"
                  >
                    {t.messages || 'Message'}
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  id="profile-coin-pill"
                  type="button"
                  onClick={() => setShowCoinHistoryModal(true)}
                  title={`${coinBalance.toLocaleString('en-IN')} coins (100 coins = ₹1.00) • Tap for history`}
                  aria-label={`Open coin history. Balance ${coinBalance} coins, rupees ${(coinBalance / 100).toFixed(2)}`}
                  className="px-2.5 py-1.5 rounded-full bg-neutral-950/95 hover:bg-neutral-900 border border-amber-500/45 text-amber-300 shadow-sm flex items-center gap-1.5 text-[11px] sm:text-xs font-bold tabular-nums whitespace-nowrap transition active:scale-95 cursor-pointer"
                >
                  <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>
                    {coinBalance.toLocaleString('en-IN')}c • ₹{(coinBalance / 100).toFixed(2)}
                  </span>
                </button>
                <button
                  id="profile-settings-btn"
                  onClick={onOpenSettings}
                  aria-label="Settings"
                  title="Settings & Language"
                  className="p-2 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-lg text-neutral-800 dark:text-neutral-200 hover:rotate-45 transition duration-300 relative group flex items-center gap-1 cursor-pointer"
                >
                  <Settings className="w-4 h-4" />
                  <span className="hidden sm:inline text-xs font-semibold">{t.settings}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* 3. Clean Name, Stats, Bio & Creator Badge Below */}
        <div className="mt-3 px-1 sm:px-2 flex flex-col gap-2.5 text-neutral-900 dark:text-neutral-100">
          <div className="flex flex-col gap-0.5">
            <h1 className="text-xl md:text-2xl font-bold flex items-center gap-1.5 flex-wrap leading-tight">
              <span>{user?.name || user?.username || 'User'}</span>
              {user?.isVerified && (
                <BadgeCheck className="w-5 h-5 text-sky-500 fill-sky-500" />
              )}
              {canManageOwnProfile && isSuperAdmin(user) && (
                <span className="text-[10px] uppercase font-extrabold px-2 py-0.5 rounded-full bg-amber-500 text-black shadow-xs tracking-wider">
                  Super Admin
                </span>
              )}
            </h1>
            <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 font-medium">
              @{user?.username || 'creator'}
            </p>
          </div>

          {/* Counts (Desktop & Tablet) */}
          <div className="hidden sm:flex items-center gap-7 text-sm">
            <div>
              <span className="font-bold text-neutral-900 dark:text-white">
                {effectivePostsCount}
              </span>{' '}
              <span className="text-neutral-500 dark:text-neutral-400">{t.posts}</span>
            </div>
            <button
              type="button"
              id="profile-desktop-followers-btn"
              onClick={() => setActiveListModal('followers')}
              className="text-left hover:opacity-75 transition cursor-pointer group"
            >
              <span className="font-bold text-neutral-900 dark:text-white group-hover:underline">
                {effectiveFollowersCount.toLocaleString()}
              </span>{' '}
              <span className="text-neutral-500 dark:text-neutral-400">{t.followers}</span>
            </button>
            <button
              type="button"
              id="profile-desktop-following-btn"
              onClick={() => setActiveListModal('following')}
              className="text-left hover:opacity-75 transition cursor-pointer group"
            >
              <span className="font-bold text-neutral-900 dark:text-white group-hover:underline">
                {effectiveFollowingCount.toLocaleString()}
              </span>{' '}
              <span className="text-neutral-500 dark:text-neutral-400">{t.following}</span>
            </button>
          </div>

          {/* Bio & Links */}
          <div className="text-sm space-y-1.5">
            {user?.bio && (
              <p className="whitespace-pre-line text-neutral-800 dark:text-neutral-200 leading-relaxed">
                {user.bio}
              </p>
            )}
            <p
              id="profile-originality-notice"
              className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>Original content only • No re-uploads</span>
            </p>
            {user?.website && (
              <a
                href={user.website}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 font-medium hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {user.website.replace(/^https?:\/\//, '')}
              </a>
            )}
            {/* Official Jhalak Reels Verified Creator Badge */}
            <div className="pt-1">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-gradient-to-r from-blue-900/20 via-neutral-900/40 to-emerald-950/20 dark:from-blue-950/40 dark:via-neutral-900/60 dark:to-emerald-950/40 border border-blue-500/25 dark:border-blue-400/25 shadow-xs">
                <JhalakLogo size={20} showGlow={false} />
                <span className="text-xs font-bold text-neutral-800 dark:text-neutral-100">
                  Jhalak Reels Creator
                </span>
                <span className="text-[10px] text-amber-600 dark:text-amber-400 font-extrabold uppercase tracking-wider">
                  Made in India 🇮🇳
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Stats Row */}
      <div className="flex sm:hidden items-center justify-around py-3 border-y border-neutral-200 dark:border-neutral-800 text-center text-sm mb-4">
        <div>
          <div className="font-bold text-neutral-900 dark:text-white">{effectivePostsCount}</div>
          <div className="text-xs text-neutral-500">{t.posts}</div>
        </div>
        <button
          type="button"
          id="profile-mobile-followers-btn"
          onClick={() => setActiveListModal('followers')}
          className="cursor-pointer active:scale-95 transition text-center"
        >
          <div className="font-bold text-neutral-900 dark:text-white">
            {effectiveFollowersCount.toLocaleString()}
          </div>
          <div className="text-xs text-neutral-500">{t.followers}</div>
        </button>
        <button
          type="button"
          id="profile-mobile-following-btn"
          onClick={() => setActiveListModal('following')}
          className="cursor-pointer active:scale-95 transition text-center"
        >
          <div className="font-bold text-neutral-900 dark:text-white">
            {effectiveFollowingCount.toLocaleString()}
          </div>
          <div className="text-xs text-neutral-500">{t.following}</div>
        </button>
      </div>

      {/* Story Highlights */}
      {(canManageOwnProfile || (highlights && highlights.length > 0)) && (
        <div className="flex items-center gap-4 overflow-x-auto no-scrollbar pb-6 border-b border-neutral-200 dark:border-neutral-800/80 mb-4">
          {(highlights || []).map((hl) => (
            <div
              key={hl.id}
              onClick={canManageOwnProfile ? onOpenStoryModal : undefined}
              className={`flex flex-col items-center gap-1 flex-shrink-0 group ${canManageOwnProfile ? 'cursor-pointer' : ''}`}
            >
              <div className="w-16 h-16 rounded-full p-[2px] border border-neutral-300 dark:border-neutral-700 group-hover:scale-105 transition">
                <img
                  src={hl.cover}
                  alt={hl.title}
                  className="w-full h-full rounded-full object-cover"
                />
              </div>
              <span className="text-[11px] font-medium text-neutral-700 dark:text-neutral-300 truncate max-w-[70px]">
                {hl.title}
              </span>
            </div>
          ))}

          {/* Add Highlight (Own Profile Only) */}
          {canManageOwnProfile && (
            <div
              onClick={handleAddHighlight}
              className="flex flex-col items-center gap-1 flex-shrink-0 cursor-pointer group"
            >
              <div className="w-16 h-16 rounded-full border border-neutral-300 dark:border-neutral-700 flex items-center justify-center text-neutral-500 dark:text-neutral-400 group-hover:scale-105 transition bg-neutral-50 dark:bg-neutral-900">
                <Plus className="w-6 h-6" />
              </div>
              <span className="text-[11px] font-medium text-neutral-700 dark:text-neutral-300">
                New
              </span>
            </div>
          )}
        </div>
      )}

      {/* Profile Tabs Navigation */}
      <div className="flex items-center justify-start sm:justify-center gap-5 sm:gap-10 border-b border-neutral-200 dark:border-neutral-800 text-xs font-semibold tracking-wider uppercase mb-4 overflow-x-auto no-scrollbar px-2">
        <button
          id="profile-tab-posts"
          onClick={() => setActiveTab('posts')}
          className={`flex items-center gap-1.5 py-3 border-t -mt-[1px] transition cursor-pointer shrink-0 ${
            activeTab === 'posts'
              ? 'border-neutral-900 dark:border-white text-neutral-900 dark:text-white font-bold'
              : 'border-transparent text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200'
          }`}
        >
          <Grid className="w-4 h-4" />
          <span>{t.posts} ({safeResolvedPosts.length})</span>
        </button>

        <button
          id="profile-tab-reels"
          onClick={() => setActiveTab('reels')}
          className={`flex items-center gap-1.5 py-3 border-t -mt-[1px] transition cursor-pointer shrink-0 ${
            activeTab === 'reels'
              ? 'border-rose-500 text-rose-500 dark:text-rose-400 font-bold'
              : 'border-transparent text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200'
          }`}
        >
          <Film className="w-4 h-4 text-rose-500" />
          <span>Videos Folder ({videoPosts.length})</span>
        </button>

        {canManageOwnProfile && (
          <button
            id="profile-tab-saved"
            onClick={() => setActiveTab('saved')}
            className={`flex items-center gap-1.5 py-3 border-t -mt-[1px] transition cursor-pointer shrink-0 ${
              activeTab === 'saved'
                ? 'border-neutral-900 dark:border-white text-neutral-900 dark:text-white font-bold'
                : 'border-transparent text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200'
            }`}
          >
            <Bookmark className="w-4 h-4" />
            <span>{t.saved}</span>
          </button>
        )}

        {canManageOwnProfile && (
          <button
            id="profile-tab-tagged"
            onClick={() => setActiveTab('tagged')}
            className={`flex items-center gap-1.5 py-3 border-t -mt-[1px] transition shrink-0 ${
              activeTab === 'tagged'
                ? 'border-neutral-900 dark:border-white text-neutral-900 dark:text-white'
                : 'border-transparent text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200'
            }`}
          >
            <Tag className="w-4 h-4" />
            <span>{t.tagged}</span>
          </button>
        )}

        {canManageOwnProfile && (
          <button
            id="profile-tab-earn"
            onClick={() => setActiveTab('earn')}
            className={`flex items-center gap-1.5 py-3 border-t -mt-[1px] transition cursor-pointer shrink-0 ${
              activeTab === 'earn'
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400 font-bold'
                : 'border-transparent text-neutral-400 hover:text-emerald-600 dark:hover:text-emerald-400'
            }`}
          >
            <IndianRupee className="w-4 h-4 text-emerald-500" />
            <span>Earn</span>
          </button>
        )}
      </div>

      {/* Monetization / Earn Studio Tab */}
      {activeTab === 'earn' && canManageOwnProfile ? (
        <div className="max-w-2xl mx-auto px-1">
          <CreatorMonetizationView currentUser={user} />
        </div>
      ) : /* Posts Grid */
      (displayPosts || []).length === 0 ? (
        <div className="py-20 text-center text-neutral-500">
          <div className="w-16 h-16 rounded-full border-2 border-dashed border-neutral-300 dark:border-neutral-700 flex items-center justify-center mx-auto mb-3">
            {activeTab === 'saved' ? (
              <Bookmark className="w-7 h-7 text-neutral-400" />
            ) : activeTab === 'reels' ? (
              <Film className="w-7 h-7 text-rose-500" />
            ) : (
              <Grid className="w-7 h-7 text-neutral-400" />
            )}
          </div>
          <h3 className="text-base font-semibold text-neutral-800 dark:text-neutral-200">
            {activeTab === 'reels'
              ? 'No video reels in this folder yet'
              : activeTab === 'saved'
              ? t.noSavedPosts
              : 'No posts or reels yet'}
          </h3>
          <p className="text-xs text-neutral-500 mt-1 max-w-sm mx-auto">
            {activeTab === 'reels'
              ? 'Uploaded video reels will appear in this folder.'
              : activeTab === 'saved'
              ? 'Save photos and videos that you want to see again. Only you can see what you have saved.'
              : canManageOwnProfile
              ? 'Share your first photo or video reel to see it on your profile.'
              : 'This creator has not shared any public posts or reels yet.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-1 md:gap-4">
          {(displayPosts || []).map((post, idx) => {
            const isVideoItem = isVideoPost(post) || activeTab === 'reels' || activeTab === 'videos';
            const videoCandidates =
              isVideoItem
                ? getVideoPlaybackCandidates({
                    id: post.id,
                    mediaUrl: post.mediaUrl,
                    videoUrl: (post as any).videoUrl,
                    downloadURL: post.downloadURL,
                  })
                : [];
            const permanentVideoUrl = videoCandidates[0] || '';

            // Compute real photo URL, avoiding purple abstract placeholder
            const realPhotoUrl =
              (post.mediaUrl && post.mediaUrl.startsWith('data:image/'))
                ? post.mediaUrl
                : (post.thumbnailUrl && post.thumbnailUrl.startsWith('data:image/'))
                ? post.thumbnailUrl
                : (post.downloadURL && post.downloadURL.startsWith('data:image/'))
                ? post.downloadURL
                : (post.mediaUrl && !post.mediaUrl.includes('photo-1618005182384-a83a8bd57fbe'))
                ? post.mediaUrl
                : (post.thumbnailUrl && !post.thumbnailUrl.includes('photo-1618005182384-a83a8bd57fbe'))
                ? post.thumbnailUrl
                : (post.downloadURL && !post.downloadURL.includes('photo-1618005182384-a83a8bd57fbe'))
                ? post.downloadURL
                : post.mediaUrl || createPhotoFallbackDataUrl(post.caption);

            const hasValidImageThumb =
              Boolean(post.thumbnailUrl) &&
              !failedThumbIds[post.id] &&
              !post.thumbnailUrl!.startsWith('blob:') &&
              !post.thumbnailUrl!.endsWith('.mp4') &&
              !post.thumbnailUrl!.endsWith('.webm') &&
              !post.thumbnailUrl!.includes('sample/ForBiggerBlazes');

            return (
              <div
                key={`profile-post-${post.id}-${idx}`}
                id={`profile-grid-post-${post.id}`}
                role="button"
                tabIndex={0}
                onClick={() => handleThumbnailClick(post)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleThumbnailClick(post);
                  }
                }}
                className="group relative aspect-square bg-neutral-900 overflow-hidden cursor-pointer rounded-sm md:rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
              >
                {isVideoItem ? (
                  <div className="w-full h-full relative bg-neutral-950 flex items-center justify-center">
                    {hasValidImageThumb ? (
                      <img
                        src={post.thumbnailUrl}
                        alt={post.caption || 'Video Reel'}
                        onError={() => {
                          setFailedThumbIds((prev) => ({ ...prev, [post.id]: true }));
                        }}
                        className={`w-full h-full object-cover transition duration-300 group-hover:scale-105 ${
                          post.filter || ''
                        }`}
                        loading="lazy"
                      />
                    ) : (
                      <video
                        src={permanentVideoUrl}
                        playsInline
                        webkit-playsinline="true"
                        autoPlay
                        muted
                        loop
                        preload="metadata"
                        onError={(e) => {
                          const vid = e.currentTarget;
                          const currIdx = Number(vid.dataset.candidateIdx || '0');
                          const nextIdx = currIdx + 1;
                          if (nextIdx < videoCandidates.length) {
                            vid.dataset.candidateIdx = String(nextIdx);
                            vid.src = videoCandidates[nextIdx];
                            vid.load();
                            vid.play().catch(() => {});
                          }
                        }}
                        className={`w-full h-full object-cover transition duration-300 group-hover:scale-105 pointer-events-none ${
                          post.filter || ''
                        }`}
                      />
                    )}
                    {/* Video / Reel badge in top-right */}
                    <div className="absolute top-2 right-2 p-1 rounded-full bg-black/60 backdrop-blur-md text-white drop-shadow-md z-10 flex items-center justify-center pointer-events-none">
                      <Film className="w-3.5 h-3.5 text-white" />
                    </div>
                    {/* Keep title visible on card preview */}
                    {post.caption && (
                      <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/85 via-black/40 to-transparent pointer-events-none">
                        <p className="text-[11px] font-medium text-white/95 truncate leading-tight">
                          {post.caption}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="w-full h-full relative bg-neutral-950">
                    <img
                      src={realPhotoUrl}
                      alt={post.caption || 'Post image'}
                      onError={(e) => {
                        const target = e.currentTarget;
                        if (
                          post.thumbnailUrl &&
                          post.thumbnailUrl !== target.src &&
                          !post.thumbnailUrl.includes('photo-1618005182384-a83a8bd57fbe')
                        ) {
                          target.src = post.thumbnailUrl;
                        } else {
                          target.src = createPhotoFallbackDataUrl(post.caption);
                        }
                      }}
                      className={`w-full h-full object-cover transition duration-300 group-hover:scale-105 ${
                        post.filter || ''
                      }`}
                      loading="lazy"
                    />
                  </div>
                )}
              {/* Owner-only Delete Button inside Own Profile Grid */}
              {canManageOwnProfile &&
                activeTab !== 'saved' &&
                activeTab !== 'tagged' &&
                isPostOwnedByUser(
                  post,
                  currentUser || user,
                  auth.currentUser?.uid,
                  auth.currentUser?.email
                ) && (
                  <button
                    type="button"
                    id={`profile-grid-delete-btn-${post.id}`}
                    aria-label="Delete video or post"
                    title="Delete from your profile"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPostToDeleteConfirm(post);
                    }}
                    className="absolute top-2 left-2 z-20 p-1.5 rounded-full bg-black/70 hover:bg-rose-600 text-white border border-white/20 backdrop-blur-md shadow-md transition active:scale-90 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}

              {/* Hover Overlay */}
              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition duration-200 flex items-center justify-center gap-6 text-white font-semibold text-sm pointer-events-none">
                <div className="flex items-center gap-1.5">
                  <span className="text-base">❤️</span>
                  <span>{post.likesCount || 0}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-base">💬</span>
                  <span>{Array.isArray(post.comments) ? post.comments.length : 0}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    )}

      {/* In-App Permanent Deletion Confirmation Modal */}
      {canManageOwnProfile && postToDeleteConfirm && (
        <div
          id="profile-delete-confirm-modal"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-fade-in"
          onClick={() => setPostToDeleteConfirm(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-neutral-900 border border-white/10 p-6 text-white shadow-2xl flex flex-col items-center text-center animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-14 h-14 rounded-full bg-rose-500/20 border border-rose-500/30 flex items-center justify-center text-rose-400 mb-4 shadow-inner">
              <Trash2 className="w-7 h-7" />
            </div>
            <h3 className="text-lg font-bold text-white mb-2">
              Delete Post Permanently?
            </h3>
            <p className="text-xs text-neutral-400 mb-6 leading-relaxed">
              This video or post will be immediately and permanently removed from Cloud Firestore, Home Feed, Reels, and your profile.
            </p>
            <div className="w-full flex flex-col gap-2.5">
              <button
                id="confirm-delete-permanent-btn"
                type="button"
                onClick={(e) => {
                  const target = postToDeleteConfirm;
                  setPostToDeleteConfirm(null);
                  handleDeleteDirect(target.id, e, target);
                }}
                className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-95 text-white text-sm font-semibold shadow-lg shadow-rose-600/30 transition cursor-pointer"
              >
                Delete Permanently
              </button>
              <button
                id="cancel-delete-permanent-btn"
                type="button"
                onClick={() => setPostToDeleteConfirm(null)}
                className="w-full py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-sm font-medium transition cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Follower & Following Modal List */}
      {activeListModal && (
        <div
          id="followers-following-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-200"
          onClick={() => setActiveListModal(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden flex flex-col max-h-[85vh] animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-neutral-200 dark:border-neutral-800">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveListModal('followers')}
                  className={`px-3 py-1.5 rounded-lg text-sm font-bold transition cursor-pointer ${
                    activeListModal === 'followers'
                      ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-white'
                      : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  Followers ({effectiveFollowersCount})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveListModal('following')}
                  className={`px-3 py-1.5 rounded-lg text-sm font-bold transition cursor-pointer ${
                    activeListModal === 'following'
                      ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-white'
                      : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  Following ({effectiveFollowingCount})
                </button>
              </div>
              <button
                type="button"
                id="close-followers-modal-btn"
                onClick={() => setActiveListModal(null)}
                aria-label="Close modal"
                className="p-1 rounded-full text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search Bar */}
            <div className="p-3 border-b border-neutral-200 dark:border-neutral-800">
              <div className="relative">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={listSearchQuery}
                  onChange={(e) => setListSearchQuery(e.target.value)}
                  placeholder={`Search ${activeListModal}...`}
                  className="w-full bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl pl-9 pr-3.5 py-2 text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-rose-500"
                />
              </div>
            </div>

            {/* List Body */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1 divide-y divide-neutral-100 dark:divide-neutral-800/60">
              {isLoadingModalList ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-neutral-400">
                  <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
                  <span className="text-xs">Loading {activeListModal}...</span>
                </div>
              ) : filteredModalUsers.length === 0 ? (
                <div className="py-12 flex flex-col items-center justify-center text-center px-4">
                  <div className="w-12 h-12 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center mb-3 text-neutral-400">
                    <Users className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                    {listSearchQuery
                      ? 'No matching users found'
                      : activeListModal === 'followers'
                      ? 'No followers yet'
                      : 'Not following anyone yet'}
                  </h4>
                  <p className="text-xs text-neutral-500 mt-1 max-w-xs">
                    {listSearchQuery
                      ? 'Try searching for another name or username.'
                      : activeListModal === 'followers'
                      ? 'When people follow this profile, they will appear here.'
                      : 'Follow other creators to see their reels in your feed.'}
                  </p>
                </div>
              ) : (
                filteredModalUsers.map((u, idx) => {
                  const isCurrentSelf =
                    currentUser &&
                    ((currentUser.id && u.id && currentUser.id === u.id) ||
                      (currentUser.username &&
                        u.username &&
                        currentUser.username.replace(/^@/, '').toLowerCase() ===
                          u.username.replace(/^@/, '').toLowerCase()));

                  const isFollowed = checkIsUserFollowed(u);

                  return (
                    <div
                      key={`modal-user-${u.id || ''}-${u.username || ''}-${idx}`}
                      className="p-2.5 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition flex items-center justify-between gap-3"
                    >
                      {/* User Info clickable to view profile */}
                      <button
                        type="button"
                        onClick={() => handleViewUserFromList(u)}
                        className="flex items-center gap-3 text-left min-w-0 flex-1 cursor-pointer group"
                      >
                        <img
                          src={u.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${u.username}`}
                          alt={u.name || u.username}
                          className="w-11 h-11 rounded-full object-cover border border-neutral-200 dark:border-neutral-700 flex-shrink-0 group-hover:scale-105 transition"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <span className="text-xs sm:text-sm font-semibold text-neutral-900 dark:text-white truncate group-hover:underline">
                              {u.username.replace(/^@/, '')}
                            </span>
                            {u.isVerified && (
                              <BadgeCheck className="w-3.5 h-3.5 text-sky-500 fill-sky-500 flex-shrink-0" />
                            )}
                          </div>
                          <p className="text-xs text-neutral-500 truncate">{u.name || u.username}</p>
                          {u.bio && (
                            <p className="text-[11px] text-neutral-400 truncate max-w-[200px] mt-0.5">
                              {u.bio}
                            </p>
                          )}
                        </div>
                      </button>

                      {/* Follow / Unfollow button */}
                      {!isCurrentSelf && (
                        <button
                          type="button"
                          id={`modal-user-follow-btn-${u.username}`}
                          onClick={() => handleToggleFollowInModal(u)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 cursor-pointer shadow-xs flex items-center gap-1 ${
                            isFollowed
                              ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30 dark:hover:text-rose-400'
                              : 'bg-gradient-to-r from-rose-500 to-pink-500 text-white hover:opacity-90'
                          }`}
                        >
                          {isFollowed ? (
                            <>
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Following</span>
                            </>
                          ) : (
                            <>
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>Follow</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Per-User Coin History Modal */}
      {canManageOwnProfile && (
        <CoinHistoryModal
          isOpen={showCoinHistoryModal}
          onClose={() => setShowCoinHistoryModal(false)}
          userId={user?.id || ''}
          username={user?.username}
          coinBalance={coinBalance}
          posts={safeResolvedPosts}
          onSelectPost={(post) => {
            setShowCoinHistoryModal(false);
            onSelectPost(post, safeResolvedPosts);
          }}
          onOpenEarnTab={() => {
            setShowCoinHistoryModal(false);
            setActiveTab('earn');
          }}
          onClaimBlueTick={({ persistedRemote }) => {
            setShowCoinHistoryModal(false);
            setActiveTab('earn');
            setToastMsg(
              persistedRemote
                ? 'Blue Tick & Monetization review submitted (In Review)!'
                : 'Blue Tick review queued locally. Opening Earn Studio.'
            );
            setTimeout(() => setToastMsg(null), 3200);
          }}
        />
      )}

      {/* Success Toast */}
      {toastMsg && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 bg-neutral-900/95 text-white dark:bg-white dark:text-neutral-900 rounded-full shadow-2xl text-xs font-semibold flex items-center gap-2 border border-white/20 animate-in fade-in slide-in-from-bottom-2">
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Google Play Policy Profile Footer */}
      <footer className="pt-8 pb-14 text-center text-xs text-neutral-400 dark:text-neutral-500 border-t border-neutral-200 dark:border-neutral-800/80 mt-10 space-y-2">
        <div className="flex flex-wrap items-center justify-center gap-3 text-[11px]">
          {onOpenLegalPolicies && (
            <>
              <button
                type="button"
                id="profile-footer-privacy-btn"
                onClick={onOpenLegalPolicies}
                className="hover:text-neutral-900 dark:hover:text-white transition underline cursor-pointer"
              >
                Privacy Policy
              </button>
              <span>•</span>
              <button
                type="button"
                id="profile-footer-terms-btn"
                onClick={onOpenLegalPolicies}
                className="hover:text-neutral-900 dark:hover:text-white transition underline cursor-pointer"
              >
                Terms of Service
              </button>
              <span>•</span>
              <button
                type="button"
                id="profile-footer-ugc-btn"
                onClick={onOpenLegalPolicies}
                className="hover:text-neutral-900 dark:hover:text-white transition underline cursor-pointer"
              >
                UGC Guidelines
              </button>
            </>
          )}
        </div>
        <div className="flex items-center justify-center gap-2 mt-1">
          <JhalakLogo size={22} showGlow={false} />
          <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
            Jhalak Reels: Made in India
          </span>
        </div>
        <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
          Official Indian Short Video Platform
        </p>
      </footer>
      </>)}
    </div>
  );
};
