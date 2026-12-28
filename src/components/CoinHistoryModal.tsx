import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Coins,
  IndianRupee,
  Film,
  Clapperboard,
  Trophy,
  ArrowRight,
  Sparkles,
  BadgeCheck,
  Loader2,
} from 'lucide-react';
import { Post } from '../types';
import {
  fetchCreatorCoinHistory,
  claimBlueTickWithMonetizationHook,
} from '../services/supabaseService';

export interface CoinHistoryEntry {
  id: string;
  userId: string;
  postId?: string;
  title?: string;
  videoType?: 'reel' | 'video' | 'post';
  thumbnailUrl?: string;
  coins: number;
  reason?: string;
  createdAt?: number;
}

interface CoinHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  username?: string;
  coinBalance: number;
  posts: Post[];
  onSelectPost?: (post: Post) => void;
  onOpenEarnTab?: () => void;
  onClaimBlueTick?: (result: { persistedRemote?: boolean }) => void;
}

const MILESTONE_COINS = 10000; // ₹100.00 (100 coins = ₹1)
const COINS_PER_RUPEE = 100;

const getCanonicalId = (id?: string) =>
  String(id || '').replace(/^(?:reel|post)-/i, '').trim();

const isVideoItem = (p?: Post | null): boolean => {
  if (!p) return false;
  if (p.mediaType === 'video') return true;
  if ((p as any).videoUrl) return true;
  const candidate = `${p.mediaUrl || ''} ${p.downloadURL || ''}`;
  if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(candidate)) return true;
  return String(p.id || '').startsWith('reel-');
};

const isReelItem = (p: Post): boolean => {
  if (p.videoType === 'long') return false;
  if (p.videoType === 'short') return true;
  return String(p.id || '').startsWith('reel-') || (typeof p.durationSeconds === 'number' && p.durationSeconds <= 90);
};

const formatDateShort = (ts?: number): string => {
  if (!ts || !Number.isFinite(ts)) return '';
  try {
    return new Date(ts).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return '';
  }
};

