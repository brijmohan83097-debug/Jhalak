import React from 'react';
import { Clapperboard, Compass, Heart, Shield, Loader2, AlertCircle, ExternalLink } from 'lucide-react';
import { GoogleAccount } from './GoogleAuthModal';
import { JhalakLogo } from './JhalakLogo';
import { isEmbeddedPreview, getOpenInNewTabUrl } from '../services/supabaseService';

interface GoogleWelcomeScreenProps {
  onContinueWithGoogle: () => void;
  onExploreAsGuest: () => void;
  onQuickLogin?: (account: GoogleAccount) => void;
  onOpenLegalPolicy?: (tab: 'privacy' | 'terms' | 'ugc' | 'data-safety') => void;
  isLoading?: boolean;
}

export const GoogleWelcomeScreen: React.FC<GoogleWelcomeScreenProps> = ({
  onContinueWithGoogle,
  onExploreAsGuest,
  onOpenLegalPolicy,
  isLoading = false,
}) => {
  const inEmbeddedPreview = isEmbeddedPreview();
  const newTabUrl = getOpenInNewTabUrl();

  return (
    <div
      id="google-welcome-screen"
      className="min-h-screen w-full bg-neutral-950 text-white flex flex-col justify-between relative overflow-hidden"
    >
      {/* Background Ambient Glows */}
      <div className="absolute top-[-15%] left-[-10%] w-[500px] h-[500px] rounded-full bg-rose-600/15 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-15%] right-[-10%] w-[500px] h-[500px] rounded-full bg-amber-500/15 blur-[140px] pointer-events-none" />

      {/* Top Bar */}
      <header className="px-6 py-6 flex items-center justify-center relative z-10 max-w-6xl mx-auto w-full">
        <div className="flex items-center gap-3">
          <JhalakLogo size={38} showGlow={false} animate={true} />
          <div className="flex flex-col text-left">
            <span className="text-xl font-black tracking-tight text-white leading-tight">
              Jhalak Reels
            </span>
            <span className="text-xs font-extrabold text-amber-400 tracking-wider uppercase leading-none">
              Made in India
            </span>
          </div>
        </div>
      </header>

      {/* Main Center Content */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 relative z-10">
        <div className="w-full max-w-md bg-neutral-900/90 backdrop-blur-xl border border-neutral-800/90 rounded-3xl p-6 sm:p-8 shadow-2xl flex flex-col items-center text-center">
          {/* Square Tiranga 'J' Badge Logo */}
          <div className="mb-4 flex flex-col items-center">
            <JhalakLogo size={80} showGlow={true} animate={true} />
          </div>

          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white mb-2">
            <span className="text-amber-400">Jhalak Reels:</span> Made in India
          </h1>
          <p className="text-sm text-neutral-400 mb-6 max-w-xs leading-relaxed">
            Sign in with your Google account to watch, like, and create reels.
          </p>

          {/* Feature Highlights */}
          <div className="grid grid-cols-3 gap-2 w-full mb-7">
            <div className="flex flex-col items-center p-2.5 rounded-xl bg-neutral-800/50 border border-neutral-800">
              <Clapperboard className="w-4 h-4 text-amber-400 mb-1" />
              <span className="text-[11px] font-medium text-neutral-300">Indian Reels</span>
            </div>
            <div className="flex flex-col items-center p-2.5 rounded-xl bg-neutral-800/50 border border-neutral-800">
              <Compass className="w-4 h-4 text-rose-400 mb-1" />
              <span className="text-[11px] font-medium text-neutral-300">Explore</span>
            </div>
            <div className="flex flex-col items-center p-2.5 rounded-xl bg-neutral-800/50 border border-neutral-800">
              <Heart className="w-4 h-4 text-fuchsia-400 mb-1" />
              <span className="text-[11px] font-medium text-neutral-300">Creators</span>
            </div>
          </div>

          {inEmbeddedPreview ? (
            <div
              id="welcome-iframe-notice"
              role="status"
              className="w-full p-4 rounded-2xl bg-amber-950/35 border border-amber-600/50 text-left space-y-3 mb-2"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-xs font-bold text-white">
                    Google Sign-In requires a new browser tab
                  </p>
                  <p className="text-[11px] text-amber-100/85 leading-relaxed">
                    Google blocks sign-in inside embedded preview frames (403). Open Jhalak Reels in a new tab to sign in with Google.
                  </p>
                </div>
              </div>
              <a
                id="welcome-open-new-tab-btn"
                href={newTabUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 px-4 bg-amber-400 hover:bg-amber-300 text-neutral-950 rounded-xl font-bold text-xs shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <ExternalLink className="w-4 h-4 flex-shrink-0" />
                <span>Open in New Tab</span>
              </a>
            </div>
          ) : (
            /* Direct 'Sign in with Google' Button (Supabase OAuth prompt: 'select_account') */
            <button
              id="welcome-continue-google-btn"
              type="button"
              onClick={onContinueWithGoogle}
              disabled={isLoading}
              className="w-full py-3.5 px-4 bg-white hover:bg-neutral-100 text-neutral-900 rounded-2xl font-bold text-sm shadow-lg transition flex items-center justify-center gap-3 cursor-pointer active:scale-98 mb-2 disabled:opacity-60"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-5 h-5 text-rose-500 animate-spin" />
                  <span>Opening Google Accounts...</span>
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
                  <span>Continue with Google</span>
                </>
              )}
            </button>
          )}

          {/* Legal Policy Consent Notice (Google Play Policy Compliance) */}
          <div className="mt-4 text-center text-[11px] text-neutral-400 max-w-xs leading-relaxed">
            <span>By signing in, you agree to our </span>
            <button
              type="button"
              id="welcome-terms-link"
              onClick={() => onOpenLegalPolicy && onOpenLegalPolicy('terms')}
              className="text-amber-400 hover:underline font-medium cursor-pointer"
            >
              Terms
            </button>
            <span>, </span>
            <button
              type="button"
              id="welcome-privacy-link"
              onClick={() => onOpenLegalPolicy && onOpenLegalPolicy('privacy')}
              className="text-amber-400 hover:underline font-medium cursor-pointer"
            >
              Privacy Policy
            </button>
            <span> & </span>
            <button
              type="button"
              id="welcome-ugc-link"
              onClick={() => onOpenLegalPolicy && onOpenLegalPolicy('ugc')}
              className="text-amber-400 hover:underline font-medium cursor-pointer"
            >
              UGC Rules
            </button>
            <span>.</span>
          </div>
        </div>
      </main>

      {/* Footer Note with Direct Legal Links */}
      <footer className="py-4 px-4 text-center text-xs text-neutral-500 relative z-10 flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4">
        <div className="flex items-center gap-1.5">
          <Shield className="w-3.5 h-3.5 text-emerald-500" />
          <span>Made with ❤️ for Indian Creators • Jhalak Reels</span>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-neutral-400">
          <button
            type="button"
            id="footer-privacy-btn"
            onClick={() => onOpenLegalPolicy && onOpenLegalPolicy('privacy')}
            className="hover:text-white transition underline cursor-pointer"
          >
            Privacy Policy
          </button>
          <span>•</span>
          <button
            type="button"
            id="footer-terms-btn"
            onClick={() => onOpenLegalPolicy && onOpenLegalPolicy('terms')}
            className="hover:text-white transition underline cursor-pointer"
          >
            Terms of Service
          </button>
          <span>•</span>
          <button
            type="button"
            id="footer-data-safety-btn"
            onClick={() => onOpenLegalPolicy && onOpenLegalPolicy('data-safety')}
            className="hover:text-white transition underline cursor-pointer"
          >
            Data Safety & Deletion
          </button>
        </div>
      </footer>
    </div>
  );
};
