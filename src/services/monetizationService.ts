/**
 * monetizationService.ts
 * YouTube-style Creator Monetization (Earn / Studio) policy config,
 * eligibility checks, masking/validation helpers, and local telemetry cache.
 *
 * IMPORTANT SECURITY NOTE:
 * Client-side values are for UI progress display & estimates only — NEVER treat
 * them as authoritative payout proof. Actual eligibility approval, revenue
 * ledger computation, strike enforcement, and bank/UPI payouts must be verified
 * by a trusted backend / Supabase Edge Function using service_role credentials.
 */

export type MonetizationStatus = 'not_eligible' | 'in_review' | 'active';
export type PayoutMethodType = 'upi' | 'bank';

export const MONETIZATION_POLICY = {
  // Configurable YouTube-style thresholds
  TARGET_FOLLOWERS: 1000,
  TARGET_WATCH_HOURS: 4000, // Public Long Video watch hours in last 365 days
  TARGET_WATCH_HOURS_WINDOW_DAYS: 365,
  TARGET_SHORTS_VIEWS: 10_000_000, // Valid Shorts/Reels views in last 90 days
  TARGET_SHORTS_WINDOW_DAYS: 90,

  // Estimated RPM/CPM defaults (INR per 1,000 monetized views/impressions — display only)
  DEFAULT_WATCH_RPM_INR: 48,
  DEFAULT_WATCH_CPM_INR: 95,
  DEFAULT_SHORTS_RPM_INR: 6,
  DEFAULT_SHORTS_CPM_INR: 18,

  // Upload quota metadata (kept for backwards compatibility)
  MAX_DAILY_REELS: 3,
  MAX_DAILY_PHOTOS: 3,
  WINDOW_MS: 24 * 60 * 60 * 1000,
} as const;

export interface CreatorMonetizationRecord {
  userId: string;
  status: MonetizationStatus;
  watchSeconds: number;
  shortsViews: number;
  estimatedRevenue: number;
  estimatedRevenueWatch: number;
  estimatedRevenueShorts: number;
  estimatedRevenueTips: number;
  rpmEstimate: number;
  cpmEstimate: number;
  payoutMethodType: PayoutMethodType | null;
  payoutMethodMasked: string;
  taxIdMasked: string;
  strikes: number;
  verifiedByServer: boolean;
  appliedAt: string | null;
  updatedAt: string | null;
}

export interface CreatorEligibilitySummary {
  followers: number;
  targetFollowers: number;
  followersPct: number;
  followersRemaining: number;
  followersMet: boolean;

  watchHours: number;
  targetWatchHours: number;
  watchHoursPct: number;
  watchHoursRemaining: number;
  watchHoursMet: boolean;

  shortsViews: number;
  targetShortsViews: number;
  shortsViewsPct: number;
  shortsViewsRemaining: number;
  shortsViewsMet: boolean;

  watchOrShortsMet: boolean;

  googleVerified: boolean;
  twoStepOrEmailVerified: boolean;
  zeroStrikes: boolean;
  strikes: number;

  allCriteriaMet: boolean;
}

interface DailyUploadsRecord {
  photos: number[];
  reels: number[];
}

const DAILY_UPLOADS_KEY_PREFIX = 'jhalak_daily_uploads_v2_';
const CREATOR_STATS_KEY_PREFIX = 'jhalak_creator_stats_v2_';
const MONETIZATION_TELEMETRY_PREFIX = 'jhalak_monetization_telemetry_v1_';

