import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Heart,
  Send,
  PlusSquare,
  Moon,
  Sun,
  Home,
  Compass,
  Clapperboard,
  Check,
  Settings,
  Scale,
  Search,
  ShieldAlert,
  X,
  BadgeCheck,
  Film,
  User as UserIcon,
  Bell,
} from 'lucide-react';
import { NavTab, User } from '../types';
import { SupportedLanguage, translations, SUPPORTED_LANGUAGES } from '../translations';
import { JhalakLogo } from './JhalakLogo';
import { isSuperAdmin, ADMIN_EMAIL } from '../constants/admin';

interface MobileNavProps {
  currentTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  currentUser: User;
  unreadMessagesCount: number;
  unreadAlertsCount?: number;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenCreateModal: () => void;
  onOpenPhotoToReel?: () => void;
  onShowNotifications?: () => void;
  onOpenGoogleLogin?: () => void;
  onOpenSettings?: () => void;
  onOpenLegalPolicies?: () => void;
  onOpenSearch?: (initialQuery?: string) => void;
  onOpenAdminPanel?: () => void;
  currentLanguage?: SupportedLanguage;
  searchableUsers?: User[];
  onViewUser?: (username: string, userObj?: User) => void;
  isMobileLayout?: boolean;
}

export const MobileHeader: React.FC<MobileNavProps> = ({
  onTabChange,
  onOpenSearch,
  onOpenPhotoToReel,
  onShowNotifications,
  unreadAlertsCount = 0,
  searchableUsers = [],
  onViewUser,
  isMobileLayout,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Helper to detect dummy, mock, or guest users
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

  // Filter friends & creators by name or username; strictly exclude mock/demo accounts like guest_user
  const matchingUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^@/, '');
    const pool = (Array.isArray(searchableUsers) ? searchableUsers : []).filter(
      (u) => u && !isDummyOrGuest(u)
    );
    const filtered = !q
      ? pool.slice(0, 10)
      : pool.filter((u) => {
          const nameMatch = (u.name || '').toLowerCase().includes(q);
          const usernameMatch = (u.username || '').toLowerCase().includes(q);
          return nameMatch || usernameMatch;
        });

    const deduped: User[] = [];
    const seenIds = new Set<string>();
    const seenUsernames = new Set<string>();
    for (const u of filtered) {
      if (!u) continue;
      const uid = String(u.id || '').trim();
      const uname = String(u.username || '').toLowerCase().replace(/^@/, '').trim();
      if (!uid && !uname) continue;
      if (uid && seenIds.has(uid)) continue;
      if (uname && seenUsernames.has(uname)) continue;

      if (uid) seenIds.add(uid);
      if (uname) seenUsernames.add(uname);
      deduped.push(u);
      if (deduped.length >= 10) break;
    }
    return deduped;
  }, [searchableUsers, searchQuery]);

  // Click outside to dismiss search suggestions
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectUser = (u: User) => {
    setIsDropdownOpen(false);
    setSearchQuery('');
    if (onViewUser) {
      onViewUser(u.username, u);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (matchingUsers.length === 1) {
        handleSelectUser(matchingUsers[0]);
      } else if (onOpenSearch) {
        setIsDropdownOpen(false);
        onOpenSearch(searchQuery.trim());
      }
    } else if (e.key === 'Escape') {
      setIsDropdownOpen(false);
    }
  };

  return (
    <header
      id="mobile-top-header"
      className={`${isMobileLayout ? 'flex' : 'flex lg:hidden'} sticky top-0 z-40 w-full max-w-[100vw] h-14 min-h-[56px] max-h-[56px] shrink-0 box-border bg-white/95 dark:bg-black/95 backdrop-blur-md border-b border-neutral-200/80 dark:border-neutral-800/80 px-2.5 sm:px-4 items-center justify-between gap-1.5 sm:gap-2 overflow-x-clip transition-colors select-none`}
    >
      {/* 1. Left side: Square Tiranga 'J' badge logo and "Jhalak Reels: Made in India" branding */}
      <div className="flex items-center flex-shrink-0 w-[124px] sm:w-[140px] h-10 overflow-hidden">
        <button
          id="top-brand-header-title"
          onClick={() => onTabChange('home')}
          className="group flex items-center gap-2 sm:gap-2.5 h-10 w-full focus:outline-none cursor-pointer active:scale-98 transition-transform overflow-hidden"
          aria-label="Jhalak Reels: Made in India"
        >
          <div className="w-8 h-8 min-w-[32px] max-w-[32px] min-h-[32px] max-h-[32px] shrink-0 flex items-center justify-center">
            <JhalakLogo size={32} showGlow={false} animate={false} />
          </div>
          <div className="flex flex-col text-left min-w-0 overflow-hidden">
            <span className="font-extrabold text-xs sm:text-sm tracking-tight text-neutral-900 dark:text-white leading-tight truncate whitespace-nowrap">
              Jhalak Reels
            </span>
            <span className="text-[9px] sm:text-[10px] font-bold text-amber-500 dark:text-amber-400 tracking-wider uppercase leading-none truncate whitespace-nowrap">
              Made in India
            </span>
          </div>
        </button>
      </div>

      {/* 2. Top search bar: Search friends by name with live suggestions */}
      <div ref={containerRef} className="relative flex-1 min-w-0 max-w-[260px] sm:max-w-xs h-8 flex items-center">
        <div className="relative flex items-center w-full h-8">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-rose-500 pointer-events-none" />
          <input
            ref={inputRef}
            id="top-header-search-input"
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setIsDropdownOpen(true);
            }}
            onFocus={() => setIsDropdownOpen(true)}
            onKeyDown={handleKeyDown}
            placeholder="Search friends by name..."
            aria-label="Search friends by name"
            className="w-full h-8 pl-8 pr-7 rounded-full bg-neutral-100 dark:bg-neutral-800/90 border border-neutral-200/90 dark:border-neutral-700/80 text-[11px] sm:text-xs text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500 transition shadow-2xs box-border"
          />
          {searchQuery && (
            <button
              onClick={() => {
                setSearchQuery('');
                setIsDropdownOpen(false);
                inputRef.current?.focus();
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-neutral-400 hover:text-neutral-600 dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Live Search Friends Dropdown */}
        {isDropdownOpen && (
          <div
            id="top-search-friends-dropdown"
            className="absolute left-0 right-0 top-full mt-2 bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200/90 dark:border-neutral-800 overflow-hidden z-50 animate-fade-in"
          >
            <div className="px-3 py-2 bg-neutral-50 dark:bg-neutral-800/60 border-b border-neutral-200/60 dark:border-neutral-800 flex items-center justify-between text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
              <span className="flex items-center gap-1.5">
                <UserIcon className="w-3.5 h-3.5 text-rose-500" />
                {searchQuery.trim()
                  ? `Search Results (${matchingUsers.length})`
                  : matchingUsers.length > 0
                  ? `Registered Creators (${matchingUsers.length})`
                  : 'Search Creators'}
              </span>
              <button
                onClick={() => setIsDropdownOpen(false)}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {matchingUsers.length > 0 ? (
              <div className="max-h-72 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800/60">
                {matchingUsers.map((u, idx) => (
                  <div
                    key={`nav-user-${u.id || ''}-${u.username || ''}-${idx}`}
                    onClick={() => handleSelectUser(u)}
                    className="p-2.5 flex items-center justify-between gap-2.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 active:bg-neutral-100 dark:active:bg-neutral-800 transition cursor-pointer group"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="relative w-9 h-9 rounded-full overflow-hidden flex-shrink-0 bg-neutral-200 dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700">
                        <img
                          src={u.avatar || `https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=120`}
                          alt={u.name || u.username}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = `https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=120`;
                          }}
                        />
                      </div>
                      <div className="flex flex-col min-w-0 text-left">
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-bold text-neutral-900 dark:text-white truncate group-hover:text-rose-500 transition-colors">
                            {u.name || u.username}
                          </span>
                          {u.isVerified && (
                            <BadgeCheck className="w-3 h-3 text-sky-500 fill-sky-500 flex-shrink-0" />
                          )}
                        </div>
                        <span className="text-[10px] text-neutral-500 dark:text-neutral-400 truncate">
                          @{u.username.replace(/^@/, '')}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="flex-shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500 hover:text-white text-[10px] font-semibold transition"
                    >
                      <Film className="w-3 h-3" />
                      <span>Profile</span>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-5 text-center text-neutral-500 dark:text-neutral-400 text-xs space-y-1.5">
                <p className="font-semibold text-neutral-800 dark:text-neutral-200">
                  {searchQuery.trim() ? `No users found matching "${searchQuery}"` : 'No registered creators yet'}
                </p>
                <p className="text-[11px] text-neutral-400">
                  {searchQuery.trim()
                    ? 'Check spelling or search for video reels and topics instead.'
                    : 'As new creators register on Jhalak, they will appear here.'}
                </p>
                {onOpenSearch && searchQuery.trim() && (
                  <button
                    onClick={() => {
                      setIsDropdownOpen(false);
                      onOpenSearch(searchQuery.trim());
                    }}
                    className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-rose-500 hover:underline cursor-pointer"
                  >
                    <Search className="w-3 h-3" />
                    Search reels & audio for "{searchQuery}" →
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Top Notification Bell icon for new alerts (locked slot dimensions) */}
      <div
        id="mobile-header-avatar-slot"
        className="w-9 h-9 min-w-[36px] max-w-[36px] min-h-[36px] max-h-[36px] flex-shrink-0 flex items-center justify-center"
      >
        <button
          id="top-header-notifications-btn"
          type="button"
          onClick={onShowNotifications}
          className="relative w-9 h-9 min-w-[36px] max-w-[36px] min-h-[36px] max-h-[36px] flex items-center justify-center rounded-full text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition active:scale-95 cursor-pointer"
          aria-label="View notifications & new alerts"
          title="Notifications & Alerts"
        >
          <Bell className="w-5 h-5 shrink-0 text-neutral-800 dark:text-neutral-100 hover:text-rose-500 transition-colors" />
          {unreadAlertsCount && unreadAlertsCount > 0 ? (
            <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 bg-gradient-to-r from-rose-500 to-pink-500 text-white text-[10px] font-extrabold rounded-full flex items-center justify-center border-2 border-white dark:border-black shadow-xs animate-pulse">
              {unreadAlertsCount > 9 ? '9+' : unreadAlertsCount}
            </span>
          ) : null}
        </button>
      </div>

    </header>
  );
};

export const MobileBottomNav: React.FC<MobileNavProps> = ({
  currentTab,
  onTabChange,
  currentUser,
  unreadMessagesCount,
  onOpenCreateModal,
  currentLanguage = 'en',
  isMobileLayout,
}) => {
  const t = translations[currentLanguage];

  return (
    <nav
      id="mobile-bottom-navbar"
      className={`${isMobileLayout ? 'flex' : 'flex lg:hidden'} fixed bottom-0 left-0 right-0 z-40 w-full max-w-[100vw] h-14 min-h-[56px] max-h-[56px] shrink-0 box-border bg-white/95 dark:bg-black/95 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 px-2 items-center justify-around overflow-hidden transition-colors select-none`}
    >
      {/* 1. Home */}
      <button
        id="mobile-nav-home"
        type="button"
        onClick={() => onTabChange('home')}
        aria-label={t.home}
        className={`flex-1 h-12 flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
          currentTab === 'home'
            ? 'text-neutral-900 dark:text-white'
            : 'text-neutral-500 dark:text-neutral-400'
        }`}
      >
        <Home className={`w-5 h-5 shrink-0 ${currentTab === 'home' ? 'stroke-[2.5]' : 'stroke-[1.9]'}`} />
        <span className={`text-[10px] leading-none ${currentTab === 'home' ? 'font-bold' : 'font-medium'}`}>
          {t.home}
        </span>
      </button>

      {/* 2. Trending / Explore */}
      <button
        id="mobile-nav-explore"
        type="button"
        onClick={() => onTabChange('explore')}
        aria-label={t.explore}
        className={`flex-1 h-12 flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
          currentTab === 'explore'
            ? 'text-neutral-900 dark:text-white'
            : 'text-neutral-500 dark:text-neutral-400'
        }`}
      >
        <Compass className={`w-5 h-5 shrink-0 ${currentTab === 'explore' ? 'stroke-[2.5]' : 'stroke-[1.9]'}`} />
        <span className={`text-[10px] leading-none ${currentTab === 'explore' ? 'font-bold' : 'font-medium'}`}>
          {t.explore}
        </span>
      </button>

      {/* 3. Create (+) */}
      <button
        id="mobile-nav-create"
        type="button"
        onClick={onOpenCreateModal}
        aria-label={t.create}
        className="flex-1 h-12 flex items-center justify-center text-neutral-900 dark:text-white transition active:scale-90 cursor-pointer"
      >
        <div className="w-10 h-9 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 flex items-center justify-center">
          <PlusSquare className="w-5 h-5 shrink-0 stroke-[2]" />
        </div>
      </button>

      {/* 4. Reels */}
      <button
        id="mobile-nav-reels"
        type="button"
        onClick={() => onTabChange('reels')}
        aria-label={t.reels}
        className={`flex-1 h-12 flex flex-col items-center justify-center gap-0.5 transition relative cursor-pointer ${
          currentTab === 'reels'
            ? 'text-rose-500 dark:text-rose-400'
            : 'text-neutral-500 dark:text-neutral-400'
        }`}
      >
        <Clapperboard
          className={`w-5 h-5 shrink-0 ${currentTab === 'reels' ? 'stroke-[2.5]' : 'stroke-[1.9]'}`}
        />
        <span className={`text-[10px] leading-none ${currentTab === 'reels' ? 'font-bold' : 'font-medium'}`}>
          {t.reels}
        </span>
      </button>

      {/* 5. Profile (real avatar when signed in, clean UserIcon when logged out) */}
      <button
        id="mobile-nav-profile"
        type="button"
        onClick={() => onTabChange('profile')}
        aria-label={t.profile}
        className={`flex-1 h-12 flex flex-col items-center justify-center gap-0.5 p-0 transition cursor-pointer ${
          currentTab === 'profile'
            ? 'text-neutral-900 dark:text-white'
            : 'text-neutral-500 dark:text-neutral-400'
        }`}
      >
        <div
          className={`w-6 h-6 min-w-[24px] max-w-[24px] min-h-[24px] max-h-[24px] shrink-0 rounded-full box-border flex items-center justify-center overflow-hidden bg-neutral-200 dark:bg-neutral-800 ${
            currentTab === 'profile'
              ? 'border-2 border-neutral-900 dark:border-white'
              : 'border border-transparent'
          }`}
        >
          {!currentUser?.id ||
          currentUser.id.toLowerCase().startsWith('guest') ||
          currentUser.username?.toLowerCase() === 'guest' ||
          (!currentUser.email && !currentUser.isGoogleAuth) ? (
            <UserIcon className="w-3.5 h-3.5 shrink-0 text-neutral-700 dark:text-neutral-200" />
          ) : (
            <img
              src={currentUser.avatar}
              alt=""
              className="w-5 h-5 min-w-[20px] max-w-[20px] min-h-[20px] max-h-[20px] rounded-full object-cover block"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          )}
        </div>
        <span className={`text-[10px] leading-none ${currentTab === 'profile' ? 'font-bold' : 'font-medium'}`}>
          {t.profile}
        </span>
      </button>
    </nav>
  );
};
