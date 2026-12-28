import React, { useState, useEffect, useMemo } from 'react';
import {
  TrendingUp,
  CheckCircle2,
  Lock,
  Wallet,
  Gift,
  Clock,
  ShieldCheck,
  AlertCircle,
  Users,
  Eye,
  Building2,
  Smartphone,
  FileCheck2,
  Loader2,
  BadgeCheck,
  FlaskConical,
  Info,
  BarChart3,
} from 'lucide-react';
import { User } from '../types';
import {
  MONETIZATION_POLICY,
  CreatorMonetizationRecord,
  MonetizationStatus,
  PayoutMethodType,
  createEmptyMonetizationRecord,
  evaluateCreatorEligibility,
  formatCompactNumber,
  getLocalMonetizationTelemetry,
  maskBankAccount,
  maskTaxId,
  maskUpiId,
  validateBankAccount,
  validateOptionalPanTaxId,
  validateUpiId,
} from '../services/monetizationService';
import {
  auth,
  fetchCreatorMonetization,
  saveCreatorPayoutDetails,
  submitMonetizationApplication,
} from '../services/supabaseService';

interface TipTransaction {
  id: string;
  from: string;
  avatar: string;
  amount: number;
  app: string;
  note: string;
  date: string;
  type: 'credit' | 'payout';
}

interface CreatorMonetizationViewProps {
  currentUser?: User;
  user?: User;
  onClose?: () => void;
  onShowToast?: (message: string) => void;
}

const IS_DEV_MODE = Boolean(import.meta.env.DEV);

