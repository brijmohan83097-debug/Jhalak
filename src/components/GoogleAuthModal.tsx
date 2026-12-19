import React, { useEffect, useState } from 'react';
import { X, Shield, Loader2, AlertCircle, ExternalLink } from 'lucide-react';
import {
  signInWithGoogle,
  signInWithGoogleRedirect,
  getGoogleAuthErrorMessage,
  syncUserProfile,
} from '../services/firebase';
import { JhalakLogo } from './JhalakLogo';

export interface GoogleAccount {
  name: string;
  email: string;
  avatar: string;
  username: string;
  firebaseUid?: string;
}

export const presetGoogleAccounts: GoogleAccount[] = [];

interface GoogleAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (account: GoogleAccount) => void;
  onContinueAsGuest?: (name?: string) => void;
  currentEmail?: string;
  onOpenLegalPolicy?: (tab: 'privacy' | 'terms' | 'ugc' | 'data-safety') => void;
  onShowToast?: (message: string) => void;
  initialError?: string | null;
  onClearError?: () => void;
}

export const GoogleAuthModal: React.FC<GoogleAuthModalProps> = ({
  isOpen,
  onClose,
  onLoginSuccess,
  onContinueAsGuest,
  onOpenLegalPolicy,
  onShowToast,
  initialError = null,
  onClearError,
}) => {
  const [isLoading, setIsLoading] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(initialError);
  const [lastErrorCode, setLastErrorCode] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setAuthError(initialError || null);
      if (!initialError) setLastErrorCode('');
    }
  }, [isOpen, initialError]);

  if (!isOpen) return null;

  const isInIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const handleRedirectFallback = async () => {
    setAuthError(null);
    onClearError?.();
    setIsLoading(true);
    setIsRedirecting(true);
    try {
      onShowToast?.('Google Sign-In redirect ho raha hai... / Redirecting to Google...');
      await signInWithGoogleRedirect();
    } catch (err: any) {
      const msg = getGoogleAuthErrorMessage(err);
      setLastErrorCode(String(err?.code || ''));
      setAuthError(msg);
      onShowToast?.(msg);
      setIsRedirecting(false);
      setIsLoading(false);
    }
  };

  // Standard Google Sign-In with Popup + automatic Redirect fallback on mobile/PWA/Vercel
  const handleContinueWithGoogle = async () => {
    setIsLoading(true);
    setAuthError(null);
    setLastErrorCode('');
    onClearError?.();

    try {
      const { user: firebaseUser, redirected } = await signInWithGoogle();
      if (redirected || !firebaseUser) {
        setIsRedirecting(true);
        onShowToast?.('Google Sign-In redirect ho raha hai... / Redirecting to Google...');
        return;
      }
      const email = (firebaseUser.email || '').trim();
      const realDisplayName = (firebaseUser.displayName || '').trim();
      const rawName = realDisplayName || (email ? email.split('@')[0] : 'User');
      const cleanUsername = realDisplayName || (email ? email.split('@')[0] : 'User');
      const avatar =
        firebaseUser.photoURL ||
        'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400';

      const account: GoogleAccount = {
        name: rawName,
        email,
        avatar,
        username: cleanUsername,
        firebaseUid: firebaseUser.uid,
      };

      // Sync user profile to Firestore
      try {
        await syncUserProfile({
          id: firebaseUser.uid,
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
        // Safe Firestore background sync
      }

      // Save to saved accounts in localStorage
      try {
        const raw = localStorage.getItem('ig_saved_accounts');
        const list = raw ? JSON.parse(raw) : [];
        const updated = [
          account,
          ...(Array.isArray(list)
            ? list.filter((a: any) => {
                if (!a || !a.email || !a.email.includes('@')) return false;
                const emailLower = String(a.email).toLowerCase();
                const unameLower = String(a.username || '').toLowerCase();
                const uidLower = String(a.firebaseUid || a.id || '').toLowerCase();
                return (
                  emailLower !== email.toLowerCase() &&
                  !emailLower.includes('guest') &&
                  !emailLower.includes('dummy') &&
                  !emailLower.includes('mock') &&
                  !unameLower.startsWith('guest') &&
                  !unameLower.startsWith('dummy') &&
                  !unameLower.startsWith('mock') &&
                  !uidLower.startsWith('guest') &&
                  !uidLower.startsWith('user_creator_')
                );
              })
            : []),
        ].slice(0, 5);
        localStorage.setItem('ig_saved_accounts', JSON.stringify(updated));
      } catch {
        // safe
      }

      onLoginSuccess(account);
      onClose();
    } catch (err: any) {
      const code = String(err?.code || '');
      const msg = getGoogleAuthErrorMessage(err);
      setLastErrorCode(code);
      setAuthError(msg);
      onShowToast?.(msg);
    } finally {
      setIsRedirecting(false);
      setIsLoading(false);
    }
  };

  return (
    <div
      id="google-auth-modal-overlay"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        id="google-auth-modal-dialog"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
      >
        {/* Header with Google Logo & Close */}
        <div className="p-6 pb-3 border-b border-neutral-100 dark:border-neutral-800 flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 flex items-center justify-center shadow-xs">
              <svg className="w-6 h-6" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                />
              </svg>
            </div>
            <div>
              <h2 className="text-base font-bold text-neutral-900 dark:text-white leading-tight">
                Sign in with Google
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                Official Google Account Chooser
              </p>
            </div>
          </div>
          <button
            id="google-auth-close-btn"
            onClick={onClose}
            className="p-1.5 rounded-full text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Jhalak Reels Tiranga Brand Identity Strip */}
        <div className="mx-5 my-3 px-3.5 py-2 rounded-2xl bg-gradient-to-r from-blue-900/15 via-neutral-900/10 to-emerald-950/15 dark:from-blue-950/30 dark:via-neutral-900/40 dark:to-emerald-950/30 border border-blue-500/20 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <JhalakLogo size={26} showGlow={false} />
            <div>
              <p className="text-xs font-bold text-neutral-900 dark:text-white leading-tight">
                Jhalak Reels
              </p>
              <p className="text-[10px] text-amber-600 dark:text-amber-400 font-bold uppercase tracking-wider leading-none">
                Made in India
              </p>
            </div>
          </div>
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            Verified
          </span>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-4">
          {/* User-friendly Hindi/English Error Banner */}
          {authError && (
            <div
              id="google-auth-error-banner"
              role="alert"
              className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-200 text-xs flex items-start gap-2.5 leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-500" />
              <div className="space-y-1">
                <p className="font-medium">{authError}</p>
                {lastErrorCode === 'auth/unauthorized-domain' && (
                  <p className="text-[10px] opacity-80">
                    Error code: <code>{lastErrorCode}</code>
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Single Clean "Sign in with Google" Button */}
          <button
            id="continue-with-google-btn"
            type="button"
            onClick={handleContinueWithGoogle}
            disabled={isLoading}
            className="w-full py-3.5 px-4 bg-white dark:bg-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-700 text-neutral-800 dark:text-white border border-neutral-300 dark:border-neutral-700 rounded-2xl font-bold text-sm shadow-xs transition flex items-center justify-center gap-3 cursor-pointer active:scale-98 disabled:opacity-50"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-5 h-5 text-rose-500 animate-spin" />
                <span>
                  {isRedirecting
                    ? 'Google Login par redirect ho raha hai...'
                    : 'Opening Google Accounts...'}
                </span>
              </>
            ) : (
              <>
                <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                  />
                </svg>
                <span>Sign in with Google</span>
              </>
            )}
          </button>

          {/* Explicit Redirect Fallback Button for Mobile / PWA / Blocked Pop-ups */}
          {!isInIframe &&
            (lastErrorCode === 'auth/popup-blocked' ||
              lastErrorCode === 'auth/cancelled-popup-request' ||
              lastErrorCode === 'auth/operation-not-supported-in-this-environment') && (
              <button
                id="google-redirect-fallback-btn"
                type="button"
                onClick={handleRedirectFallback}
                disabled={isLoading}
                className="w-full py-2.5 px-4 bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded-2xl font-semibold text-xs transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Redirect se Sign-In karein (Use Redirect)</span>
              </button>
            )}

          {/* Account Selector Note */}
          <div className="p-3 bg-neutral-50 dark:bg-neutral-800/40 rounded-2xl border border-neutral-100 dark:border-neutral-800 text-[11px] text-neutral-500 dark:text-neutral-400 space-y-1 text-center">
            <p className="font-semibold text-neutral-700 dark:text-neutral-300">
              Official Account Chooser:
            </p>
            <p>
              Opens the official Google sign-in window (with automatic redirect fallback on mobile/PWA).
            </p>
          </div>

          {/* Guest Mode Dismiss Option */}
          <div className="pt-2 text-center">
            <button
              id="continue-as-guest-modal-btn"
              type="button"
              onClick={() => {
                if (onContinueAsGuest) {
                  onContinueAsGuest();
                } else {
                  onClose();
                }
              }}
              className="text-xs font-semibold text-neutral-500 hover:text-neutral-900 dark:hover:text-white transition cursor-pointer"
            >
              Continue watching as Guest →
            </button>
          </div>

          {/* Legal Consent Notice */}
          <div className="pt-2 text-center text-[10px] text-neutral-400 leading-tight">
            <span>By signing in, you agree to our </span>
            <button
              type="button"
              id="auth-modal-terms-link"
              onClick={() => onOpenLegalPolicy && onOpenLegalPolicy('terms')}
              className="text-amber-500 hover:underline font-medium cursor-pointer"
            >
              Terms
            </button>
            <span> & </span>
            <button
              type="button"
              id="auth-modal-privacy-link"
              onClick={() => onOpenLegalPolicy && onOpenLegalPolicy('privacy')}
              className="text-amber-500 hover:underline font-medium cursor-pointer"
            >
              Privacy Policy
            </button>
          </div>
        </div>

        {/* Footer Security Badge */}
        <div className="p-3.5 bg-neutral-50 dark:bg-neutral-800/50 border-t border-neutral-100 dark:border-neutral-800 text-center flex items-center justify-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
          <Shield className="w-3.5 h-3.5 text-emerald-500" />
          <span>Standard Firebase Google Authentication</span>
        </div>
      </div>
    </div>
  );
};