const readUserCoinHistory = (uid: string): CoinHistoryEntry[] => {
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(`jhalak_coin_history_${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is CoinHistoryEntry => {
        if (!item || typeof item !== 'object') return false;
        const coins = Number((item as CoinHistoryEntry).coins);
        if (!Number.isFinite(coins) || coins < 0) return false;
        // Strictly scope entries to this user_id
        const entryUid = typeof (item as CoinHistoryEntry).userId === 'string'
          ? (item as CoinHistoryEntry).userId.trim()
          : '';
        if (entryUid && entryUid !== uid) return false;
        return true;
      })
      .map((item, idx) => ({
        ...item,
        id: String(item.id || `ch_${uid}_${idx}`),
        userId: uid,
        coins: Math.floor(Number(item.coins) || 0),
      }));
  } catch {
    return [];
  }
};

export const CoinHistoryModal: React.FC<CoinHistoryModalProps> = ({
  isOpen,
  onClose,
  userId,
  username,
  coinBalance,
  posts,
  onSelectPost,
  onOpenEarnTab,
  onClaimBlueTick,
}) => {
  const uid = (userId || '').trim();
  const [entries, setEntries] = useState<CoinHistoryEntry[]>(() => readUserCoinHistory(uid));
  const [isClaimingBlueTick, setIsClaimingBlueTick] = useState(false);
  const [claimFeedback, setClaimFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setClaimFeedback(null);
    const syncHistory = () => setEntries(readUserCoinHistory(uid));
    syncHistory();

    if (uid) {
      fetchCreatorCoinHistory(uid)
        .then(({ entries: remoteEntries, tableAvailable }) => {
          if (!active) return;
          if (tableAvailable && remoteEntries.length > 0) {
            setEntries(remoteEntries);
          }
        })
        .catch(() => {});
    }

    const handleStorage = (evt: StorageEvent) => {
      if (!uid || evt.key === `jhalak_coin_history_${uid}`) syncHistory();
    };
    const handleCustom = (evt: Event) => {
      const detail = (evt as CustomEvent<{ userId?: string }>).detail;
      if (!detail?.userId || detail.userId === uid) syncHistory();
    };
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') onClose();
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener('jhalak:coins-updated', handleCustom);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      active = false;
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('jhalak:coins-updated', handleCustom);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, uid, onClose]);

  const totalCoins = Math.max(0, Math.floor(Number(coinBalance) || 0));
  const equivalentRupees = totalCoins / COINS_PER_RUPEE;
  const milestonePct = Math.min(100, (totalCoins / MILESTONE_COINS) * 100);
  const coinsRemaining = Math.max(0, MILESTONE_COINS - totalCoins);
  const isMilestoneReached = totalCoins >= MILESTONE_COINS;

  const breakdownRows = useMemo(() => {
    const earnedByPost = new Map<string, { coins: number; latestAt: number; reasons: Set<string>; fallbackEntry?: CoinHistoryEntry }>();
    const standaloneEntries: CoinHistoryEntry[] = [];

    for (const entry of entries) {
      if (entry.userId && uid && entry.userId !== uid) continue;
      const canon = getCanonicalId(entry.postId);
      if (!canon) {
        standaloneEntries.push(entry);
        continue;
      }
      const prev = earnedByPost.get(canon);
      const reasons = prev ? prev.reasons : new Set<string>();
      if (entry.reason) reasons.add(entry.reason);
      earnedByPost.set(canon, {
        coins: (prev?.coins || 0) + entry.coins,
        latestAt: Math.max(prev?.latestAt || 0, Number(entry.createdAt) || 0),
        reasons,
        fallbackEntry: prev?.fallbackEntry || entry,
      });
    }

    const matchedPostKeys = new Set<string>();
    const rows: Array<{
      key: string;
      title: string;
      kind: 'reel' | 'video' | 'bonus';
      thumbnailUrl?: string;
      coins: number;
      subtitle: string;
      sortAt: number;
      post?: Post;
    }> = [];

    // 1. Creator's strictly user_id-scoped videos & reels
    for (const post of posts) {
      if (!post || !post.id) continue;
      const postUid = (post.userId || post.authorId || post.creatorId || '').trim();
      if (postUid && uid && postUid !== uid) continue;
      if (!isVideoItem(post)) continue;

      const canon = getCanonicalId(post.id) || post.id;
      const agg = earnedByPost.get(canon);
      if (agg) matchedPostKeys.add(canon);

      const reel = isReelItem(post);
      const titleText = (post.title || post.caption || '').trim() || (reel ? 'Untitled Reel' : 'Untitled Video');
      const reasonText = agg && agg.reasons.size > 0 ? Array.from(agg.reasons).join(' • ') : '';
      const dateText = formatDateShort(agg?.latestAt || post.createdAt);
      const views = typeof post.viewsCount === 'number' ? post.viewsCount : 0;
      const metaParts = [
        reel ? 'Reel' : 'Video',
        views > 0 ? `${views.toLocaleString('en-IN')} views` : '',
        reasonText || dateText,
      ].filter(Boolean);

      rows.push({
        key: `post-${canon}`,
        title: titleText,
        kind: reel ? 'reel' : 'video',
        thumbnailUrl: post.thumbnailUrl || (post.mediaType === 'image' ? post.mediaUrl : undefined),
        coins: agg?.coins || 0,
        subtitle: metaParts.join(' • '),
        sortAt: agg?.latestAt || post.createdAt || 0,
        post,
      });
    }

    // 2. Any coin history entries for videos/reels not currently in `posts` (e.g. archived/deleted)
    earnedByPost.forEach((agg, canon) => {
      if (matchedPostKeys.has(canon)) return;
      const sample = agg.fallbackEntry;
      const kind = sample?.videoType === 'video' ? 'video' : 'reel';
      rows.push({
        key: `hist-${canon}`,
        title: (sample?.title || '').trim() || (kind === 'reel' ? 'Reel' : 'Video'),
        kind,
        thumbnailUrl: sample?.thumbnailUrl,
        coins: agg.coins,
        subtitle: [
          kind === 'reel' ? 'Reel' : 'Video',
          agg.reasons.size > 0 ? Array.from(agg.reasons).join(' • ') : '',
          formatDateShort(agg.latestAt),
        ]
          .filter(Boolean)
          .join(' • '),
        sortAt: agg.latestAt,
      });
    });

    // 3. Standalone coin entries without postId
    standaloneEntries.forEach((entry) => {
      rows.push({
        key: `standalone-${entry.id}`,
        title: (entry.title || entry.reason || 'Coin Reward').trim(),
        kind: entry.videoType === 'video' ? 'video' : entry.videoType === 'reel' ? 'reel' : 'bonus',
        thumbnailUrl: entry.thumbnailUrl,
        coins: entry.coins,
        subtitle: [entry.reason || 'Creator activity', formatDateShort(entry.createdAt)]
          .filter(Boolean)
          .join(' • '),
        sortAt: entry.createdAt || 0,
      });
    });

    rows.sort((a, b) => {
      if (b.coins !== a.coins) return b.coins - a.coins;
      return b.sortAt - a.sortAt;
    });

    return rows;
  }, [entries, posts, uid]);

  if (!isOpen) return null;

  return (
    <div
      id="coin-history-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="coin-history-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-neutral-950 text-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-amber-500/30 overflow-hidden flex flex-col max-h-[88vh] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-neutral-800/90 bg-neutral-950/95">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-amber-500/15 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Coins className="w-4.5 h-4.5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2
                id="coin-history-modal-title"
                className="text-sm sm:text-base font-bold text-white leading-tight"
              >
                Coin History
              </h2>
              <p className="text-[11px] text-neutral-400 truncate">
                {username ? `@${username.replace(/^@/, '')} • ` : ''}100 coins = ₹1.00
              </p>
            </div>
          </div>
          <button
            type="button"
            id="close-coin-history-modal-btn"
            onClick={onClose}
            aria-label="Close coin history"
            className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Balance & Milestone Card */}
          <div className="rounded-2xl bg-gradient-to-br from-neutral-900 via-neutral-900 to-amber-950/40 border border-amber-500/35 p-4 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300/80">
                  Total Coins
                </p>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span
                    id="coin-history-total-coins"
                    className="text-3xl font-extrabold text-amber-300 tabular-nums tracking-tight"
                  >
                    {totalCoins.toLocaleString('en-IN')}
                  </span>
                  <span className="text-xs font-semibold text-amber-400/80">coins</span>
                </div>
              </div>

              <div className="text-right rounded-xl bg-black/45 border border-amber-500/25 px-3 py-2 shrink-0">
                <p className="text-[10px] font-medium uppercase tracking-wider text-neutral-400">
                  Equivalent Value
                </p>
                <p
                  id="coin-history-total-rupees"
                  className="text-lg font-bold text-white tabular-nums flex items-center justify-end gap-0.5 mt-0.5"
                >
                  <IndianRupee className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{equivalentRupees.toFixed(2)}</span>
                </p>
              </div>
            </div>

            {/* ₹100 Milestone Progress (10,000 coins) */}
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-neutral-200">
                  <Trophy className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ₹100 Milestone
                </span>
                <span className="text-amber-300 font-bold tabular-nums">
                  {milestonePct.toFixed(milestonePct > 0 && milestonePct < 10 ? 1 : 0)}%
                </span>
              </div>

              <div className="h-2.5 w-full rounded-full bg-neutral-800 overflow-hidden border border-white/5">
                <div
                  id="coin-history-milestone-bar"
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-300 transition-all duration-500"
                  style={{ width: `${milestonePct}%` }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-400 tabular-nums">
                <span>
                  {totalCoins.toLocaleString('en-IN')} / {MILESTONE_COINS.toLocaleString('en-IN')} coins
                </span>
                <span className={isMilestoneReached ? 'text-emerald-400 font-semibold' : ''}>
                  {isMilestoneReached
                    ? '₹100 milestone reached!'
                    : `${coinsRemaining.toLocaleString('en-IN')} coins to ₹100`}
                </span>
              </div>
            </div>
          </div>

          {/* Video / Reel-wise Breakdown */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-300">
                Video / Reel Breakdown
              </h3>
              <span className="text-[11px] text-neutral-500 tabular-nums">
                {breakdownRows.length} {breakdownRows.length === 1 ? 'item' : 'items'}
              </span>
            </div>

            {breakdownRows.length === 0 ? (
              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 px-4 py-8 text-center">
                <div className="w-11 h-11 rounded-full bg-neutral-800 flex items-center justify-center mx-auto mb-2.5 text-amber-400/80">
                  <Film className="w-5 h-5" />
                </div>
                <p className="text-sm font-semibold text-neutral-200">
                  No video or reel coins yet
                </p>
                <p className="text-xs text-neutral-500 mt-1 max-w-[260px] mx-auto">
                  Upload reels or videos to track how many coins each one earns here.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {breakdownRows.map((row) => {
                  const rowRupees = (row.coins / COINS_PER_RUPEE).toFixed(2);
                  const clickable = Boolean(row.post && onSelectPost);

                  const content = (
                    <>
                      {/* Thumbnail / Type Icon */}
                      <div className="w-12 h-12 rounded-xl overflow-hidden bg-neutral-800 border border-white/10 shrink-0 flex items-center justify-center relative">
                        {row.thumbnailUrl ? (
                          <img
                            src={row.thumbnailUrl}
                            alt={row.title}
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                        ) : row.kind === 'reel' ? (
                          <Clapperboard className="w-5 h-5 text-amber-400/80" />
                        ) : row.kind === 'video' ? (
                          <Film className="w-5 h-5 text-sky-400/80" />
                        ) : (
                          <Sparkles className="w-5 h-5 text-amber-400/80" />
                        )}
                      </div>

                      {/* Title & Meta */}
                      <div className="min-w-0 flex-1 text-left">
                        <p className="text-xs sm:text-sm font-semibold text-neutral-100 truncate">
                          {row.title}
                        </p>
                        <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                          {row.subtitle}
                        </p>
                      </div>

                      {/* Coins & Rupees */}
                      <div className="text-right shrink-0 pl-1">
                        <p
                          className={`text-xs sm:text-sm font-bold tabular-nums flex items-center justify-end gap-1 ${
                            row.coins > 0 ? 'text-amber-300' : 'text-neutral-500'
                          }`}
                        >
                          <Coins className={`w-3.5 h-3.5 shrink-0 ${row.coins > 0 ? 'text-amber-400' : 'text-neutral-600'}`} />
                          <span>{row.coins > 0 ? `+${row.coins.toLocaleString('en-IN')}c` : '0c'}</span>
                        </p>
                        <p className="text-[10px] text-neutral-500 tabular-nums mt-0.5">
                          ₹{rowRupees}
                        </p>
                      </div>
                    </>
                  );

                  if (clickable && row.post) {
                    return (
                      <button
                        key={row.key}
                        type="button"
                        onClick={() => onSelectPost?.(row.post!)}
                        className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-neutral-900/75 hover:bg-neutral-800/90 border border-neutral-800/90 transition cursor-pointer active:scale-[0.99]"
                      >
                        {content}
                      </button>
                    );
                  }

                  return (
                    <div
                      key={row.key}
                      className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-neutral-900/60 border border-neutral-800/80"
                    >
                      {content}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer Action */}
        {(onOpenEarnTab || isMilestoneReached) && (
          <div className="px-4 py-3 border-t border-neutral-800/90 bg-neutral-950 space-y-2">
            {claimFeedback && (
              <p
                className={`text-[11px] font-medium text-center ${
                  claimFeedback.type === 'success' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {claimFeedback.text}
              </p>
            )}
            {isMilestoneReached ? (
              <button
                type="button"
                id="coin-history-claim-blue-tick-btn"
                disabled={isClaimingBlueTick}
                onClick={async () => {
                  if (isClaimingBlueTick) return;
                  setIsClaimingBlueTick(true);
                  setClaimFeedback(null);
                  const res = await claimBlueTickWithMonetizationHook(uid, totalCoins);
                  setIsClaimingBlueTick(false);
                  if (!res.success) {
                    setClaimFeedback({
                      type: 'error',
                      text: res.error || 'Could not submit Blue Tick claim.',
                    });
                    return;
                  }
                  setClaimFeedback({
                    type: 'success',
                    text: res.persistedRemote
                      ? 'Status updated to In Review. Opening Earn Studio...'
                      : 'Review queued locally. Opening Earn Studio...',
                  });
                  if (onClaimBlueTick) {
                    onClaimBlueTick({ persistedRemote: res.persistedRemote });
                  } else {
                    onOpenEarnTab?.();
                  }
                }}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-cyan-400 to-amber-400 hover:brightness-110 text-neutral-950 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition active:scale-[0.98] cursor-pointer disabled:opacity-60"
              >
                {isClaimingBlueTick ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Submitting Review...</span>
                  </>
                ) : (
                  <>
                    <BadgeCheck className="w-4 h-4" />
                    <span>Open Monetization &amp; Claim Blue Tick</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            ) : (
              onOpenEarnTab && (
                <button
                  type="button"
                  id="coin-history-open-earn-btn"
                  onClick={onOpenEarnTab}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-neutral-950 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition active:scale-[0.98] cursor-pointer"
                >
                  <span>Open Earn / Creator Studio</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
};
