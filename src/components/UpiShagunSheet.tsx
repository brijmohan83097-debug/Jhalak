import React, { useState } from 'react';
import {
  Gift,
  X,
  CheckCircle2,
  Sparkles,
  ShieldCheck,
  Smartphone,
  PlayCircle,
  QrCode,
  Users,
  Copy,
  Check,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { AdMobRewardedAdModal } from './AdMobRewardedAdModal';

interface UpiShagunSheetProps {
  isOpen: boolean;
  onClose: () => void;
  creator: {
    username: string;
    name?: string;
    avatar?: string;
  };
  onTipSent?: (amount: number, app: string, note?: string) => void;
}

interface UpiApp {
  id: string;
  name: string;
  subtext: string;
  bgColor: string;
  borderColor: string;
  textColor: string;
  iconBg: string;
}

interface RecentSupporter {
  id: string;
  supporterName: string;
  amount: number;
  note?: string;
  app: string;
  createdAt: number;
  status: 'pending_webhook' | 'recorded_local' | 'verified';
}

const PRESET_AMOUNTS = [
  { amount: 21, label: 'Shubh Shagun', icon: '🙏' },
  { amount: 51, label: 'Chai Shagun', icon: '☕' },
  { amount: 101, label: 'Super Shagun', icon: '⭐' },
  { amount: 501, label: 'Grand Shagun', icon: '👑' },
];

const getSupportersStorageKey = (username: string) =>
  `jhalak_shagun_supporters_v1:${username.toLowerCase().replace(/^@/, '').trim() || 'creator'}`;

const loadRecentSupporters = (username: string): RecentSupporter[] => {
  try {
    const raw = localStorage.getItem(getSupportersStorageKey(username));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
  } catch {
    return [];
  }
};

const saveRecentSupporter = (username: string, entry: RecentSupporter): RecentSupporter[] => {
  const existing = loadRecentSupporters(username);
  const updated = [entry, ...existing].slice(0, 6);
  try {
    localStorage.setItem(getSupportersStorageKey(username), JSON.stringify(updated));
  } catch {}
  return updated;
};

/**
 * Clean backend / payment-provider webhook hook for Shagun tips.
 * TODO: Connect `VITE_SHAGUN_WEBHOOK_URL` or Supabase Edge Function `/functions/v1/shagun-tip`
 * to create Razorpay/UPI order intents and verify payment settlement via signed webhook.
 */
async function submitShagunTipHook(payload: {
  creatorUsername: string;
  amount: number;
  app: string;
  note: string;
  txnRef: string;
}): Promise<{ ok: boolean; status: 'pending_webhook' | 'recorded_local' }> {
  const webhookUrl = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_SHAGUN_WEBHOOK_URL;
  if (webhookUrl) {
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        return { ok: true, status: 'pending_webhook' };
      }
    } catch {
      // Safe fallback when webhook endpoint is unreachable
    }
  }
  return { ok: true, status: 'recorded_local' };
}

const UPI_APPS: UpiApp[] = [
  {
    id: 'gpay',
    name: 'Google Pay',
    subtext: 'Instant UPI transfer',
    bgColor: 'bg-white dark:bg-neutral-800',
    borderColor: 'border-blue-500/40 hover:border-blue-500',
    textColor: 'text-neutral-900 dark:text-white',
    iconBg: 'bg-gradient-to-tr from-blue-500 via-green-500 to-amber-500 text-white font-bold',
  },
  {
    id: 'phonepe',
    name: 'PhonePe',
    subtext: 'Fast & secure UPI',
    bgColor: 'bg-white dark:bg-neutral-800',
    borderColor: 'border-purple-500/40 hover:border-purple-500',
    textColor: 'text-neutral-900 dark:text-white',
    iconBg: 'bg-[#5f259f] text-white font-bold',
  },
  {
    id: 'paytm',
    name: 'Paytm UPI',
    subtext: 'Paytm Payments Bank',
    bgColor: 'bg-white dark:bg-neutral-800',
    borderColor: 'border-sky-500/40 hover:border-sky-500',
    textColor: 'text-neutral-900 dark:text-white',
    iconBg: 'bg-[#002e6e] text-[#00baf2] font-black',
  },
];