export function formatCompactNumber(num: number): string {
  const safe = Math.max(0, Number.isFinite(num) ? num : 0);
  if (safe >= 1_000_000) {
    const val = safe / 1_000_000;
    return `${val % 1 === 0 ? val.toFixed(0) : val.toFixed(2).replace(/0$/, '')}M`;
  }
  if (safe >= 1_000) {
    const val = safe / 1_000;
    return `${val % 1 === 0 ? val.toFixed(0) : val.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return Math.round(safe).toLocaleString('en-IN');
}

export function createEmptyMonetizationRecord(userId: string): CreatorMonetizationRecord {
  return {
    userId,
    status: 'not_eligible',
    watchSeconds: 0,
    shortsViews: 0,
    estimatedRevenue: 0,
    estimatedRevenueWatch: 0,
    estimatedRevenueShorts: 0,
    estimatedRevenueTips: 0,
    rpmEstimate: MONETIZATION_POLICY.DEFAULT_WATCH_RPM_INR,
    cpmEstimate: MONETIZATION_POLICY.DEFAULT_WATCH_CPM_INR,
    payoutMethodType: null,
    payoutMethodMasked: '',
    taxIdMasked: '',
    strikes: 0,
    verifiedByServer: false,
    appliedAt: null,
    updatedAt: null,
  };
}

export function evaluateCreatorEligibility(params: {
  followers: number;
  watchSeconds: number;
  shortsViews: number;
  strikes: number;
  googleVerified: boolean;
  twoStepOrEmailVerified: boolean;
  legacyWatchHoursFallback?: number;
}): CreatorEligibilitySummary {
  const targetFollowers = MONETIZATION_POLICY.TARGET_FOLLOWERS;
  const targetWatchHours = MONETIZATION_POLICY.TARGET_WATCH_HOURS;
  const targetShortsViews = MONETIZATION_POLICY.TARGET_SHORTS_VIEWS;

  const followers = Math.max(0, Math.floor(params.followers || 0));
  const derivedHours =
    params.watchSeconds > 0
      ? Number((params.watchSeconds / 3600).toFixed(1))
      : Math.max(0, params.legacyWatchHoursFallback || 0);
  const shortsViews = Math.max(0, Math.floor(params.shortsViews || 0));
  const strikes = Math.max(0, Math.floor(params.strikes || 0));

  const followersPct = Math.min(100, Math.round((followers / targetFollowers) * 100));
  const watchHoursPct = Math.min(100, Math.round((derivedHours / targetWatchHours) * 100));
  const shortsViewsPct = Math.min(100, Math.round((shortsViews / targetShortsViews) * 100));

  const followersRemaining = Math.max(0, targetFollowers - followers);
  const watchHoursRemaining = Math.max(0, Number((targetWatchHours - derivedHours).toFixed(1)));
  const shortsViewsRemaining = Math.max(0, targetShortsViews - shortsViews);

  const followersMet = followers >= targetFollowers;
  const watchHoursMet = derivedHours >= targetWatchHours;
  const shortsViewsMet = shortsViews >= targetShortsViews;
  const watchOrShortsMet = watchHoursMet || shortsViewsMet;
  const zeroStrikes = strikes === 0;

  const allCriteriaMet =
    followersMet &&
    watchOrShortsMet &&
    params.googleVerified &&
    params.twoStepOrEmailVerified &&
    zeroStrikes;

  return {
    followers,
    targetFollowers,
    followersPct,
    followersRemaining,
    followersMet,
    watchHours: derivedHours,
    targetWatchHours,
    watchHoursPct,
    watchHoursRemaining,
    watchHoursMet,
    shortsViews,
    targetShortsViews,
    shortsViewsPct,
    shortsViewsRemaining,
    shortsViewsMet,
    watchOrShortsMet,
    googleVerified: params.googleVerified,
    twoStepOrEmailVerified: params.twoStepOrEmailVerified,
    zeroStrikes,
    strikes,
    allCriteriaMet,
  };
}

/**
 * Payout validation & masking helpers — raw bank/PAN values are NEVER stored in client storage or DB.
 */
export function validateUpiId(raw: string): string | null {
  const val = raw.trim();
  if (!val) return 'UPI ID daalna zaroori hai (e.g. name@oksbi).';
  if (!/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/.test(val)) {
    return 'Valid UPI ID format enter karein (e.g. username@okaxis).';
  }
  return null;
}

export function validateBankAccount(accountNumber: string, ifsc: string, holderName: string): string | null {
  if (!holderName.trim() || holderName.trim().length < 2) {
    return 'Account holder ka poora naam enter karein.';
  }
  const acctDigits = accountNumber.replace(/\s+/g, '');
  if (!/^\d{9,18}$/.test(acctDigits)) {
    return 'Valid bank account number enter karein (9–18 digits).';
  }
  const cleanIfsc = ifsc.trim().toUpperCase();
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
    return 'Valid 11-character IFSC code enter karein (e.g. SBIN0001234).';
  }
  return null;
}

export function validateOptionalPanTaxId(raw: string): string | null {
  const val = raw.trim().toUpperCase();
  if (!val) return null;
  if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(val)) {
    return 'PAN / Tax ID format galat hai (e.g. ABCDE1234F).';
  }
  return null;
}

export function maskUpiId(raw: string): string {
  const [userPart, bankPart] = raw.trim().split('@');
  if (!userPart || !bankPart) return '••••@upi';
  const visible = userPart.slice(0, 2);
  return `${visible}${'•'.repeat(Math.max(2, Math.min(6, userPart.length - 2)))}@${bankPart}`;
}

export function maskBankAccount(accountNumber: string, ifsc: string): string {
  const digits = accountNumber.replace(/\D/g, '');
  const last4 = digits.slice(-4).padStart(4, '•');
  const bankPrefix = ifsc.trim().toUpperCase().slice(0, 4) || 'BANK';
  return `${bankPrefix} •••• ${last4}`;
}

export function maskTaxId(raw: string): string {
  const val = raw.trim().toUpperCase();
  if (!val) return '';
  if (val.length < 6) return '••••••';
  return `${val.slice(0, 2)}••••${val.slice(-2)}`;
}

/**
 * Local telemetry accumulation for Long Video watch seconds (display cache only —
 * server/Edge Function should verify valid watch heartbeats before payout).
 */
export function recordLocalLongWatchSeconds(userId: string, seconds: number): void {
  if (!userId || !Number.isFinite(seconds) || seconds <= 0) return;
  const key = `${MONETIZATION_TELEMETRY_PREFIX}${userId.trim().toLowerCase()}`;
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : { watchSeconds: 0, shortsViews: 0 };
    parsed.watchSeconds = Math.max(0, Number(parsed.watchSeconds || 0) + Math.min(seconds, 600));
    localStorage.setItem(key, JSON.stringify(parsed));
  } catch {
    // ignore storage errors
  }
}

export function getLocalMonetizationTelemetry(userId: string): {
  watchSeconds: number;
  shortsViews: number;
} {
  if (!userId) return { watchSeconds: 0, shortsViews: 0 };
  const key = `${MONETIZATION_TELEMETRY_PREFIX}${userId.trim().toLowerCase()}`;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { watchSeconds: 0, shortsViews: 0 };
    const parsed = JSON.parse(raw);
    return {
      watchSeconds: Math.max(0, Number(parsed.watchSeconds || 0)),
      shortsViews: Math.max(0, Number(parsed.shortsViews || 0)),
    };
  } catch {
    return { watchSeconds: 0, shortsViews: 0 };
  }
}

/**
 * Get active uploads within the last 24 hours for a user
 */
export function getDailyUploads(userId: string): DailyUploadsRecord {
  const normalizedId = (userId || 'user-default').trim().toLowerCase();
  const key = `${DAILY_UPLOADS_KEY_PREFIX}${normalizedId}`;
  const now = Date.now();
  const windowStart = now - MONETIZATION_POLICY.WINDOW_MS;

  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { photos: [], reels: [] };
    const parsed: DailyUploadsRecord = JSON.parse(raw);
    const validPhotos = (parsed.photos || []).filter((ts) => ts > windowStart);
    const validReels = (parsed.reels || []).filter((ts) => ts > windowStart);

    if (validPhotos.length !== (parsed.photos || []).length || validReels.length !== (parsed.reels || []).length) {
      localStorage.setItem(key, JSON.stringify({ photos: validPhotos, reels: validReels }));
    }

    return { photos: validPhotos, reels: validReels };
  } catch {
    return { photos: [], reels: [] };
  }
}

export function checkDailyLimit(
  _userId: string,
  _type: 'photo' | 'reel'
): {
  allowed: boolean;
  currentCount: number;
  max: number;
  remaining: number;
  resetInMs: number;
} {
  return {
    allowed: true,
    currentCount: 0,
    max: Infinity,
    remaining: Infinity,
    resetInMs: 0,
  };
}

export function recordDailyUpload(userId: string, type: 'photo' | 'reel'): void {
  const normalizedId = (userId || 'user-default').trim().toLowerCase();
  const key = `${DAILY_UPLOADS_KEY_PREFIX}${normalizedId}`;
  const uploads = getDailyUploads(userId);
  const now = Date.now();

  if (type === 'photo') {
    uploads.photos.push(now);
  } else {
    uploads.reels.push(now);
  }

  try {
    localStorage.setItem(key, JSON.stringify(uploads));
  } catch {
    // silently handled
  }
}

export function formatRemainingTime(ms: number): string {
  if (ms <= 0) return 'Available now';
  const totalMinutes = Math.ceil(ms / (60 * 1000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export interface CreatorMonetizationStats {
  followers: number;
  targetFollowers: number;
  followersPct: number;
  followersRemaining: number;
  watchHours: number;
  targetWatchHours: number;
  watchHoursPct: number;
  watchHoursRemaining: number;
  isUnlocked: boolean;
}

export function getCreatorMonetizationStats(
  userId: string,
  userFollowersCount?: number
): CreatorMonetizationStats {
  const normalizedId = (userId || 'user-default').trim().toLowerCase();
  const key = `${CREATOR_STATS_KEY_PREFIX}${normalizedId}`;

  const targetFollowers = MONETIZATION_POLICY.TARGET_FOLLOWERS;
  const targetWatchHours = MONETIZATION_POLICY.TARGET_WATCH_HOURS;

  let storedWatchHours: number | null = null;
  let customFollowers: number | null = null;

  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed.watchHours === 'number') storedWatchHours = parsed.watchHours;
      if (typeof parsed.customFollowers === 'number') customFollowers = parsed.customFollowers;
    }
  } catch {
    // fallback
  }

  const followers =
    customFollowers !== null
      ? customFollowers
      : typeof userFollowersCount === 'number'
      ? userFollowersCount
      : 0;

  const watchHours = storedWatchHours !== null ? storedWatchHours : 0;
  const followersRemaining = Math.max(0, targetFollowers - followers);
  const watchHoursRemaining = Math.max(0, targetWatchHours - watchHours);
  const followersPct = Math.min(100, Math.round((followers / targetFollowers) * 100));
  const watchHoursPct = Math.min(100, Math.round((watchHours / targetWatchHours) * 100));

  return {
    followers,
    targetFollowers,
    followersPct,
    followersRemaining,
    watchHours,
    targetWatchHours,
    watchHoursPct,
    watchHoursRemaining,
    isUnlocked: followers >= targetFollowers && watchHours >= targetWatchHours,
  };
}

export function setCreatorStats(
  userId: string,
  updates: { watchHours?: number; customFollowers?: number }
): void {
  const normalizedId = (userId || 'user-default').trim().toLowerCase();
  const key = `${CREATOR_STATS_KEY_PREFIX}${normalizedId}`;

  try {
    const existingRaw = localStorage.getItem(key);
    const current = existingRaw ? JSON.parse(existingRaw) : {};
    if (typeof updates.watchHours === 'number') current.watchHours = updates.watchHours;
    if (typeof updates.customFollowers === 'number') current.customFollowers = updates.customFollowers;
    localStorage.setItem(key, JSON.stringify(current));
  } catch {
    // silently handled
  }
}