export const CreatorMonetizationView: React.FC<CreatorMonetizationViewProps> = ({
  currentUser: initialCurrentUser,
  user: initialUser,
  onShowToast,
}) => {
  const currentUser: User = initialCurrentUser || initialUser || {
    id: 'user-me',
    username: 'creator',
    name: 'Creator',
    avatar: '',
    bio: '',
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
    watchHours: 0,
  };

  const [record, setRecord] = useState<CreatorMonetizationRecord>(() =>
    createEmptyMonetizationRecord(currentUser.id)
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isApplying, setIsApplying] = useState(false);
  const [isSavingPayout, setIsSavingPayout] = useState(false);
  const [tableAvailable, setTableAvailable] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  // Dev-only preview mode (completely disabled & hidden in production builds)
  const [devPreviewEnabled, setDevPreviewEnabled] = useState(false);
  const [devPreviewStatus, setDevPreviewStatus] = useState<MonetizationStatus>('active');

  // Payout form state (raw inputs stay strictly in component memory and are masked before saving)
  const [methodType, setMethodType] = useState<PayoutMethodType>('upi');
  const [upiInput, setUpiInput] = useState('');
  const [bankHolderName, setBankHolderName] = useState('');
  const [bankAccountNo, setBankAccountNo] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [panTaxInput, setPanTaxInput] = useState('');
  const [payoutError, setPayoutError] = useState<string | null>(null);

  // Recent Shagun/Tips ledger (read-only display cache)
  const [transactions] = useState<TipTransaction[]>(() => {
    try {
      const saved = localStorage.getItem(`ig_creator_txs_${currentUser.id}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [blueTickRequested, setBlueTickRequested] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(`jhalak_blue_tick_claim_${currentUser.id}`);
      return Boolean(raw);
    } catch {
      return false;
    }
  });

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    try {
      setBlueTickRequested(Boolean(localStorage.getItem(`jhalak_blue_tick_claim_${currentUser.id}`)));
    } catch {
      setBlueTickRequested(false);
    }

    fetchCreatorMonetization(currentUser.id)
      .then(({ record: fetched, tableAvailable: exists, syncError: errMsg }) => {
        if (!active) return;
        setRecord(fetched);
        setTableAvailable(exists);
        setSyncError(errMsg || null);
        if (fetched.payoutMethodType) {
          setMethodType(fetched.payoutMethodType);
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    const handleMonetizationUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ userId?: string; status?: MonetizationStatus; blueTickRequested?: boolean }>).detail;
      if (detail?.userId && detail.userId !== currentUser.id) return;
      if (detail?.status) {
        setRecord((prev) => ({
          ...prev,
          status: detail.status!,
          appliedAt: prev.appliedAt || new Date().toISOString(),
        }));
      }
      if (detail?.blueTickRequested) {
        setBlueTickRequested(true);
        setStatusMessage({
          type: 'success',
          text: 'Blue Tick & Monetization review request submitted! Status: In Review.',
        });
      }
    };
    window.addEventListener('jhalak:monetization-updated', handleMonetizationUpdated);

    return () => {
      active = false;
      window.removeEventListener('jhalak:monetization-updated', handleMonetizationUpdated);
    };
  }, [currentUser.id]);

  // Combine remote authoritative values with local preview telemetry (display only)
  const localTelemetry = useMemo(
    () => getLocalMonetizationTelemetry(currentUser.id),
    [currentUser.id]
  );

  const authUser = auth.currentUser;
  const googleVerified = Boolean(
    authUser?.uid || (currentUser.email && currentUser.email.includes('@'))
  );
  const twoStepOrEmailVerified = Boolean(
    currentUser.email && currentUser.email.includes('@')
  );

  const effectiveStatus: MonetizationStatus =
    IS_DEV_MODE && devPreviewEnabled ? devPreviewStatus : record.status;

  const eligibility = useMemo(() => {
    const followersBase =
      IS_DEV_MODE && devPreviewEnabled
        ? Math.max(currentUser.followersCount || 0, MONETIZATION_POLICY.TARGET_FOLLOWERS + 240)
        : currentUser.followersCount || 0;
    const watchSecondsBase =
      IS_DEV_MODE && devPreviewEnabled
        ? Math.max(record.watchSeconds, MONETIZATION_POLICY.TARGET_WATCH_HOURS * 3600 + 54000)
        : Math.max(record.watchSeconds, localTelemetry.watchSeconds);
    const shortsViewsBase =
      IS_DEV_MODE && devPreviewEnabled
        ? Math.max(record.shortsViews, 2_450_000)
        : Math.max(record.shortsViews, localTelemetry.shortsViews);

    return evaluateCreatorEligibility({
      followers: followersBase,
      watchSeconds: watchSecondsBase,
      shortsViews: shortsViewsBase,
      strikes: IS_DEV_MODE && devPreviewEnabled ? 0 : record.strikes,
      googleVerified: IS_DEV_MODE && devPreviewEnabled ? true : googleVerified,
      twoStepOrEmailVerified: IS_DEV_MODE && devPreviewEnabled ? true : twoStepOrEmailVerified,
      legacyWatchHoursFallback: currentUser.watchHours || 0,
    });
  }, [
    currentUser.followersCount,
    currentUser.watchHours,
    devPreviewEnabled,
    googleVerified,
    localTelemetry.shortsViews,
    localTelemetry.watchSeconds,
    record.shortsViews,
    record.strikes,
    record.watchSeconds,
    twoStepOrEmailVerified,
  ]);

  // Revenue analytics (server-authoritative when verified, preview estimate only in dev toggle)
  const revenueWatch =
    IS_DEV_MODE && devPreviewEnabled && record.estimatedRevenueWatch === 0
      ? 3420
      : record.estimatedRevenueWatch;
  const revenueShorts =
    IS_DEV_MODE && devPreviewEnabled && record.estimatedRevenueShorts === 0
      ? 1185
      : record.estimatedRevenueShorts;
  const revenueTips =
    record.estimatedRevenueTips > 0
      ? record.estimatedRevenueTips
      : transactions
          .filter((tx) => tx.type === 'credit')
          .reduce((acc, tx) => acc + (Number(tx.amount) || 0), 0);
  const totalEstimatedRevenue =
    record.estimatedRevenue > 0
      ? record.estimatedRevenue
      : revenueWatch + revenueShorts + revenueTips;

  const notify = (type: 'success' | 'error' | 'info', text: string) => {
    setStatusMessage({ type, text });
    onShowToast?.(text);
  };

  const handleApplyForMonetization = async () => {
    if (!eligibility.allCriteriaMet || effectiveStatus !== 'not_eligible' || isApplying) return;

    if (IS_DEV_MODE && devPreviewEnabled) {
      setDevPreviewStatus('in_review');
      notify('info', 'Dev preview: Application status set to "In Review".');
      return;
    }

    setIsApplying(true);
    setStatusMessage(null);
    const res = await submitMonetizationApplication(currentUser.id);
    setIsApplying(false);

    if (!res.success) {
      notify('error', res.error || 'Could not submit application.');
      return;
    }

    setRecord((prev) => ({
      ...prev,
      status: 'in_review',
      appliedAt: new Date().toISOString(),
    }));
    notify(
      'success',
      res.persistedRemote
        ? 'Application submitted! Status: In Review (server verification pending).'
        : 'Application recorded locally. Run supabase/schema.sql to sync remotely.'
    );
  };

  const handleSavePayoutDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayoutError(null);
    setStatusMessage(null);

    const taxErr = validateOptionalPanTaxId(panTaxInput);
    if (taxErr) {
      setPayoutError(taxErr);
      return;
    }

    let maskedMethod = '';
    if (methodType === 'upi') {
      const upiErr = validateUpiId(upiInput);
      if (upiErr) {
        setPayoutError(upiErr);
        return;
      }
      maskedMethod = maskUpiId(upiInput);
    } else {
      const bankErr = validateBankAccount(bankAccountNo, bankIfsc, bankHolderName);
      if (bankErr) {
        setPayoutError(bankErr);
        return;
      }
      maskedMethod = maskBankAccount(bankAccountNo, bankIfsc);
    }

    const maskedTax = maskTaxId(panTaxInput);

    setIsSavingPayout(true);
    const res = await saveCreatorPayoutDetails(currentUser.id, {
      payoutMethodType: methodType,
      payoutMethodMasked: maskedMethod,
      taxIdMasked: maskedTax,
    });
    setIsSavingPayout(false);

    if (!res.success) {
      setPayoutError(res.error || 'Could not save payout method.');
      return;
    }

    setRecord((prev) => ({
      ...prev,
      payoutMethodType: methodType,
      payoutMethodMasked: maskedMethod,
      taxIdMasked: maskedTax,
    }));

    // Clear raw sensitive inputs from component memory immediately after masking
    setUpiInput('');
    setBankAccountNo('');
    setBankIfsc('');
    setBankHolderName('');
    setPanTaxInput('');

    notify(
      'success',
      `Masked payout method saved (${maskedMethod}). Actual payouts require backend verification.`
    );
  };

  const statusMeta: Record<
    MonetizationStatus,
    { label: string; badgeClass: string; desc: string }
  > = {
    not_eligible: {
      label: 'Not Eligible',
      badgeClass:
        'bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700',
      desc: 'Meet followers + watch hours (or Reels views) and account checks to apply.',
    },
    in_review: {
      label: 'In Review',
      badgeClass:
        'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40',
      desc: 'Your channel application is waiting for server-side review & verification.',
    },
    active: {
      label: 'Active',
      badgeClass:
        'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
      desc: 'Monetization is active across eligible Long Videos, Reels, and Shagun tips.',
    },
  };

  const activeBadge = statusMeta[effectiveStatus];

  return (
    <div id="creator-monetization-view" className="space-y-4 pb-6">
      {/* Studio Header Card */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-neutral-900 via-neutral-900 to-emerald-950 p-4 sm:p-5 text-white shadow-xl border border-emerald-500/25">
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight">Creator Studio • Earn</h2>
              <p className="text-[11px] text-neutral-300">{activeBadge.desc}</p>
            </div>
          </div>

          <span
            id="monetization-status-badge"
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${activeBadge.badgeClass}`}
          >
            {activeBadge.label}
          </span>
        </div>

        {/* Dev-only Preview Toggle (stripped in production builds) */}
        {IS_DEV_MODE && (
          <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <label className="inline-flex items-center gap-1.5 text-amber-300 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={devPreviewEnabled}
                onChange={(e) => setDevPreviewEnabled(e.target.checked)}
                className="accent-amber-400"
              />
              <FlaskConical className="w-3.5 h-3.5" />
              <span>Dev Preview Mode (not saved as proof)</span>
            </label>
            {devPreviewEnabled && (
              <div className="flex items-center gap-1">
                {(['not_eligible', 'in_review', 'active'] as MonetizationStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setDevPreviewStatus(st)}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                      devPreviewStatus === st
                        ? 'bg-amber-400 text-black border-amber-300'
                        : 'bg-white/10 text-white/80 border-white/15'
                    }`}
                  >
                    {statusMeta[st].label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Inline Status Banner */}
      {statusMessage && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
            statusMessage.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : statusMessage.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
              : 'bg-sky-500/10 border-sky-500/30 text-sky-700 dark:text-sky-300'
          }`}
        >
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{statusMessage.text}</span>
        </div>
      )}

      {syncError && !isLoading && (
        <div
          id="monetization-sync-error-banner"
          className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-[11px] flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{syncError}</span>
        </div>
      )}

      {blueTickRequested && (
        <div
          id="blue-tick-review-banner"
          className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-700 dark:text-sky-300 text-xs flex items-start gap-2"
        >
          <BadgeCheck className="w-4 h-4 shrink-0 mt-0.5 text-sky-500" />
          <span>
            Blue Tick claim submitted via ₹100 coin milestone. Status:{' '}
            <strong>{effectiveStatus === 'active' ? 'Approved' : 'In Review'}</strong>.
          </span>
        </div>
      )}

      {!tableAvailable && !syncError && !isLoading && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[11px] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Supabase <code>creator_monetization</code> table abhi available nahi hai. Production
            sync ke liye <code>supabase/schema.sql</code> run karein.
          </span>
        </div>
      )}

      {/* 1. REVENUE ANALYTICS CARD */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3 shadow-xs">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4 text-emerald-500" />
            Estimated Earnings
          </h3>
          <span className="text-[10px] font-semibold text-neutral-500">
            {record.verifiedByServer ? 'Server Verified' : 'Estimate Only'}
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-2 pb-2 border-b border-neutral-100 dark:border-neutral-800">
          <div className="text-3xl font-black text-neutral-900 dark:text-white tracking-tight">
            ₹{totalEstimatedRevenue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            <span className="px-2 py-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 font-semibold text-neutral-700 dark:text-neutral-300">
              RPM ₹{record.rpmEstimate}
            </span>
            <span className="px-2 py-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 font-semibold text-neutral-700 dark:text-neutral-300">
              CPM ₹{record.cpmEstimate}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200/70 dark:border-neutral-800">
            <span className="text-[10px] text-neutral-500 block">Watch-page Ads</span>
            <span className="text-sm font-bold text-neutral-900 dark:text-white">
              ₹{revenueWatch.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200/70 dark:border-neutral-800">
            <span className="text-[10px] text-neutral-500 block">Reels Feed Ads</span>
            <span className="text-sm font-bold text-neutral-900 dark:text-white">
              ₹{revenueShorts.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200/70 dark:border-neutral-800">
            <span className="text-[10px] text-neutral-500 block">Tips & Gifts</span>
            <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
              ₹{revenueTips.toLocaleString('en-IN')}
            </span>
          </div>
        </div>

        <p className="text-[10px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
          Note: Client-side numbers sirf estimates hain. Final earnings aur payout eligibility backend
          / Edge Function verification ke baad hi confirm hoti hai.
        </p>
      </div>

      {/* 2. ELIGIBILITY PROGRESS BARS */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3.5 shadow-xs">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-sky-500" />
              Eligibility Requirements
            </h3>
            <p className="text-[11px] text-neutral-500">
              {MONETIZATION_POLICY.TARGET_FOLLOWERS.toLocaleString()} followers +{' '}
              {MONETIZATION_POLICY.TARGET_WATCH_HOURS.toLocaleString()} watch hrs OR{' '}
              {formatCompactNumber(MONETIZATION_POLICY.TARGET_SHORTS_VIEWS)} Reels views
            </p>
          </div>
          {isLoading && <Loader2 className="w-4 h-4 animate-spin text-neutral-400" />}
        </div>

        {/* Followers */}
        <div id="monetization-followers-card" className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-1.5 text-neutral-800 dark:text-neutral-200">
              <Users className="w-3.5 h-3.5 text-sky-500" />
              Followers / Subscribers
            </span>
            <span className="font-mono text-neutral-900 dark:text-white">
              {eligibility.followers.toLocaleString()} / {eligibility.targetFollowers.toLocaleString()}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
            <div
              className={`h-2 rounded-full transition-all duration-500 ${
                eligibility.followersMet ? 'bg-emerald-500' : 'bg-gradient-to-r from-sky-500 to-indigo-500'
              }`}
              style={{ width: `${eligibility.followersPct}%` }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-neutral-500">
            <span>
              {eligibility.followersMet
                ? 'Target completed'
                : `${eligibility.followersRemaining.toLocaleString()} more followers needed`}
            </span>
            <span className="font-bold">{eligibility.followersPct}%</span>
          </div>
        </div>

        {/* Watch Hours (Last 365 days) */}
        <div id="monetization-watch-hours-card" className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-1.5 text-neutral-800 dark:text-neutral-200">
              <Clock className="w-3.5 h-3.5 text-amber-500" />
              Public Long Watch Hours ({MONETIZATION_POLICY.TARGET_WATCH_HOURS_WINDOW_DAYS}d)
            </span>
            <span className="font-mono text-neutral-900 dark:text-white">
              {eligibility.watchHours.toLocaleString()} / {eligibility.targetWatchHours.toLocaleString()} hrs
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
            <div
              className={`h-2 rounded-full transition-all duration-500 ${
                eligibility.watchHoursMet ? 'bg-emerald-500' : 'bg-gradient-to-r from-amber-500 to-rose-500'
              }`}
              style={{ width: `${eligibility.watchHoursPct}%` }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-neutral-500">
            <span>
              {eligibility.watchHoursMet
                ? 'Target completed'
                : `${eligibility.watchHoursRemaining.toLocaleString()} more hrs needed`}
            </span>
            <span className="font-bold">{eligibility.watchHoursPct}%</span>
          </div>
        </div>

        {/* OR Divider */}
        <div className="flex items-center gap-2">
          <div className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
          <span className="text-[10px] font-extrabold tracking-widest uppercase text-neutral-400">
            AND ONE OF — OR
          </span>
          <div className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
        </div>

        {/* Shorts / Reels Views (Last 90 days) */}
        <div id="monetization-shorts-views-card" className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-1.5 text-neutral-800 dark:text-neutral-200">
              <Eye className="w-3.5 h-3.5 text-rose-500" />
              Valid Shorts / Reels Views ({MONETIZATION_POLICY.TARGET_SHORTS_WINDOW_DAYS}d)
            </span>
            <span className="font-mono text-neutral-900 dark:text-white">
              {formatCompactNumber(eligibility.shortsViews)} /{' '}
              {formatCompactNumber(eligibility.targetShortsViews)}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
            <div
              className={`h-2 rounded-full transition-all duration-500 ${
                eligibility.shortsViewsMet ? 'bg-emerald-500' : 'bg-gradient-to-r from-rose-500 to-fuchsia-500'
              }`}
              style={{ width: `${eligibility.shortsViewsPct}%` }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-neutral-500">
            <span>
              {eligibility.shortsViewsMet
                ? 'Target completed'
                : `${formatCompactNumber(eligibility.shortsViewsRemaining)} more views needed`}
            </span>
            <span className="font-bold">{eligibility.shortsViewsPct}%</span>
          </div>
        </div>

        {/* Account Checks */}
        <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 space-y-2">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
            Account Checks
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              {
                label: 'Google Sign-In',
                ok: eligibility.googleVerified,
                icon: BadgeCheck,
                sub: eligibility.googleVerified ? 'Verified' : 'Required',
              },
              {
                label: '2-Step / Email',
                ok: eligibility.twoStepOrEmailVerified,
                icon: ShieldCheck,
                sub: eligibility.twoStepOrEmailVerified ? 'Verified' : 'Pending',
              },
              {
                label: 'UGC / Copyright Strikes',
                ok: eligibility.zeroStrikes,
                icon: FileCheck2,
                sub: `${eligibility.strikes} active`,
              },
            ].map((chk) => {
              const Icon = chk.icon;
              return (
                <div
                  key={chk.label}
                  className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                    chk.ok
                      ? 'bg-emerald-500/5 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : 'bg-neutral-50 dark:bg-neutral-800/60 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${chk.ok ? 'text-emerald-500' : 'text-amber-500'}`} />
                  <div className="min-w-0">
                    <div className="font-bold truncate">{chk.label}</div>
                    <div className="text-[10px] opacity-80">{chk.sub}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Apply CTA */}
        <button
          id="apply-monetization-btn"
          type="button"
          disabled={!eligibility.allCriteriaMet || effectiveStatus !== 'not_eligible' || isApplying}
          onClick={handleApplyForMonetization}
          className={`w-full py-3 px-4 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition ${
            effectiveStatus === 'active'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 cursor-default'
              : effectiveStatus === 'in_review'
              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40 cursor-default'
              : eligibility.allCriteriaMet
              ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md cursor-pointer active:scale-[0.99]'
              : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 border border-neutral-300 dark:border-neutral-700 cursor-not-allowed'
          }`}
        >
          {isApplying ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Submitting Application...</span>
            </>
          ) : effectiveStatus === 'active' ? (
            <>
              <CheckCircle2 className="w-4 h-4" />
              <span>Monetization Active</span>
            </>
          ) : effectiveStatus === 'in_review' ? (
            <>
              <Clock className="w-4 h-4" />
              <span>Application In Review</span>
            </>
          ) : eligibility.allCriteriaMet ? (
            <>
              <CheckCircle2 className="w-4 h-4" />
              <span>Apply for Monetization</span>
            </>
          ) : (
            <>
              <Lock className="w-4 h-4 text-amber-500" />
              <span>Apply for Monetization (Locked)</span>
            </>
          )}
        </button>
      </div>

      {/* 3. PAYOUT DETAILS FORM (Bank / UPI / Tax placeholder — masked only) */}
      <form
        onSubmit={handleSavePayoutDetails}
        className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-indigo-500" />
              Payout Details
            </h3>
            <p className="text-[11px] text-neutral-500">
              Only masked reference is saved here; real payouts run via backend provider.
            </p>
          </div>
          {record.payoutMethodMasked && (
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
              {record.payoutMethodMasked}
            </span>
          )}
        </div>

        {/* Method Toggle */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setMethodType('upi');
              setPayoutError(null);
            }}
            className={`py-2 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition cursor-pointer ${
              methodType === 'upi'
                ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-transparent'
                : 'bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>UPI</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMethodType('bank');
              setPayoutError(null);
            }}
            className={`py-2 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition cursor-pointer ${
              methodType === 'bank'
                ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-transparent'
                : 'bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Bank Account</span>
          </button>
        </div>

        {methodType === 'upi' ? (
          <div>
            <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
              UPI ID
            </label>
            <input
              type="text"
              autoComplete="off"
              value={upiInput}
              onChange={(e) => setUpiInput(e.target.value)}
              placeholder="yourname@okaxis"
              className="w-full px-3 py-2 rounded-xl text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/50 font-mono"
            />
          </div>
        ) : (
          <div className="space-y-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Account Holder Name
              </label>
              <input
                type="text"
                autoComplete="off"
                value={bankHolderName}
                onChange={(e) => setBankHolderName(e.target.value)}
                placeholder="Full legal name"
                className="w-full px-3 py-2 rounded-xl text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Account Number
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={bankAccountNo}
                  onChange={(e) => setBankAccountNo(e.target.value)}
                  placeholder="9–18 digits"
                  className="w-full px-3 py-2 rounded-xl text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/50 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  IFSC Code
                </label>
                <input
                  type="text"
                  autoComplete="off"
                  value={bankIfsc}
                  onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                  placeholder="SBIN0001234"
                  className="w-full px-3 py-2 rounded-xl text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/50 font-mono uppercase"
                />
              </div>
            </div>
          </div>
        )}

        <div>
          <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
            PAN / Tax ID (Optional placeholder)
          </label>
          <input
            type="text"
            autoComplete="off"
            value={panTaxInput}
            onChange={(e) => setPanTaxInput(e.target.value.toUpperCase())}
            placeholder="ABCDE1234F"
            className="w-full px-3 py-2 rounded-xl text-xs bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/50 font-mono uppercase"
          />
          {record.taxIdMasked && (
            <span className="text-[10px] text-neutral-500 mt-0.5 block">
              Saved masked Tax ID: {record.taxIdMasked}
            </span>
          )}
        </div>

        {payoutError && (
          <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{payoutError}</span>
          </p>
        )}

        <button
          id="save-payout-details-btn"
          type="submit"
          disabled={isSavingPayout}
          className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
        >
          {isSavingPayout ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Saving securely...</span>
            </>
          ) : (
            <>
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Save Masked Payout Method</span>
            </>
          )}
        </button>
      </form>

      {/* 4. DAY-1 SHAGUN & QR TIPS */}
      <div
        id="monetization-level-1-card"
        className="p-3.5 rounded-2xl border bg-white dark:bg-neutral-900 border-emerald-500/30 shadow-xs space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Gift className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-neutral-900 dark:text-white">
                Day-1 Shagun & QR Tips
              </h4>
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                Direct viewer support enabled
              </p>
            </div>
          </div>
          <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
            Active
          </span>
        </div>
        {transactions.length === 0 ? (
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            Abhi koi Shagun / tip transaction nahi hai. Viewers ke tips yahan show honge.
          </p>
        ) : (
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800 pt-1">
            {transactions.slice(0, 5).map((tx) => (
              <div key={tx.id} className="py-2 flex items-center justify-between text-xs">
                <span className="text-neutral-700 dark:text-neutral-300 truncate">
                  @{tx.from} • {tx.note}
                </span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  +₹{tx.amount.toLocaleString('en-IN')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
