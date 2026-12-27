import React from 'react';
import { Flame, Play, Sparkles, BadgeCheck, UserPlus, UserCheck, Film } from 'lucide-react';
import { Post } from '../types';
import { formatVideoDurationBadge } from '../utils/videoCompressor';

export interface DiscoveryCreator {
  id: string;
  username: string;
  name?: string;
  avatar: string;
  subtitle?: string;
  isVerified?: boolean;
}

interface HomeDiscoveryCardsProps {
  activeMood: string;
  preferredLanguage: string;
  trendingPosts: Post[];
  newCreators: DiscoveryCreator[];
  followedUsers: Record<string, boolean>;
  onOpenPost: (post: Post) => void;
  onViewUser: (username: string) => void;
  onToggleFollow: (username: string, userId?: string) => void;
}

function isImageUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  return (
    url.startsWith('data:image/') ||
    /\.(jpg|jpeg|png|webp|gif|avif)(\?|$)/i.test(url) ||
    url.includes('unsplash.com')
  );
}

export const HomeDiscoveryCards: React.FC<HomeDiscoveryCardsProps> = ({
  activeMood,
  preferredLanguage,
  trendingPosts,
  newCreators,
  followedUsers,
  onOpenPost,
  onViewUser,
  onToggleFollow,
}) => {
  if (trendingPosts.length === 0 && newCreators.length === 0) return null;

  const languageLabel =
    activeMood !== 'All'
      ? activeMood
      : preferredLanguage && preferredLanguage !== 'English'
      ? preferredLanguage
      : 'Hindi & Bhojpuri';

  return (
    <div id="home-discovery-cards" className="space-y-3 my-3 px-2 sm:px-0">
      {/* 1. Trending in Your Language Card */}
      {trendingPosts.length > 0 && (
        <section
          id="trending-in-language-card"
          className="rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-3.5 shadow-xs"
        >
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-amber-500 to-rose-500 text-white flex items-center justify-center shrink-0">
                <Flame className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-white truncate">
                  Trending in {languageLabel}
                </h3>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                  Popular reels & songs picked for you
                </p>
              </div>
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-rose-500 shrink-0">
              Hot
            </span>
          </div>

          <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1">
            {trendingPosts.slice(0, 6).map((post) => {
              const hasThumb = isImageUrl(post.thumbnailUrl) || (post.mediaType === 'image' && post.mediaUrl);
              const thumbSrc = isImageUrl(post.thumbnailUrl)
                ? post.thumbnailUrl!
                : post.mediaType === 'image'
                ? post.mediaUrl
                : post.userAvatar;
              const isLong = post.videoType === 'long';
              return (
                <button
                  key={`trend-${post.id}`}
                  type="button"
                  onClick={() => onOpenPost(post)}
                  className="w-[126px] shrink-0 text-left rounded-xl overflow-hidden bg-neutral-100 dark:bg-neutral-800 border border-neutral-200/80 dark:border-neutral-700/80 hover:border-rose-400/70 transition cursor-pointer group active:scale-[0.98]"
                >
                  <div className="relative w-full h-[148px] bg-neutral-950 overflow-hidden">
                    {hasThumb ? (
                      <img
                        src={thumbSrc}
                        alt={post.title || post.caption || post.username}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-rose-900/60 via-neutral-900 to-amber-900/40">
                        <Play className="w-6 h-6 text-white/80 fill-white/80" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20 pointer-events-none" />
                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/65 text-white text-[9px] font-bold flex items-center gap-0.5">
                      {isLong ? <Film className="w-2.5 h-2.5 text-sky-400" /> : <Play className="w-2.5 h-2.5 fill-white" />}
                      {isLong && post.durationSeconds ? formatVideoDurationBadge(post.durationSeconds) : 'Reel'}
                    </span>
                    <div className="absolute bottom-1.5 left-1.5 right-1.5 text-white">
                      <p className="text-[11px] font-bold truncate leading-tight">
                        {post.title || post.audioTitle || post.caption || `@${post.username}`}
                      </p>
                      <p className="text-[10px] text-white/80 truncate">
                        @{post.username}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 2. New Creators to Watch Card */}
      {newCreators.length > 0 && (
        <section
          id="new-creators-to-watch-card"
          className="rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-3.5 shadow-xs"
        >
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-sky-500 to-indigo-500 text-white flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-bold text-neutral-900 dark:text-white truncate">
                  New Creators to Watch
                </h3>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                  Discover rising voices on Jhalak Reels
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1">
            {newCreators.slice(0, 6).map((creator) => {
              const isFollowed = Boolean(
                followedUsers[creator.username] || (creator.id && followedUsers[creator.id])
              );
              return (
                <div
                  key={`creator-watch-${creator.id || creator.username}`}
                  className="w-[136px] shrink-0 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200/80 dark:border-neutral-700/70 p-2.5 flex flex-col items-center text-center gap-2"
                >
                  <button
                    type="button"
                    onClick={() => onViewUser(creator.username)}
                    className="flex flex-col items-center gap-1.5 cursor-pointer group w-full"
                  >
                    <div className="w-12 h-12 rounded-full p-[2px] bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600">
                      <img
                        src={
                          creator.avatar ||
                          'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=200&auto=format&fit=crop&q=80'
                        }
                        alt={creator.name || creator.username}
                        loading="lazy"
                        className="w-full h-full rounded-full object-cover bg-white dark:bg-neutral-900 border border-white dark:border-neutral-900"
                      />
                    </div>
                    <div className="w-full min-w-0">
                      <p className="text-xs font-bold text-neutral-900 dark:text-white truncate flex items-center justify-center gap-1 group-hover:text-rose-500 transition">
                        <span className="truncate">{creator.name || creator.username}</span>
                        {creator.isVerified && (
                          <BadgeCheck className="w-3.5 h-3.5 text-sky-500 fill-sky-500/20 shrink-0" />
                        )}
                      </p>
                      <p className="text-[10px] text-neutral-500 dark:text-neutral-400 truncate">
                        @{creator.username}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleFollow(creator.username, creator.id)}
                    className={`w-full py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition active:scale-95 cursor-pointer ${
                      isFollowed
                        ? 'bg-neutral-200 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-200'
                        : 'bg-sky-500 hover:bg-sky-600 text-white'
                    }`}
                  >
                    {isFollowed ? (
                      <>
                        <UserCheck className="w-3 h-3" />
                        <span>Following</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-3 h-3" />
                        <span>Follow</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