const SHAGUN_QUICK_NOTES = [
  'Loved your reel! ✨',
  'Keep shining! 🌟',
  'Chai on me ☕',
  'Pure talent! 🔥',
  'Namaste from a fan ❤️',
];

export const UpiShagunSheet: React.FC<UpiShagunSheetProps> = ({
  isOpen,
  onClose,
  creator,
  onTipSent,
}) => {
  const [selectedAmount, setSelectedAmount] = useState<number>(51);
  const [customAmount, setCustomAmount] = useState<string>('');
  const [isCustomMode, setIsCustomMode] = useState<boolean>(false);
  const [selectedApp, setSelectedApp] = useState<string>('gpay');
  const [note, setNote] = useState<string>('Loved your reel! ✨');
  const [paymentStage, setPaymentStage] = useState<'idle' | 'processing' | 'success'>('idle');
  const [txnRef, setTxnRef] = useState<string>('');
  const [showRewardedAd, setShowRewardedAd] = useState<boolean>(false);
  const [showQrCode, setShowQrCode] = useState<boolean>(false);
  const [copiedVpa, setCopiedVpa] = useState<boolean>(false);
  const [recentSupporters, setRecentSupporters] = useState<RecentSupporter[]>(() =>
    loadRecentSupporters(creator.username)
  );
  const [lastTipStatus, setLastTipStatus] = useState<'pending_webhook' | 'recorded_local'>('recorded_local');

  React.useEffect(() => {
    if (isOpen) {
      setRecentSupporters(loadRecentSupporters(creator.username));
    }
  }, [isOpen, creator.username]);

  const creatorVpa = `${(creator.username || 'creator').toLowerCase().replace(/[^a-z0-9._-]/g, '')}@upi`;

  if (!isOpen) return null;

  const currentAmount = isCustomMode ? Math.max(1, Number(customAmount) || 0) : selectedAmount;

  const handleRewardEarned = (_rewardText: string, amount: number) => {
    setShowRewardedAd(false);
    setSelectedAmount(amount || 10);
    setIsCustomMode(false);
    setSelectedApp('gpay');
    setNote(`Google Ad Sponsored Shagun: ₹${amount || 10} 🎁`);
    setPaymentStage('processing');
    const simulatedRef = `AD-REWARD/${Date.now().toString().slice(-8)}/${Math.floor(1000 + Math.random() * 9000)}`;
    setTxnRef(simulatedRef);
    setTimeout(() => {
      setPaymentStage('success');
      fireConfetti();
      if (onTipSent) {
        onTipSent(amount || 10, 'Google Rewarded Ad', 'Free Sponsored Shagun');
      }
    }, 900);
  };

  const fireConfetti = () => {
    try {
      // Multiple bursts for authentic celebration
      confetti({
        particleCount: 70,
        spread: 60,
        origin: { y: 0.6, x: 0.5 },
        colors: ['#f59e0b', '#ec4899', '#8b5cf6', '#10b981', '#3b82f6'],
      });

      setTimeout(() => {
        confetti({
          particleCount: 50,
          angle: 60,
          spread: 55,
          origin: { x: 0.2, y: 0.65 },
        });
        confetti({
          particleCount: 50,
          angle: 120,
          spread: 55,
          origin: { x: 0.8, y: 0.65 },
        });
      }, 200);
    } catch {
      // Fallback if canvas is constrained
    }
  };

  const handleSendTip = () => {
    if (currentAmount <= 0) return;

    setPaymentStage('processing');
    const simulatedRef = `UPI/${Date.now().toString().slice(-8)}/${Math.floor(1000 + Math.random() * 9000)}`;
    setTxnRef(simulatedRef);

    submitShagunTipHook({
      creatorUsername: creator.username,
      amount: currentAmount,
      app: selectedApp,
      note,
      txnRef: simulatedRef,
    }).then((res) => {
      setLastTipStatus(res.status);
      const entry: RecentSupporter = {
        id: simulatedRef,
        supporterName: 'You',
        amount: currentAmount,
        note: note.trim() || undefined,
        app: UPI_APPS.find((a) => a.id === selectedApp)?.name || selectedApp,
        createdAt: Date.now(),
        status: res.status,
      };
      setRecentSupporters(saveRecentSupporter(creator.username, entry));
    });

    setTimeout(() => {
      setPaymentStage('success');
      fireConfetti();
      onTipSent?.(currentAmount, selectedApp, note);
    }, 1100);
  };

  const handleReset = () => {
    setPaymentStage('idle');
    setIsCustomMode(false);
    setCustomAmount('');
    onClose();
  };

  return (
    <div
      id="upi-shagun-backdrop"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
      onClick={handleReset}
    >
      <div
        id="upi-shagun-sheet"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden flex flex-col max-h-[92vh] animate-in slide-in-from-bottom duration-300"
      >
        {/* Decorative Top Accent Bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-amber-500 via-rose-500 to-fuchsia-600" />

        {/* Sheet Header */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-neutral-100 dark:border-neutral-800">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-gradient-to-tr from-amber-500/15 via-rose-500/15 to-purple-500/15 text-amber-500 dark:text-amber-400 border border-amber-500/20">
              <Gift className="w-5 h-5 animate-bounce [animation-duration:2.5s]" />
            </div>
            <div>
              <h3 className="font-bold text-base leading-tight flex items-center gap-1.5">
                <span>UPI Shagun Tip</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold">
                  Zero Fee
                </span>
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Support creators directly via verified Indian UPI
              </p>
            </div>
          </div>

          <button
            onClick={handleReset}
            className="p-1.5 rounded-full text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sheet Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {paymentStage === 'success' ? (
            /* Success View with Confetti Celebration */
            <div className="py-6 flex flex-col items-center justify-center text-center space-y-4 animate-in zoom-in-95">
              <div className="relative">
                <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-emerald-500 to-teal-400 text-white flex items-center justify-center shadow-lg shadow-emerald-500/30">
                  <CheckCircle2 className="w-10 h-10" />
                </div>
                <div className="absolute -top-1 -right-1 text-2xl animate-ping [animation-duration:2s]">
                  ✨
                </div>
              </div>

              <div>
                <span className="text-xs uppercase tracking-wider font-bold text-emerald-600 dark:text-emerald-400">
                  Shagun Sent Successfully!
                </span>
                <h4 className="text-3xl font-extrabold mt-1 text-neutral-900 dark:text-white">
                  ₹{currentAmount}
                </h4>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                  Sent to <span className="font-bold text-neutral-900 dark:text-white">@{creator.username}</span> via{' '}
                  {UPI_APPS.find((a) => a.id === selectedApp)?.name}
                </p>
              </div>

              {/* Shagun Note Card */}
              {note && (
                <div className="w-full p-3 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-left">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 mb-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Your Shagun Note:</span>
                  </div>
                  <p className="text-xs text-neutral-800 dark:text-neutral-200 italic">
                    "{note}"
                  </p>
                </div>
              )}

              {/* Transaction Metadata */}
              <div className="w-full p-3 rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-100 dark:border-neutral-800 text-left text-xs space-y-1">
                <div className="flex justify-between text-neutral-400 text-[11px]">
                  <span>Transaction Ref:</span>
                  <span className="font-mono text-neutral-600 dark:text-neutral-300">{txnRef}</span>
                </div>
                <div className="flex justify-between text-neutral-400 text-[11px]">
                  <span>Verification Status:</span>
                  <span className="text-amber-500 font-semibold">
                    {lastTipStatus === 'pending_webhook' ? 'Awaiting Webhook' : 'Recorded (Preview)'}
                  </span>
                </div>
              </div>

              <div className="w-full pt-2">
                <button
                  id="upi-shagun-done-btn"
                  onClick={handleReset}
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 via-rose-500 to-fuchsia-600 text-white font-bold text-sm shadow-md hover:opacity-95 transition"
                >
                  Done
                </button>
              </div>
            </div>
          ) : paymentStage === 'processing' ? (
            /* Processing simulation */
            <div className="py-12 flex flex-col items-center justify-center text-center space-y-4">
              <div className="relative">
                <div className="w-16 h-16 rounded-full border-4 border-amber-500/20 border-t-amber-500 animate-spin" />
                <Smartphone className="w-6 h-6 text-amber-500 absolute inset-0 m-auto" />
              </div>
              <div>
                <h4 className="font-bold text-base">Processing UPI Shagun...</h4>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                  Connecting to {UPI_APPS.find((a) => a.id === selectedApp)?.name} • NPCI Network
                </p>
              </div>
            </div>
          ) : (
            /* Normal Tipping Form */
            <>
              {/* Creator Card */}
              <div className="flex items-center gap-3 p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-100 dark:border-neutral-800">
                {creator.avatar ? (
                  <img
                    src={creator.avatar}
                    alt={creator.username}
                    className="w-12 h-12 rounded-full object-cover border border-amber-500/30"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-gradient-to-tr from-amber-500 to-rose-500 text-white flex items-center justify-center font-bold text-lg">
                    {creator.username[0]?.toUpperCase() || 'C'}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h4 className="font-bold text-sm truncate">
                      {creator.name || creator.username}
                    </h4>
                    <span className="text-[10px] bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold px-1.5 py-0.5 rounded">
                      Creator
                    </span>
                  </div>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                    @{creator.username} • Verified UPI VPA
                  </p>
                </div>
              </div>

              {/* Google Rewarded Ad - Free Shagun Sponsor */}
              <div className="p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/15 via-rose-500/15 to-purple-500/15 border border-amber-500/30 dark:border-amber-500/20 flex items-center justify-between gap-3 shadow-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-amber-500 to-rose-500 text-white flex items-center justify-center flex-shrink-0 shadow-xs">
                    <Gift className="w-5 h-5 animate-bounce [animation-duration:2.5s]" />
                  </div>
                  <div className="min-w-0 text-left">
                    <div className="flex items-center gap-1.5 leading-tight">
                      <span className="text-xs font-bold text-neutral-900 dark:text-white">
                        Send Free Shagun
                      </span>
                      <span className="text-[8px] bg-amber-400 text-black px-1 py-0.5 rounded font-black uppercase tracking-wider">
                        Ad
                      </span>
                    </div>
                    <p className="text-[10px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                      Watch 5s ad to send ₹10 Shagun free to @{creator.username}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  id="shagun-watch-rewarded-ad-btn"
                  onClick={() => setShowRewardedAd(true)}
                  className="px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 hover:from-amber-400 hover:to-rose-400 text-white font-extrabold text-xs shadow-md transition active:scale-95 whitespace-nowrap cursor-pointer flex items-center gap-1.5 flex-shrink-0"
                >
                  <PlayCircle className="w-4 h-4" />
                  <span>Watch & Send ₹10</span>
                </button>
              </div>

              {/* Shagun Amount Selector */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-2">
                  Select Shagun Amount
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {PRESET_AMOUNTS.map((preset) => {
                    const isSelected = !isCustomMode && selectedAmount === preset.amount;
                    return (
                      <button
                        key={preset.amount}
                        type="button"
                        id={`shagun-preset-${preset.amount}`}
                        onClick={() => {
                          setIsCustomMode(false);
                          setSelectedAmount(preset.amount);
                        }}
                        className={`flex flex-col items-center justify-center py-2.5 px-2 rounded-2xl border transition active:scale-95 ${
                          isSelected
                            ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 shadow-sm ring-2 ring-amber-500/20'
                            : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                        }`}
                      >
                        <span className="text-base mb-0.5">{preset.icon}</span>
                        <span className="text-sm font-extrabold">₹{preset.amount}</span>
                        <span className="text-[9px] text-neutral-400 truncate mt-0.5 font-medium">
                          {preset.label.split(' ')[0]}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Custom Amount Button/Input */}
                <div className="mt-2.5">
                  {isCustomMode ? (
                    <div className="flex items-center gap-2 p-2 rounded-xl border-2 border-amber-500 bg-amber-50/50 dark:bg-amber-950/20">
                      <span className="text-lg font-bold text-amber-500 pl-2">₹</span>
                      <input
                        id="shagun-custom-amount-input"
                        type="number"
                        min="1"
                        max="50000"
                        placeholder="Enter amount (e.g. 250)"
                        value={customAmount}
                        onChange={(e) => setCustomAmount(e.target.value)}
                        autoFocus
                        className="flex-1 bg-transparent text-sm font-bold text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setIsCustomMode(false)}
                        className="text-xs text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 px-2 py-1"
                      >
                        Presets
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      id="shagun-toggle-custom-btn"
                      onClick={() => {
                        setIsCustomMode(true);
                        setCustomAmount('200');
                      }}
                      className="w-full text-center py-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                    >
                      + Enter Custom Amount
                    </button>
                  )}
                </div>
              </div>

              {/* Shagun Note & Quick Chips */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1.5">
                  Greeting Note & Wishes
                </label>
                <div className="relative">
                  <input
                    type="text"
                    maxLength={100}
                    placeholder="Add a sweet message for the creator..."
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="w-full py-2 px-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-800/60 text-xs text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-amber-500"
                  />
                </div>

                {/* Quick suggestion chips */}
                <div className="flex items-center gap-1.5 overflow-x-auto py-1.5 no-scrollbar">
                  {SHAGUN_QUICK_NOTES.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setNote(chip)}
                      className={`text-[11px] whitespace-nowrap px-2.5 py-1 rounded-full border transition ${
                        note === chip
                          ? 'border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold'
                          : 'border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400 hover:border-neutral-300'
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>

              {/* Select UPI App */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-2">
                  Pay with UPI App
                </label>
                <div className="space-y-2">
                  {UPI_APPS.map((app) => {
                    const isSelected = selectedApp === app.id;
                    return (
                      <button
                        key={app.id}
                        type="button"
                        id={`upi-app-${app.id}`}
                        onClick={() => setSelectedApp(app.id)}
                        className={`w-full flex items-center justify-between p-3 rounded-2xl border transition active:scale-[0.99] text-left ${
                          app.bgColor
                        } ${
                          isSelected
                            ? 'border-amber-500 ring-2 ring-amber-500/20 shadow-sm'
                            : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs shadow-xs ${app.iconBg}`}
                          >
                            {app.id === 'gpay'
                              ? 'GPay'
                              : app.id === 'phonepe'
                              ? 'Pe'
                              : 'Paytm'}
                          </div>
                          <div>
                            <p className="text-xs font-bold text-neutral-900 dark:text-white">
                              {app.name}
                            </p>
                            <p className="text-[10px] text-neutral-400">{app.subtext}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                            Fast UPI
                          </span>
                          <div
                            className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                              isSelected
                                ? 'border-amber-500 bg-amber-500 text-white'
                                : 'border-neutral-300 dark:border-neutral-600'
                            }`}
                          >
                            {isSelected && <CheckCircle2 className="w-3.5 h-3.5" />}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Compact UPI QR Code Toggle Card */}
              <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-800/40 overflow-hidden">
                <button
                  type="button"
                  id="shagun-toggle-qr-btn"
                  onClick={() => setShowQrCode((v) => !v)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-left cursor-pointer hover:bg-neutral-100/70 dark:hover:bg-neutral-800/70 transition"
                >
                  <div className="flex items-center gap-2.5">
                    <QrCode className="w-4 h-4 text-amber-500" />
                    <div>
                      <p className="text-xs font-bold text-neutral-900 dark:text-white">
                        Scan UPI QR Code
                      </p>
                      <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
                        {creatorVpa}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                    {showQrCode ? 'Hide QR' : 'Show QR'}
                  </span>
                </button>
                {showQrCode && (
                  <div className="px-4 pb-4 pt-1 flex flex-col items-center gap-2 border-t border-neutral-200/70 dark:border-neutral-800">
                    <div className="p-3 bg-white rounded-xl border border-neutral-200 shadow-xs">
                      <svg
                        viewBox="0 0 100 100"
                        className="w-32 h-32 text-neutral-900"
                        aria-label={`UPI QR code for ${creatorVpa}`}
                      >
                        <rect x="6" y="6" width="26" height="26" rx="3" fill="none" stroke="currentColor" strokeWidth="5" />
                        <rect x="13" y="13" width="12" height="12" fill="currentColor" />
                        <rect x="68" y="6" width="26" height="26" rx="3" fill="none" stroke="currentColor" strokeWidth="5" />
                        <rect x="75" y="13" width="12" height="12" fill="currentColor" />
                        <rect x="6" y="68" width="26" height="26" rx="3" fill="none" stroke="currentColor" strokeWidth="5" />
                        <rect x="13" y="75" width="12" height="12" fill="currentColor" />
                        <rect x="40" y="10" width="6" height="6" fill="currentColor" />
                        <rect x="52" y="10" width="6" height="12" fill="currentColor" />
                        <rect x="40" y="22" width="10" height="6" fill="currentColor" />
                        <rect x="12" y="42" width="8" height="8" fill="currentColor" />
                        <rect x="26" y="42" width="6" height="14" fill="currentColor" />
                        <rect x="40" y="38" width="20" height="20" rx="2" fill="currentColor" />
                        <rect x="68" y="42" width="8" height="8" fill="currentColor" />
                        <rect x="82" y="42" width="8" height="14" fill="currentColor" />
                        <rect x="40" y="66" width="8" height="10" fill="currentColor" />
                        <rect x="54" y="66" width="10" height="6" fill="currentColor" />
                        <rect x="70" y="66" width="8" height="8" fill="currentColor" />
                        <rect x="82" y="70" width="8" height="18" fill="currentColor" />
                        <rect x="42" y="82" width="14" height="8" fill="currentColor" />
                        <rect x="62" y="80" width="14" height="10" fill="currentColor" />
                      </svg>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(creatorVpa).catch(() => {});
                        setCopiedVpa(true);
                        setTimeout(() => setCopiedVpa(false), 1800);
                      }}
                      className="px-3 py-1 rounded-full bg-neutral-200 dark:bg-neutral-700 text-neutral-800 dark:text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedVpa ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedVpa ? 'UPI ID Copied' : `Copy ${creatorVpa}`}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Recent Supporters State */}
              {recentSupporters.length > 0 && (
                <div
                  id="shagun-recent-supporters"
                  className="rounded-2xl border border-amber-200/80 dark:border-amber-900/40 bg-amber-50/50 dark:bg-amber-950/20 p-3 space-y-2"
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 uppercase tracking-wider">
                    <Users className="w-3.5 h-3.5" />
                    <span>Recent Supporters ({recentSupporters.length})</span>
                  </div>
                  <div className="space-y-1.5 max-h-28 overflow-y-auto no-scrollbar">
                    {recentSupporters.map((sup) => (
                      <div
                        key={sup.id}
                        className="flex items-center justify-between gap-2 text-xs bg-white/80 dark:bg-neutral-900/70 rounded-xl px-2.5 py-1.5 border border-amber-200/50 dark:border-amber-900/30"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-neutral-900 dark:text-white truncate">
                            {sup.supporterName}{' '}
                            <span className="text-[10px] font-normal text-neutral-500">
                              via {sup.app}
                            </span>
                          </p>
                          {sup.note && (
                            <p className="text-[10px] text-neutral-500 truncate">{sup.note}</p>
                          )}
                        </div>
                        <span className="font-extrabold text-amber-600 dark:text-amber-400 shrink-0 tabular-nums">
                          ₹{sup.amount}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Security & Webhook Verification Notice */}
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-neutral-400 pt-1 text-center">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Preview mode • Final payouts verified server-side via payment webhook</span>
              </div>

              {/* Pay Button */}
              <div className="pt-2">
                <button
                  type="button"
                  id="send-shagun-pay-btn"
                  disabled={currentAmount <= 0}
                  onClick={handleSendTip}
                  className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-amber-500 via-rose-500 to-fuchsia-600 hover:opacity-95 text-white font-extrabold text-sm shadow-lg shadow-amber-500/20 active:scale-[0.99] transition flex items-center justify-center gap-2"
                >
                  <Gift className="w-4 h-4" />
                  <span>
                    Send ₹{currentAmount} Shagun to @{creator.username}
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Google Rewarded Ad Modal linked to Free Shagun */}
      <AdMobRewardedAdModal
        isOpen={showRewardedAd}
        onClose={() => setShowRewardedAd(false)}
        onRewardEarned={handleRewardEarned}
        rewardLabel={`₹10 Free Shagun to @${creator.username}`}
        rewardAmount={10}
      />
    </div>
  );
};
