import type { Session, User as SupabaseRawUser } from '@supabase/supabase-js';
import {
  supabase,
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  SUPABASE_STORAGE_BUCKET,
  SUPABASE_PKCE_VERIFIER_KEY,
  isSupabaseConfigured,
  getSupabaseClient,
} from '../lib/supabase';
import { Post, User, Comment, Conversation, Message } from '../types';
import { ADMIN_EMAIL, isSuperAdmin } from '../constants/admin';
import { normalizePlayableUrl } from '../utils/persistentMediaStore';
import { moderationService } from './moderationService';
import {
  CreatorMonetizationRecord,
  MONETIZATION_POLICY,
  PayoutMethodType,
  createEmptyMonetizationRecord,
} from './monetizationService';
import {
  recordDebugError,
  recordDebugLastRedirectTo,
  recordDebugOAuthDiagnostics,
  getDebugLastRedirectTo,
  type OAuthCallbackReason,
} from '../utils/debugTracker';

export { ADMIN_EMAIL, isSuperAdmin, isSupabaseConfigured, SUPABASE_URL, SUPABASE_STORAGE_BUCKET };

// ==============================================================================
// AUTH USER ADAPTER (100% Pure Supabase — zero Firebase)
// ==============================================================================
export interface AppAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  providerData: Array<{
    providerId: string;
    email: string | null;
    displayName: string | null;
    photoURL: string | null;
    uid: string;
  }>;
  getIdToken: () => Promise<string>;
}

let cachedSession: Session | null = null;
let cachedAuthUser: AppAuthUser | null = null;

function mapSupabaseUser(raw: SupabaseRawUser | null, session?: Session | null): AppAuthUser | null {
  if (!raw) return null;
  const meta = raw.user_metadata || {};
  const displayName =
    meta.full_name || meta.name || meta.user_name || (raw.email ? raw.email.split('@')[0] : null);
  const photoURL = meta.avatar_url || meta.picture || null;
  const providerId = raw.app_metadata?.provider || 'google';

  return {
    uid: raw.id,
    email: raw.email ?? null,
    displayName: displayName ? String(displayName) : null,
    photoURL: photoURL ? String(photoURL) : null,
    emailVerified: Boolean(raw.email_confirmed_at),
    isAnonymous: Boolean(raw.is_anonymous),
    providerData: [
      {
        providerId: String(providerId),
        email: raw.email ?? null,
        displayName: displayName ? String(displayName) : null,
        photoURL: photoURL ? String(photoURL) : null,
        uid: raw.id,
      },
    ],
    getIdToken: async () => {
      if (session?.access_token) return session.access_token;
      if (!supabase) return '';
      const { data } = await supabase.auth.getSession();
      return data.session?.access_token || '';
    },
  };
}

export const auth = {
  get currentUser(): AppAuthUser | null {
    return cachedAuthUser;
  },
  get currentSession(): Session | null {
    return cachedSession;
  },
};

if (supabase) {
  supabase.auth.getSession().then(({ data }) => {
    cachedSession = data.session ?? null;
    cachedAuthUser = mapSupabaseUser(data.session?.user ?? null, data.session);
  });
  supabase.auth.onAuthStateChange((_event, session) => {
    cachedSession = session ?? null;
    cachedAuthUser = mapSupabaseUser(session?.user ?? null, session);
  });
}

// Lightweight local event bus for immediate cross-component UI updates
const DB_EVENT_CHANNEL = 'jhalak_supabase_event';
type DbTopic = 'posts' | 'users' | 'follows' | 'conversations' | 'notifications';

function emitDbChange(topic: DbTopic, detail?: any) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(`${DB_EVENT_CHANNEL}:${topic}`, { detail }));
}

function onDbChange(topic: DbTopic, handler: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const evtName = `${DB_EVENT_CHANNEL}:${topic}`;
  window.addEventListener(evtName, handler);
  return () => window.removeEventListener(evtName, handler);
}

let realtimeChannelSeq = 0;

function subscribeToTableChanges(
  topic: string,
  table: string,
  onChange: () => void,
  filter?: string
): () => void {
  if (!supabase) return () => {};
  const uniqueTopic = `${topic}-${++realtimeChannelSeq}`;
  const config: {
    event: '*';
    schema: 'public';
    table: string;
    filter?: string;
  } = {
    event: '*',
    schema: 'public',
    table,
  };
  if (filter) config.filter = filter;

  const channel = supabase
    .channel(uniqueTopic)
    .on('postgres_changes', config, onChange)
    .subscribe();

  return () => {
    supabase.removeChannel(channel).catch(() => {});
  };
}

// ==============================================================================
// DIAGNOSTICS
// ==============================================================================
export interface SupabaseDiagnosticStatus {
  isConfigActive: boolean;
  projectId: string;
  storageBucket: string;
  databaseEngine: string;
  authDomain: string;
  databaseConnected: boolean;
  storageReachable: boolean;
  storageStatusCode?: number | string;
  storageStatusMessage: string;
}

export async function verifySupabaseConfig(): Promise<SupabaseDiagnosticStatus> {
  let databaseConnected = false;
  let storageReachable = false;
  let storageStatusCode: number | string | undefined;
  let storageStatusMessage = isSupabaseConfigured
    ? 'Checking Supabase connection...'
    : 'Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to connect Supabase.';

  if (supabase) {
    try {
      const { error } = await supabase.from('users').select('id').limit(1);
      databaseConnected = !error;
      if (error) {
        storageStatusMessage =
          error.code === 'PGRST205'
            ? 'Database tables missing (PGRST205). Run /supabase/schema.sql in Supabase SQL Editor.'
            : error.code === '42501'
            ? 'Database permission denied (42501). Re-run /supabase/schema.sql (GRANT statements) in Supabase SQL Editor.'
            : `Database query notice: ${error.message}`;
      }
    } catch (err: any) {
      storageStatusMessage = `Database unreachable: ${err?.message || 'network error'}`;
    }

    try {
      const { error } = await supabase.storage.from(SUPABASE_STORAGE_BUCKET).list('', { limit: 1 });
      if (!error) {
        storageReachable = true;
        storageStatusCode = 200;
        if (databaseConnected) {
          storageStatusMessage = 'Supabase Auth, Postgres, and Storage bucket "media" are connected.';
        }
      } else {
        storageReachable = false;
        storageStatusCode = (error as any)?.statusCode || 'ERROR';
        storageStatusMessage = `Storage bucket "${SUPABASE_STORAGE_BUCKET}" notice: ${error.message}`;
      }
    } catch (err: any) {
      storageStatusMessage = `Storage check failed: ${err?.message || 'network error'}`;
    }
  }

  return {
    isConfigActive: isSupabaseConfigured,
    projectId: 'giknffyesvkxszcktwsh',
    storageBucket: SUPABASE_STORAGE_BUCKET,
    databaseEngine: 'Supabase PostgreSQL',
    authDomain: SUPABASE_URL,
    databaseConnected,
    storageReachable,
    storageStatusCode,
    storageStatusMessage,
  };
}

// ==============================================================================
// AUTHENTICATION (SUPABASE AUTH)
// ==============================================================================
export interface GoogleSignInResult {
  user: AppAuthUser | null;
  redirected: boolean;
}

export interface RedirectAuthCheckResult {
  user: AppAuthUser | null;
  error: any | null;
  hadPendingRedirect: boolean;
  cancelled?: boolean;
  reason?: OAuthCallbackReason;
}

export function isMobileOrPwaEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const ua = String(navigator.userAgent || '').toLowerCase();
    const isMobileUa = /android|iphone|ipad|ipod|mobile|blackberry|iemobile|opera mini/.test(ua);
    const isStandalonePwa =
      (typeof window.matchMedia === 'function' &&
        (window.matchMedia('(display-mode: standalone)').matches ||
          window.matchMedia('(display-mode: fullscreen)').matches ||
          window.matchMedia('(display-mode: minimal-ui)').matches)) ||
      (navigator as any).standalone === true;
    return isMobileUa || isStandalonePwa;
  } catch {
    return false;
  }
}

export function getAuthErrorMessage(err: any): string {
  const msg = String(err?.message || err?.error_description || '').trim();
  const lower = msg.toLowerCase();
  if (lower.includes('not configured') || lower.includes('anon key')) {
    return 'Supabase configure nahi hua hai. NEXT_PUBLIC_SUPABASE_ANON_KEY (ya VITE_SUPABASE_ANON_KEY) environment variable add karein.';
  }
  if (lower.includes('provider is not enabled') || lower.includes('unsupported provider')) {
    return 'Supabase Dashboard → Authentication → Providers mein Google provider enable karein.';
  }
  if (lower.includes('redirect_uri_mismatch') || lower.includes('redirect url')) {
    return 'Supabase Auth → URL Configuration mein apna domain aur /auth/callback Redirect URL add karein.';
  }
  if (lower.includes('invalid login credentials')) {
    return 'Email ya password galat hai. Kripya dobara check karein.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email verify nahi hua hai. Apna inbox check karein.';
  }
  if (lower.includes('access_denied')) {
    return 'Google sign-in cancel kiya gaya. Kripya dobara try karein.';
  }
  if (
    lower.includes('code verifier') ||
    lower.includes('invalid grant') ||
    lower.includes('bad_oauth_state') ||
    lower.includes('oauth_session_timeout') ||
    lower.includes('session expire')
  ) {
    return 'OAuth session expire ho gaya. Kripya dobara Google se sign in karein.';
  }
  if (lower.includes('oauth_blocked_in_iframe')) {
    return 'Google Sign-In embedded preview ke andar nahi chalta. New tab mein khol kar sign in karein, ya Guest ke roop mein continue karein.';
  }
  if (lower.includes('missing_verifier')) {
    return 'OAuth session verify nahi ho paaya (code verifier missing). Kripya usi browser mein dobara Google se sign in karein.';
  }
  return msg || 'Sign-in complete nahi ho paaya. Kripya dobara try karein.';
}

export function isEmbeddedPreview(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    // Accessing window.top throws SecurityError in cross-origin iframes
    return true;
  }
}

export const CANONICAL_APP_ORIGIN = 'https://jhalak-six.vercel.app';
const PENDING_OAUTH_META_KEY = 'jhalak_pending_oauth_meta';

function normalizeCleanOrigin(rawOrigin?: string): string {
  if (!rawOrigin) return CANONICAL_APP_ORIGIN;
  try {
    const parsed = new URL(rawOrigin.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return CANONICAL_APP_ORIGIN;
    }
    return parsed.origin;
  } catch {
    return CANONICAL_APP_ORIGIN;
  }
}

export function isVercelPreviewOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return (
      parsed.hostname.endsWith('.vercel.app') &&
      parsed.origin !== CANONICAL_APP_ORIGIN
    );
  } catch {
    return false;
  }
}

export function isCurrentOriginVercelPreview(): boolean {
  if (typeof window === 'undefined') return false;
  return isVercelPreviewOrigin(normalizeCleanOrigin(window.location.origin));
}

function isOAuthCallbackPath(pathname: string): boolean {
  return pathname === '/auth/callback' || pathname === '/auth/callback/';
}

function isOAuthCancelError(codeOrErr?: any, desc?: string): boolean {
  const combined = `${String(codeOrErr?.code || codeOrErr || '')} ${String(
    desc || codeOrErr?.message || codeOrErr?.error_description || ''
  )}`.toLowerCase();
  return (
    combined.includes('access_denied') ||
    combined.includes('user_cancelled') ||
    combined.includes('user_canceled') ||
    combined.includes('cancel')
  );
}

interface PendingOAuthMeta {
  origin: string;
  redirectTo: string;
  startedAt: number;
}

function savePendingOAuthMeta(origin: string, redirectTo: string): void {
  const payload = JSON.stringify({
    origin,
    redirectTo,
    startedAt: Date.now(),
  } satisfies PendingOAuthMeta);
  try {
    window.sessionStorage?.setItem(PENDING_OAUTH_META_KEY, payload);
  } catch {}
  try {
    window.localStorage?.setItem(PENDING_OAUTH_META_KEY, payload);
  } catch {}
}

function readPendingOAuthMeta(): PendingOAuthMeta | null {
  if (typeof window === 'undefined') return null;
  for (const store of [window.sessionStorage, window.localStorage]) {
    try {
      const raw = store?.getItem(PENDING_OAUTH_META_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PendingOAuthMeta;
        if (parsed && typeof parsed.redirectTo === 'string' && parsed.redirectTo) {
          return parsed;
        }
      }
    } catch {}
  }
  return null;
}

function clearPendingOAuthMeta(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.removeItem(PENDING_OAUTH_META_KEY);
  } catch {}
  try {
    window.localStorage?.removeItem(PENDING_OAUTH_META_KEY);
  } catch {}
}

export function getCleanOAuthOrigin(): string {
  if (typeof window === 'undefined') return CANONICAL_APP_ORIGIN;
  return normalizeCleanOrigin(window.location.origin);
}

export function getOpenInNewTabUrl(): string {
  if (typeof window === 'undefined') return CANONICAL_APP_ORIGIN;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('code');
    url.searchParams.delete('state');
    url.searchParams.delete('error');
    url.searchParams.delete('error_code');
    url.searchParams.delete('error_description');
    url.hash = '';
    if (isOAuthCallbackPath(url.pathname)) {
      url.pathname = '/';
    }
    return url.toString();
  } catch {
    return getCleanOAuthOrigin();
  }
}

export function getOAuthCallbackUrl(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const cleanOrigin = getCleanOAuthOrigin();
  return new URL('/auth/callback', cleanOrigin).toString();
}

export const OAUTH_PENDING_KEY = 'jhalak_oauth_pending';

export function setOAuthPendingFlag(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.setItem(OAUTH_PENDING_KEY, '1');
  } catch {}
}

export function hasOAuthPendingFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage?.getItem(OAUTH_PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearOAuthPendingFlag(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.removeItem(OAUTH_PENDING_KEY);
  } catch {}
}

export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (isEmbeddedPreview()) {
    throw {
      code: 'oauth_blocked_in_iframe',
      message:
        'Google Sign-In cannot run inside an embedded preview. Open Jhalak Reels in a new tab to sign in, or continue as Guest.',
    };
  }
  const client = getSupabaseClient();
  const cleanOrigin = getCleanOAuthOrigin();
  const redirectTo = getOAuthCallbackUrl() || new URL('/auth/callback', cleanOrigin).toString();

  savePendingOAuthMeta(cleanOrigin, redirectTo);
  setOAuthPendingFlag();
  recordDebugLastRedirectTo(redirectTo);

  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error) {
    clearOAuthPendingFlag();
    clearPendingOAuthMeta();
    recordDebugError('auth', error, `${SUPABASE_URL}/auth/v1/authorize`);
    throw error;
  }
  return { user: null, redirected: true };
}

export async function signInWithGoogleRedirect(): Promise<void> {
  await signInWithGoogle();
}

const OAUTH_CALLBACK_TIMEOUT_MS = 8000;
const OAUTH_SESSION_POLL_MS = 250;

let lastOAuthCallbackKey: string | null = null;
let inFlightOAuthCallback: Promise<RedirectAuthCheckResult> | null = null;
const settledOAuthCallbackResults = new Map<string, RedirectAuthCheckResult>();

export function hasPendingOAuthCallback(): boolean {
  if (typeof window === 'undefined') return false;
  const isCallbackPath = isOAuthCallbackPath(window.location.pathname);
  const searchParams = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashRaw);

  return Boolean(
    isCallbackPath ||
      searchParams.has('code') ||
      searchParams.has('error') ||
      searchParams.has('error_code') ||
      searchParams.has('error_description') ||
      hashParams.has('access_token') ||
      hashParams.has('refresh_token') ||
      hashParams.has('error') ||
      hashParams.has('error_code') ||
      hashParams.has('error_description')
  );
}

const OAUTH_RETURNED_FLAG_KEY = 'jhalak_oauth_returned_to_root';

const OAUTH_QUERY_KEYS = [
  'auth_done',
  'code',
  'state',
  'error',
  'error_code',
  'error_description',
];
const OAUTH_HASH_KEYS = [
  'access_token',
  'refresh_token',
  'provider_token',
  'provider_refresh_token',
  'token_type',
  'expires_in',
  'expires_at',
  'error',
  'error_code',
  'error_description',
];

function getPostOAuthReturnUrl(options?: { authDone?: boolean }): string {
  try {
    const currentParams = new URLSearchParams(window.location.search);
    const keepDebug =
      currentParams.get('debug') === '1' ||
      window.sessionStorage?.getItem('jhalak_debug_panel_enabled') === '1';
    const nextParams = new URLSearchParams();
    if (options?.authDone) {
      nextParams.set('auth_done', '1');
    }
    if (keepDebug) {
      nextParams.set('debug', '1');
    }
    const qs = nextParams.toString();
    return qs ? `/?${qs}` : '/';
  } catch {
    return options?.authDone ? '/?auth_done=1' : '/';
  }
}

export function cleanRemainingOAuthParamsFromUrl(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const isCallbackPath = isOAuthCallbackPath(window.location.pathname);
    const searchParams = new URLSearchParams(window.location.search);
    const hashRaw = window.location.hash.startsWith('#')
      ? window.location.hash.slice(1)
      : window.location.hash;
    const hashParams = new URLSearchParams(hashRaw);

    const hasOAuthQuery = OAUTH_QUERY_KEYS.some((k) => searchParams.has(k));
    const hasOAuthHash = OAUTH_HASH_KEYS.some((k) => hashParams.has(k));

    if (!isCallbackPath && !hasOAuthQuery && !hasOAuthHash) {
      return false;
    }

    const nextUrl = getPostOAuthReturnUrl({ authDone: false });
    window.history.replaceState(null, '', nextUrl);
    return true;
  } catch {
    return false;
  }
}

export function consumeOAuthReturnedFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const flag = window.sessionStorage?.getItem(OAUTH_RETURNED_FLAG_KEY) === '1';
    if (flag) {
      window.sessionStorage.removeItem(OAUTH_RETURNED_FLAG_KEY);
    }
    return flag;
  } catch {
    return false;
  }
}

function cleanOAuthCallbackUrl() {
  cleanRemainingOAuthParamsFromUrl();
}

/**
 * Replaces /auth/callback with window.location.replace('/?auth_done=1') on successful login
 * (or '/' on cancel/error) so neither /auth/callback nor Google's account chooser stays as
 * the active previous route in the browser history stack.
 */
export function replaceToAppRootAfterOAuth(authSucceeded = false): void {
  if (typeof window === 'undefined') return;
  clearOAuthPendingFlag();
  try {
    const targetUrl = getPostOAuthReturnUrl({ authDone: authSucceeded });
    try {
      window.sessionStorage?.setItem(OAUTH_RETURNED_FLAG_KEY, '1');
    } catch {}
    window.location.replace(targetUrl);
  } catch {}
}

async function waitForSupabaseSession(timeoutMs: number): Promise<Session | null> {
  if (!supabase) return null;

  try {
    const immediate = await supabase.auth.getSession();
    if (immediate.data.session) {
      return immediate.data.session;
    }
  } catch {}

  if (timeoutMs <= 0) return null;

  return new Promise<Session | null>((resolve) => {
    let settled = false;
    let pollId: number | null = null;
    let timeoutId: number | null = null;

    const cleanup = () => {
      if (pollId !== null) {
        window.clearInterval(pollId);
        pollId = null;
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
      authSub.subscription.unsubscribe();
    };

    const finish = (session: Session | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(session);
    };

    const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        finish(session);
      }
    });

    pollId = window.setInterval(() => {
      supabase
        ?.auth.getSession()
        .then(({ data }) => {
          if (data.session) {
            finish(data.session);
          }
        })
        .catch(() => {});
    }, OAUTH_SESSION_POLL_MS);

    timeoutId = window.setTimeout(() => {
      finish(null);
    }, timeoutMs);
  });
}

export async function handleOAuthCallback(): Promise<RedirectAuthCheckResult> {
  if (!supabase || typeof window === 'undefined') {
    return { user: null, error: null, hadPendingRedirect: false };
  }

  const isCallbackPath = isOAuthCallbackPath(window.location.pathname);
  const searchParams = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashRaw);

  const oauthError =
    searchParams.get('error') ||
    hashParams.get('error') ||
    searchParams.get('error_code') ||
    hashParams.get('error_code');
  const oauthErrorDesc =
    searchParams.get('error_description') || hashParams.get('error_description') || oauthError;
  const code = searchParams.get('code');
  const accessToken = hashParams.get('access_token');
  const refreshToken = hashParams.get('refresh_token');
  const hasImplicitToken = Boolean(accessToken);
  const hadPendingRedirect = Boolean(
    isCallbackPath || code || oauthError || hasImplicitToken || hashParams.has('refresh_token')
  );

  // Deduplicate pending callback handling across React StrictMode remounts so a single-use
  // PKCE code is never exchanged twice and never emits a duplicate expired error.
  const callbackKey = hadPendingRedirect
    ? `${window.location.pathname}|${code || ''}|${accessToken ? 'hash' : ''}|${oauthError || ''}`
    : null;

  if (callbackKey) {
    const settled = settledOAuthCallbackResults.get(callbackKey);
    if (settled) return settled;
    if (inFlightOAuthCallback && lastOAuthCallbackKey === callbackKey) {
      return inFlightOAuthCallback;
    }
  }

  const readVerifierPresence = (): { inLocal: boolean; inSession: boolean } => {
    let inLocal = false;
    let inSession = false;
    try {
      inLocal = Boolean(window.localStorage?.getItem(SUPABASE_PKCE_VERIFIER_KEY));
    } catch {}
    try {
      inSession = Boolean(window.sessionStorage?.getItem(SUPABASE_PKCE_VERIFIER_KEY));
    } catch {}
    return { inLocal, inSession };
  };

  const verifierBeforeExchange = readVerifierPresence();
  const pendingMeta = readPendingOAuthMeta();
  const currentOrigin = getCleanOAuthOrigin();
  const isVercelPreview = isVercelPreviewOrigin(currentOrigin);
  const expectedRedirectTo =
    pendingMeta?.redirectTo ||
    getDebugLastRedirectTo() ||
    getOAuthCallbackUrl() ||
    '';

  let originMatchesRedirect = false;
  try {
    originMatchesRedirect = expectedRedirectTo
      ? new URL(expectedRedirectTo).origin === currentOrigin
      : false;
  } catch {}

  const recordDiag = (
    reason: OAuthCallbackReason,
    hadSession: boolean,
    sessionStatus: string,
    detail?: string
  ) => {
    if (!hadPendingRedirect) return;
    recordDebugOAuthDiagnostics({
      reason,
      detail,
      currentOrigin,
      redirectTo: expectedRedirectTo,
      originMatchesRedirect,
      isVercelPreview,
      sessionStatus,
      verifierInLocalStorage: verifierBeforeExchange.inLocal,
      verifierInSessionStorage: verifierBeforeExchange.inSession,
      hadCode: Boolean(code),
      hadHashToken: hasImplicitToken,
      hadSession,
      timestamp: new Date().toLocaleTimeString(),
    });
  };

  const runExchange = async (): Promise<RedirectAuthCheckResult> => {
    const finalize = (result: RedirectAuthCheckResult): RedirectAuthCheckResult => {
      if (hadPendingRedirect) {
        clearOAuthPendingFlag();
        clearPendingOAuthMeta();
        cleanOAuthCallbackUrl();
      }
      if (callbackKey) {
        settledOAuthCallbackResults.set(callbackKey, result);
        if (lastOAuthCallbackKey === callbackKey) {
          inFlightOAuthCallback = null;
        }
      }
      return result;
    };

    const applySession = (session: Session): RedirectAuthCheckResult => {
      cachedSession = session;
      cachedAuthUser = mapSupabaseUser(session.user, session);
      const label = session.user?.email || session.user?.id?.slice(0, 8) || 'active';
      recordDiag('ok', true, `signed_in (${label})`);
      return finalize({
        user: cachedAuthUser,
        error: null,
        hadPendingRedirect,
        reason: 'ok',
      });
    };

    const expiredError = {
      code: 'oauth_session_timeout',
      message: 'OAuth session expire ho gaya. Kripya dobara Google se sign in karein.',
    };

    // 0. If a valid session/auth user is already present, clear URL and never emit an error
    try {
      const { data: existingData } = await supabase.auth.getSession();
      if (existingData?.session?.user) {
        return applySession(existingData.session);
      }
    } catch {}

    // 1. Explicit OAuth error returned in query/hash (e.g. user cancelled consent)
    if (oauthError) {
      const existing = await waitForSupabaseSession(1000);
      if (existing) {
        return applySession(existing);
      }
      const cancelled = isOAuthCancelError(oauthError, oauthErrorDesc || undefined);
      const errSource: OAuthCallbackReason = cancelled
        ? 'cancelled'
        : hashParams.has('error') || hashParams.has('error_code')
        ? 'hash_error'
        : 'exchange_error';
      const detailMsg = oauthErrorDesc || oauthError;
      const errPayload = { code: oauthError, message: detailMsg };
      recordDiag(errSource, false, 'guest (no session)', `${oauthError}: ${detailMsg}`);
      if (!cancelled) {
        recordDebugError('oauth', errPayload, `${currentOrigin}${window.location.pathname}`);
      }
      return finalize({
        user: null,
        error: errPayload,
        hadPendingRedirect: true,
        cancelled,
        reason: errSource,
      });
    }

    // 2. PKCE authorization code exchange (?code=...)
    if (code) {
      const hasVerifier = verifierBeforeExchange.inLocal || verifierBeforeExchange.inSession;

      // If verifier is missing (e.g. Vercel preview -> production bounce or cleared storage),
      // still wait briefly for any valid session before reporting missing_verifier.
      if (!hasVerifier) {
        const recoveredSession = await waitForSupabaseSession(2000);
        if (recoveredSession) {
          return applySession(recoveredSession);
        }
        const missingErr = {
          code: 'missing_verifier',
          message: !originMatchesRedirect
            ? `OAuth redirected across domains (${currentOrigin} vs ${expectedRedirectTo}). PKCE code_verifier missing.`
            : 'PKCE code_verifier missing from localStorage and sessionStorage.',
        };
        recordDiag('missing_verifier', false, 'guest (no session)', missingErr.message);
        recordDebugError('oauth', missingErr, `${SUPABASE_URL}/auth/v1/token?grant_type=pkce`);
        return finalize({
          user: null,
          error: missingErr,
          hadPendingRedirect: true,
          reason: 'missing_verifier',
        });
      }

      let exchangeError: any = null;
      try {
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (data?.session) {
          return applySession(data.session);
        }
        if (error) {
          exchangeError = error;
        }
      } catch (err) {
        exchangeError = err;
      }

      // Wait for Supabase session to settle (covers lock contention / already-completed exchange)
      const recoveredSession = await waitForSupabaseSession(OAUTH_CALLBACK_TIMEOUT_MS);
      if (recoveredSession) {
        return applySession(recoveredSession);
      }

      const rawErrMsg = String(exchangeError?.message || exchangeError?.error_description || '').trim();
      const lowerErrMsg = rawErrMsg.toLowerCase();
      const reason: OAuthCallbackReason = isOAuthCancelError(exchangeError, rawErrMsg)
        ? 'cancelled'
        : lowerErrMsg.includes('code verifier')
        ? 'missing_verifier'
        : exchangeError
        ? 'exchange_error'
        : 'no_session_after_timeout';

      const finalError = exchangeError || expiredError;
      recordDiag(
        reason,
        false,
        'guest (no session)',
        rawErrMsg || 'No session returned after exchange and timeout'
      );
      if (reason !== 'cancelled') {
        recordDebugError('oauth', finalError, `${SUPABASE_URL}/auth/v1/token?grant_type=pkce`);
      }
      return finalize({
        user: null,
        error: finalError,
        hadPendingRedirect: true,
        cancelled: reason === 'cancelled',
        reason,
      });
    }

    // 3. Implicit token hash return (#access_token=...&refresh_token=...)
    if (hasImplicitToken) {
      let setSessionError: any = null;
      if (accessToken && refreshToken) {
        try {
          const { data, error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (data?.session) {
            return applySession(data.session);
          }
          if (error) {
            setSessionError = error;
          }
        } catch (err) {
          setSessionError = err;
        }
      }

      const recoveredSession = await waitForSupabaseSession(OAUTH_CALLBACK_TIMEOUT_MS);
      if (recoveredSession) {
        return applySession(recoveredSession);
      }

      const rawHashErr = String(setSessionError?.message || '').trim();
      const reason: OAuthCallbackReason = setSessionError
        ? 'hash_error'
        : 'no_session_after_timeout';
      const finalError = setSessionError || expiredError;
      recordDiag(
        reason,
        false,
        'guest (no session)',
        rawHashErr || 'No session returned from hash token before timeout'
      );
      recordDebugError('oauth', finalError, `${SUPABASE_URL}/auth/v1/token#implicit`);
      return finalize({
        user: null,
        error: finalError,
        hadPendingRedirect: true,
        reason,
      });
    }

    // 4. Bare /auth/callback path (params may be settling or stripped across domain bounce)
    if (isCallbackPath) {
      const recoveredSession = await waitForSupabaseSession(OAUTH_CALLBACK_TIMEOUT_MS);
      if (recoveredSession) {
        return applySession(recoveredSession);
      }
      recordDiag(
        'no_session_after_timeout',
        false,
        'guest (no session)',
        'Returned to /auth/callback without code/hash and no session resolved before timeout.'
      );
      return finalize({
        user: null,
        error: expiredError,
        hadPendingRedirect: true,
        reason: 'no_session_after_timeout',
      });
    }

    // 5. Normal page load — read persisted session cleanly without showing any OAuth error banner
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) return { user: null, error: null, hadPendingRedirect: false };
      cachedSession = data.session ?? null;
      cachedAuthUser = mapSupabaseUser(data.session?.user ?? null, data.session);
      return { user: cachedAuthUser, error: null, hadPendingRedirect: false };
    } catch {
      return { user: null, error: null, hadPendingRedirect: false };
    }
  };

  if (callbackKey) {
    lastOAuthCallbackKey = callbackKey;
    inFlightOAuthCallback = runExchange();
    return inFlightOAuthCallback;
  }

  return runExchange();
}

export async function checkRedirectAuthResult(): Promise<RedirectAuthCheckResult> {
  return handleOAuthCallback();
}

export async function signInWithEmail(email: string, pass: string): Promise<AppAuthUser> {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password: pass });
  if (error) throw error;
  cachedSession = data.session;
  cachedAuthUser = mapSupabaseUser(data.user, data.session);
  if (!cachedAuthUser) throw new Error('Unable to read signed-in user session.');
  return cachedAuthUser;
}

export async function registerWithEmail(
  email: string,
  pass: string,
  displayName: string,
  username?: string
): Promise<AppAuthUser> {
  const client = getSupabaseClient();
  const cleanUsername = (username || displayName).trim() || displayName;
  const avatar = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(displayName)}`;

  const { data, error } = await client.auth.signUp({
    email,
    password: pass,
    options: {
      data: {
        full_name: displayName,
        name: displayName,
        user_name: cleanUsername,
        avatar_url: avatar,
      },
    },
  });
  if (error) throw error;
  if (!data.user) throw new Error('Registration did not return a user.');

  cachedSession = data.session;
  cachedAuthUser = mapSupabaseUser(data.user, data.session);
  if (!cachedAuthUser) throw new Error('Unable to read registered user session.');

  if (data.session) {
    await syncUserProfile({
      id: data.user.id,
      name: displayName,
      username: cleanUsername,
      email,
      avatar,
      bio: 'Creator on Jhalak Reels 🇮🇳',
      followersCount: 0,
      followingCount: 0,
      postsCount: 0,
      watchHours: 0,
    });
  }

  return cachedAuthUser;
}

export async function signInGuest(): Promise<AppAuthUser> {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.signInAnonymously();
  if (error) throw error;
  cachedSession = data.session;
  cachedAuthUser = mapSupabaseUser(data.user, data.session);
  if (!cachedAuthUser) throw new Error('Anonymous sign-in is disabled in Supabase Auth.');
  return cachedAuthUser;
}

export async function logOutSupabase(): Promise<void> {
  cachedSession = null;
  cachedAuthUser = null;
  if (!supabase) return;
  await supabase.auth.signOut();
}

export function subscribeToAuthState(callback: (user: AppAuthUser | null) => void): () => void {
  if (!supabase) {
    callback(null);
    return () => {};
  }

  supabase.auth.getSession().then(({ data }) => {
    cachedSession = data.session ?? null;
    cachedAuthUser = mapSupabaseUser(data.session?.user ?? null, data.session);
    callback(cachedAuthUser);
  });

  const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
    cachedSession = session ?? null;
    cachedAuthUser = mapSupabaseUser(session?.user ?? null, session);
    callback(cachedAuthUser);
  });

  return () => {
    subscription.subscription.unsubscribe();
  };
}

// ==============================================================================
// ROW MAPPERS
// ==============================================================================
// Public creator columns explicitly exclude private `email`.
const PUBLIC_USER_COLUMNS =
  'id, username, name, avatar, banner_url, bio, website, followers_count, following_count, posts_count, watch_hours, is_verified, creator_category, daily_reels_count, daily_photos_count, last_upload_date, created_at, updated_at';
const PUBLIC_USER_COLUMNS_LEGACY =
  'id, username, name, avatar, bio, website, followers_count, following_count, posts_count, watch_hours, is_verified, creator_category, daily_reels_count, daily_photos_count, last_upload_date, created_at, updated_at';
const PUBLIC_USER_COLUMNS_MIN =
  'id, username, name, avatar, bio, followers_count, following_count, posts_count, is_verified';
const OWN_USER_COLUMNS = `${PUBLIC_USER_COLUMNS}, email`;
const OWN_USER_COLUMNS_LEGACY = `${PUBLIC_USER_COLUMNS_LEGACY}, email`;
const OWN_USER_COLUMNS_MIN = `${PUBLIC_USER_COLUMNS_MIN}, email`;

function isMissingColumnError(err: any, columnName?: string): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || err.details || '').toLowerCase();
  if (!columnName) {
    return (
      code === '42703' ||
      code === 'PGRST204' ||
      msg.includes('does not exist') ||
      (msg.includes('could not find') && msg.includes('column'))
    );
  }
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes(columnName.toLowerCase()) &&
      (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('could not find')))
  );
}

function isMissingRpcError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    (msg.includes('function') && msg.includes('does not exist'))
  );
}

function formatStableBannerUrl(rawUrl: unknown, updatedAt?: unknown): string {
  const raw = String(rawUrl || '').trim();
  if (!raw || raw === 'null' || raw === 'undefined') return '';
  if (raw.startsWith('data:') || raw.startsWith('blob:')) return raw;
  // Preserve any existing version query param so URL stays identical across renders/reloads
  try {
    const parsed = new URL(raw);
    if (parsed.searchParams.has('v')) {
      return parsed.toString();
    }
    const ts = updatedAt ? Date.parse(String(updatedAt)) : NaN;
    if (Number.isFinite(ts) && ts > 0) {
      parsed.searchParams.set('v', String(ts));
      return parsed.toString();
    }
    return raw;
  } catch {
    return raw;
  }
}

function replaceBannerVersionParam(rawUrl: string, versionToken: string): string {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    parsed.searchParams.set('v', versionToken);
    return parsed.toString();
  } catch {
    const cleaned = raw.replace(/([?&])v=[^&]*&?/g, '$1').replace(/[?&]$/, '');
    const sep = cleaned.includes('?') ? '&' : '?';
    return `${cleaned}${sep}v=${encodeURIComponent(versionToken)}`;
  }
}

function mapUserRow(row: any, options?: { includeEmail?: boolean }): User {
  const rowId = String(row.id);
  const currentUid = (cachedAuthUser?.uid || cachedSession?.user?.id || '').trim();
  const canIncludeEmail = Boolean(options?.includeEmail || (currentUid && rowId === currentUid));
  return {
    id: rowId,
    username: String(row.username || row.name || 'creator'),
    name: String(row.name || row.username || 'Creator'),
    avatar: String(row.avatar || ''),
    bannerUrl: formatStableBannerUrl(row.banner_url || row.cover_url, row.updated_at),
    bio: String(row.bio || ''),
    email: canIncludeEmail ? String(row.email || '') : '',
    website: String(row.website || ''),
    followersCount: Number(row.followers_count || 0),
    followingCount: Number(row.following_count || 0),
    postsCount: Number(row.posts_count || 0),
    watchHours: Number(row.watch_hours || 0),
    dailyReelsCount: Number(row.daily_reels_count || 0),
    dailyPhotosCount: Number(row.daily_photos_count || 0),
    lastUploadDate: String(row.last_upload_date || ''),
    isVerified: Boolean(row.is_verified),
    creatorCategory: row.creator_category || undefined,
  };
}

function mapPostRow(row: any): Post {
  const rawTags: string[] = Array.isArray(row.tags) ? row.tags.map(String) : [];
  const isLongVideo = rawTags.some((t) => t === '__vtype:long');
  const durTag = rawTags.find((t) => /^__dur:\d+$/.test(t));
  const durationSeconds = durTag ? Number(durTag.split(':')[1]) : undefined;
  const premTag = rawTags.find((t) => /^__prem:\d+$/.test(t));
  const premiereAt = premTag ? Number(premTag.split(':')[1]) : undefined;
  const visibleTags = rawTags.filter(
    (t) => !t.startsWith('__vtype:') && !t.startsWith('__dur:') && !t.startsWith('__prem:')
  );
  const rawCaption = String(row.caption || '');
  let title: string | undefined;
  let description: string | undefined;
  if (isLongVideo && rawCaption) {
    const parts = rawCaption.split(/\n{2,}/);
    title = parts[0]?.trim() || rawCaption.trim();
    description = parts.slice(1).join('\n\n').trim() || undefined;
  }

  return {
    id: String(row.id),
    userId: String(row.user_id || ''),
    authorId: String(row.author_id || row.user_id || ''),
    creatorId: String(row.creator_id || row.user_id || ''),
    userEmail: String(row.user_email || ''),
    username: String(row.username || 'creator'),
    userAvatar: String(row.user_avatar || ''),
    isVerified: Boolean(row.is_verified),
    privacy: row.privacy === 'private' || row.is_private ? 'private' : 'public',
    isPrivate: Boolean(row.is_private || row.privacy === 'private'),
    location: row.location || undefined,
    mediaType: row.media_type === 'image' ? 'image' : 'video',
    mediaUrl: String(row.media_url || ''),
    downloadURL: String(row.download_url || row.media_url || ''),
    thumbnailUrl: String(row.thumbnail_url || ''),
    caption: rawCaption,
    tags: visibleTags,
    category: row.category || undefined,
    likesCount: Number(row.likes_count || 0),
    commentsCount: Number(row.comments_count || 0),
    viewsCount: Number(row.views_count || 0),
    likedBy: Array.isArray(row.liked_by) ? row.liked_by : [],
    comments: Array.isArray(row.comments) ? row.comments : [],
    isLiked: false,
    isSaved: false,
    filter: row.filter || undefined,
    audioTitle: row.audio_title || undefined,
    audioArtist: row.audio_artist || undefined,
    audioUrl: row.audio_url || undefined,
    audioCover: row.audio_cover || undefined,
    language: row.language || undefined,
    productTag: row.product_tag || undefined,
    timestamp: String(row.timestamp_label || 'Just now'),
    createdAt: Number(row.created_at_ms || Date.now()),
    createdAtIso: String(row.created_at_iso || new Date().toISOString()),
    isUserCreated: true,
    ...(isLongVideo ? { videoType: 'long' as const, title, description, durationSeconds } : {}),
    ...(premiereAt && premiereAt > 0 ? { premiereAt } : {}),
  };
}

// ==============================================================================
// DEBUG & AUTH HELPERS FOR DB READS/WRITES
// ==============================================================================
export interface DbMutationResult {
  ok: boolean;
  error?: { code?: string; message: string; status?: number | string };
  likesCount?: number;
  likedBy?: string[];
  targetUserId?: string;
}

function logDbFailure(
  table: string,
  operation: string,
  error: unknown,
  status?: number | string,
  columns?: string
): void {
  const errObj = (error && typeof error === 'object' ? error : {}) as Record<string, any>;
  const resolvedStatus = status ?? errObj.status ?? errObj.statusCode ?? errObj.code;
  const qualifiedTable = table.includes('.') ? table : `public.${table}`;
  recordDebugError(
    'db',
    error,
    `${qualifiedTable} (${operation})${columns ? ` [${columns}]` : ''}`,
    resolvedStatus,
    { table: qualifiedTable, columns }
  );
  console.warn(`[Supabase] ${qualifiedTable} (${operation}) failed:`, {
    table: qualifiedTable,
    columns,
    status: resolvedStatus,
    code: errObj.code,
    message: errObj.message || String(error),
  });
}

export async function requireActiveAuthSession(): Promise<{
  userId: string;
  accessToken: string;
  reason?: string;
}> {
  if (!supabase) return { userId: '', accessToken: '', reason: 'client_unavailable' };
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      logDbFailure('auth', 'getSession', error, (error as any)?.status);
      return { userId: '', accessToken: '', reason: error.message };
    }

    let session = data?.session || null;
    if (!session || !session.access_token || !session.user?.id) {
      return { userId: '', accessToken: '', reason: 'no_active_session' };
    }

    // Refresh once if the JWT is expired or within 15 seconds of expiring
    const nowSec = Math.floor(Date.now() / 1000);
    if (session.expires_at && session.expires_at <= nowSec + 15) {
      const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
      if (refreshErr || !refreshed?.session?.access_token || !refreshed?.session?.user?.id) {
        if (refreshErr) logDbFailure('auth', 'refreshSession', refreshErr, (refreshErr as any)?.status);
        return { userId: '', accessToken: '', reason: 'session_expired' };
      }
      session = refreshed.session;
    }

    return { userId: session.user.id, accessToken: session.access_token };
  } catch (err: any) {
    logDbFailure('auth', 'getSession', err);
    return { userId: '', accessToken: '', reason: err?.message || 'session_check_failed' };
  }
}

export async function getAuthenticatedUserId(): Promise<string> {
  const { userId } = await requireActiveAuthSession();
  return userId;
}

// ==============================================================================
// USERS & PROFILES (SUPABASE POSTGRES)
// ==============================================================================
const inFlightUserSyncs = new Map<string, Promise<Partial<User> | null>>();
const recentSyncedProfiles = new Map<string, { at: number; profile: Partial<User> | null }>();
const SYNC_USER_COOLDOWN_MS = 10_000;

function normalizeUsernameBase(raw: string, userId: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 22);
  if (cleaned.length >= 2) return cleaned;
  const idClean = userId.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || 'user';
  return `user_${idClean}`;
}

function isUsernameUniqueViolation(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const blob = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`.toLowerCase();
  return code === '23505' && (blob.includes('users_username_key') || blob.includes('username'));
}

export async function syncUserProfile(
  userData: Partial<User> & { id: string }
): Promise<Partial<User> | null> {
  if (!supabase || !userData.id) return null;

  const userId = userData.id.trim();
  if (!userId) return null;

  // Deduplicate concurrent auth/login sync calls so parallel triggers never race on public.users
  const existingInFlight = inFlightUserSyncs.get(userId);
  if (existingInFlight) {
    return existingInFlight;
  }

  // Skip redundant back-to-back syncs for the exact same user within a short window
  const recent = recentSyncedProfiles.get(userId);
  if (recent && Date.now() - recent.at < SYNC_USER_COOLDOWN_MS) {
    return recent.profile;
  }

  const runSync = async (): Promise<Partial<User> | null> => {
    if (!supabase) return null;
    try {
      const today = new Date().toISOString().split('T')[0];

      // 1. Always look up existing profile strictly by id first (own row only)
      let { data: existing, error: selectError } = await supabase
        .from('users')
        .select(OWN_USER_COLUMNS)
        .eq('id', userId)
        .maybeSingle();

      if (selectError && isMissingColumnError(selectError)) {
        const legacyRes = await supabase
          .from('users')
          .select(OWN_USER_COLUMNS_LEGACY)
          .eq('id', userId)
          .maybeSingle();
        if (legacyRes.error && isMissingColumnError(legacyRes.error)) {
          const minRes = await supabase
            .from('users')
            .select(OWN_USER_COLUMNS_MIN)
            .eq('id', userId)
            .maybeSingle();
          existing = minRes.data as any;
          selectError = minRes.error;
        } else {
          existing = legacyRes.data as any;
          selectError = legacyRes.error;
        }
      }

      if (selectError) {
        logDbFailure('users', 'select:sync', selectError, undefined, 'id');
      }

      const incomingEmail = String(userData.email || '').trim().toLowerCase();
      const incomingName = String(userData.name || '').trim();
      const incomingAvatar = String(userData.avatar || '').trim();
      const incomingBio = typeof userData.bio === 'string' ? userData.bio : '';
      const incomingWebsite = typeof userData.website === 'string' ? userData.website : '';

      // 2. Existing user row: NEVER overwrite existing.username (prevents HTTP 409 / 23505)
      if (existing) {
        const updatePatch: Record<string, any> = {};
        const resetDaily = existing.last_upload_date !== today;

        if (resetDaily) {
          updatePatch.daily_reels_count = 0;
          updatePatch.daily_photos_count = 0;
          updatePatch.last_upload_date = today;
        }
        if (!String(existing.email || '').trim() && incomingEmail) {
          updatePatch.email = incomingEmail;
        }
        if (!String(existing.name || '').trim() && incomingName) {
          updatePatch.name = incomingName;
        }
        if (!String(existing.avatar || '').trim() && incomingAvatar) {
          updatePatch.avatar = incomingAvatar;
        }
        if (!String(existing.bio || '').trim() && incomingBio) {
          updatePatch.bio = incomingBio;
        }
        if (!String(existing.website || '').trim() && incomingWebsite) {
          updatePatch.website = incomingWebsite;
        }
        if (existing.creator_category == null && userData.creatorCategory) {
          updatePatch.creator_category = userData.creatorCategory;
        }

        // Only fill username if the existing row literally has none
        const needsGeneratedUsername = !String(existing.username || '').trim();
        if (needsGeneratedUsername) {
          const idClean = userId.toLowerCase().replace(/[^a-z0-9]/g, '');
          const base = normalizeUsernameBase(
            userData.username || incomingName || incomingEmail.split('@')[0] || '',
            userId
          );
          updatePatch.username = `${base}_${idClean.slice(0, 6) || Math.floor(1000 + Math.random() * 9000)}`;
        }

        if (Object.keys(updatePatch).length === 0) {
          const mapped = mapUserRow(existing);
          recentSyncedProfiles.set(userId, { at: Date.now(), profile: mapped });
          return mapped;
        }

        updatePatch.updated_at = new Date().toISOString();
        let { data: updated, error: updateError } = await supabase
          .from('users')
          .update(updatePatch)
          .eq('id', userId)
          .select(OWN_USER_COLUMNS)
          .maybeSingle();

        if (updateError && isMissingColumnError(updateError, 'banner_url')) {
          const legacyUpd = await supabase
            .from('users')
            .update(updatePatch)
            .eq('id', userId)
            .select(OWN_USER_COLUMNS_LEGACY)
            .maybeSingle();
          updated = legacyUpd.data as any;
          updateError = legacyUpd.error;
        }

        if (updateError) {
          // If a generated fallback username collided, retry once without touching username
          if (needsGeneratedUsername && isUsernameUniqueViolation(updateError)) {
            delete updatePatch.username;
            if (Object.keys(updatePatch).length > 1) {
              await supabase.from('users').update(updatePatch).eq('id', userId);
            }
          } else {
            logDbFailure('users', 'update:sync', updateError, undefined, Object.keys(updatePatch).join(','));
          }
          const fallbackMapped = mapUserRow(existing);
          recentSyncedProfiles.set(userId, { at: Date.now(), profile: fallbackMapped });
          return fallbackMapped;
        }

        const mapped = updated ? mapUserRow(updated) : mapUserRow({ ...existing, ...updatePatch });
        recentSyncedProfiles.set(userId, { at: Date.now(), profile: mapped });
        emitDbChange('users', { id: userId });
        return mapped;
      }

      // 3. Row does not exist yet: insert with generated/fallback username, retrying with unique suffix on 23505
      const emailPrefix = incomingEmail ? incomingEmail.split('@')[0] : '';
      const fallbackName = incomingName || userData.username || emailPrefix || 'Creator';
      const baseUsername = normalizeUsernameBase(
        userData.username || incomingName || emailPrefix || '',
        userId
      );
      const fallbackAvatar =
        incomingAvatar ||
        `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(fallbackName)}`;

      const idClean = userId.toLowerCase().replace(/[^a-z0-9]/g, '');
      const usernameCandidates = [
        baseUsername,
        `${baseUsername}_${idClean.slice(0, 4) || '1'}`,
        `${baseUsername}_${idClean.slice(0, 6) || Math.floor(1000 + Math.random() * 9000)}`,
        `${baseUsername}_${idClean.slice(0, 4)}_${Math.random().toString(36).slice(2, 6)}`,
      ];

      let lastError: any = null;
      for (const candidateUsername of usernameCandidates) {
        const insertPayload = {
          id: userId,
          email: incomingEmail,
          name: fallbackName,
          username: candidateUsername,
          avatar: fallbackAvatar,
          bio: incomingBio,
          website: incomingWebsite,
          followers_count: Number(userData.followersCount ?? 0),
          following_count: Number(userData.followingCount ?? 0),
          posts_count: Number(userData.postsCount ?? 0),
          watch_hours: Number(userData.watchHours ?? 0),
          is_verified: Boolean(userData.isVerified ?? false),
          creator_category: userData.creatorCategory ?? null,
          daily_reels_count: 0,
          daily_photos_count: 0,
          last_upload_date: today,
          updated_at: new Date().toISOString(),
        };

        let { data: inserted, error: insertError } = await supabase
          .from('users')
          .insert(insertPayload)
          .select(OWN_USER_COLUMNS)
          .maybeSingle();

        if (insertError && isMissingColumnError(insertError, 'banner_url')) {
          const legacyIns = await supabase
            .from('users')
            .insert(insertPayload)
            .select(OWN_USER_COLUMNS_LEGACY)
            .maybeSingle();
          inserted = legacyIns.data as any;
          insertError = legacyIns.error;
        }

        if (!insertError) {
          const mapped = inserted ? mapUserRow(inserted, { includeEmail: true }) : mapUserRow(insertPayload, { includeEmail: true });
          recentSyncedProfiles.set(userId, { at: Date.now(), profile: mapped });
          emitDbChange('users', { id: userId });
          return mapped;
        }

        lastError = insertError;

        // If another concurrent call inserted this user id first, treat as success cleanly
        if (String(insertError.code || '') === '23505') {
          let { data: racedRow, error: racedErr } = await supabase
            .from('users')
            .select(OWN_USER_COLUMNS)
            .eq('id', userId)
            .maybeSingle();
          if (racedErr && isMissingColumnError(racedErr, 'banner_url')) {
            const legacyRaced = await supabase
              .from('users')
              .select(OWN_USER_COLUMNS_LEGACY)
              .eq('id', userId)
              .maybeSingle();
            racedRow = legacyRaced.data as any;
          }
          if (racedRow) {
            const mapped = mapUserRow(racedRow, { includeEmail: true });
            recentSyncedProfiles.set(userId, { at: Date.now(), profile: mapped });
            return mapped;
          }
          if (isUsernameUniqueViolation(insertError)) {
            continue;
          }
        }

        // Non-retryable error — stop immediately so we don't spam Supabase
        break;
      }

      if (lastError) {
        logDbFailure('users', 'insert:sync', lastError, undefined, 'id,username,email');
      }
      return null;
    } catch (err) {
      logDbFailure('users', 'syncUserProfile', err);
      return null;
    } finally {
      inFlightUserSyncs.delete(userId);
    }
  };

  const promise = runSync();
  inFlightUserSyncs.set(userId, promise);
  return promise;
}

export async function updateUserProfile(
  userId: string,
  data: {
    name: string;
    username: string;
    avatar: string;
    bio?: string;
    website?: string;
  }
): Promise<void> {
  if (!supabase || !userId) return;
  try {
    const { error } = await supabase
      .from('users')
      .update({
        name: data.name,
        username: data.username,
        avatar: data.avatar,
        bio: data.bio ?? '',
        website: data.website ?? '',
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId);

    if (error) logDbFailure('users', 'update', error);

    if (cachedAuthUser?.uid === userId) {
      await supabase.auth.updateUser({
        data: {
          full_name: data.name || data.username,
          name: data.name || data.username,
          user_name: data.username,
          avatar_url: data.avatar,
        },
      });
    }
    emitDbChange('users', { id: userId });
  } catch (err) {
    logDbFailure('users', 'update', err);
  }
}

export async function updateUserBanner(
  userId: string,
  bannerUrl: string
): Promise<{ ok: boolean; bannerUrl?: string; error?: string; missingColumn?: boolean }> {
  if (!userId) return { ok: false, error: 'Missing user id.' };
  if (!supabase) return { ok: false, error: 'Database unavailable.' };

  // Strict guard: only allow updating the signed-in user's own banner_url
  const sessionUid = cachedAuthUser?.uid || cachedSession?.user?.id || '';
  if (sessionUid && sessionUid !== userId) {
    return { ok: false, error: 'Cannot update another creator banner.' };
  }

  const normalizedUrl = (bannerUrl || '').trim();

  const isMissingColErr = (err: any, col: string) => {
    if (!err) return false;
    const code = String(err.code || '').toUpperCase();
    const msg = String(err.message || err.details || '').toLowerCase();
    return (
      code === '42703' ||
      code === 'PGRST204' ||
      (msg.includes(col.toLowerCase()) &&
        (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('could not find')))
    );
  };

  try {
    const { data, error } = await supabase
      .from('users')
      .update({
        banner_url: normalizedUrl,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId)
      .select('id, banner_url')
      .maybeSingle();

    if (error) {
      // Fall back gracefully if DB schema uses cover_url instead of banner_url
      if (isMissingColErr(error, 'banner_url')) {
        const { data: coverData, error: coverErr } = await supabase
          .from('users')
          .update({
            cover_url: normalizedUrl,
            updated_at: new Date().toISOString(),
          })
          .eq('id', userId)
          .select('id, cover_url')
          .maybeSingle();
        if (!coverErr) {
          if (!coverData) {
            return { ok: false, error: 'Could not update profile banner (user row not found or blocked by RLS).' };
          }
          const syncedCover = String((coverData as any).cover_url || '').trim();
          emitDbChange('users', { id: userId });
          return { ok: true, bannerUrl: syncedCover };
        }
        if (isMissingColErr(coverErr, 'cover_url')) {
          return { ok: false, missingColumn: true };
        }
        logDbFailure('users', 'update:cover_url', coverErr);
        return { ok: false, error: coverErr.message };
      }
      logDbFailure('users', 'update:banner_url', error);
      return { ok: false, error: error.message };
    }

    if (!data) {
      return {
        ok: false,
        error: 'Banner could not be saved to your profile row (check RLS / sign-in).',
      };
    }

    const syncedBanner = String((data as any).banner_url || (data as any).cover_url || '').trim();
    emitDbChange('users', { id: userId });
    return { ok: true, bannerUrl: syncedBanner };
  } catch (err: any) {
    logDbFailure('users', 'update:banner_url', err);
    return { ok: false, error: err?.message || 'Could not save banner.' };
  }
}

/**
 * Fetch a creator's authoritative public `banner_url` from `public.users`.
 * Queries strictly by `id` first; falls back to case-insensitive `username`
 * ONLY when no row exists for `id` (or when `id` was not supplied).
 */
export async function fetchPublicUserBanner(
  userId?: string,
  username?: string
): Promise<{ bannerUrl: string; userId?: string; found: boolean; error?: string }> {
  if (!supabase) return { bannerUrl: '', found: false, error: 'Database unavailable.' };

  const cleanId = (userId || '').trim();
  const cleanUsername = (username || '').replace(/^@/, '').trim();

  const extractBanner = (row: any) => {
    return formatStableBannerUrl(row?.banner_url || row?.cover_url, row?.updated_at);
  };

  try {
    if (cleanId) {
      let { data, error } = await supabase
        .from('users')
        .select('id, banner_url, updated_at')
        .eq('id', cleanId)
        .maybeSingle();
      if (error && isMissingColumnError(error)) {
        const noTsRes = await supabase
          .from('users')
          .select('id, banner_url')
          .eq('id', cleanId)
          .maybeSingle();
        if (noTsRes.error && isMissingColumnError(noTsRes.error, 'banner_url')) {
          const coverRes = await supabase
            .from('users')
            .select('id, cover_url')
            .eq('id', cleanId)
            .maybeSingle();
          data = coverRes.data as any;
          error = coverRes.error;
        } else {
          data = noTsRes.data as any;
          error = noTsRes.error;
        }
      }
      if (error) {
        logDbFailure('users', 'select:banner_by_id', error);
        return { bannerUrl: '', found: false, error: error.message };
      }
      if (data) {
        return {
          bannerUrl: extractBanner(data),
          userId: String(data.id),
          found: true,
        };
      }
    }

    if (cleanUsername) {
      let { data: byUname, error: unameErr } = await supabase
        .from('users')
        .select('id, banner_url, updated_at')
        .ilike('username', cleanUsername)
        .maybeSingle();
      if (unameErr && isMissingColumnError(unameErr)) {
        const noTsRes = await supabase
          .from('users')
          .select('id, banner_url')
          .ilike('username', cleanUsername)
          .maybeSingle();
        if (noTsRes.error && isMissingColumnError(noTsRes.error, 'banner_url')) {
          const coverRes = await supabase
            .from('users')
            .select('id, cover_url')
            .ilike('username', cleanUsername)
            .maybeSingle();
          byUname = coverRes.data as any;
          unameErr = coverRes.error;
        } else {
          byUname = noTsRes.data as any;
          unameErr = noTsRes.error;
        }
      }
      if (unameErr) {
        logDbFailure('users', 'select:banner_by_username', unameErr);
        return { bannerUrl: '', found: false, error: unameErr.message };
      }
      if (byUname) {
        return {
          bannerUrl: extractBanner(byUname),
          userId: String(byUname.id),
          found: true,
        };
      }
    }

    return { bannerUrl: '', found: false };
  } catch (err: any) {
    logDbFailure('users', 'fetchPublicUserBanner', err);
    return { bannerUrl: '', found: false, error: err?.message || 'Could not load banner.' };
  }
}

/**
 * Upload a creator's profile banner to `banners/${auth.uid()}/banner.<ext>` (upsert: true)
 * and persist its public URL into `public.users.banner_url` so public profile visitors see it.
 */
export async function uploadProfileBanner(
  fileOrBlob: File | Blob,
  userId: string
): Promise<{
  ok: boolean;
  url?: string;
  path?: string;
  persistedDb?: boolean;
  missingColumn?: boolean;
  error?: string;
}> {
  const cleanUserId = (userId || '').trim();
  const sessionUid = (cachedAuthUser?.uid || cachedSession?.user?.id || '').trim();
  if (!cleanUserId) return { ok: false, error: 'Missing user id.' };
  if (sessionUid && sessionUid !== cleanUserId) {
    return { ok: false, error: 'You can only update your own profile banner.' };
  }

  const uploaded = await uploadMediaToSupabaseStorage(fileOrBlob, 'banners', undefined, 'banner');
  if (!uploaded?.url) {
    return {
      ok: false,
      error: uploaded?.errorMessage || 'Could not upload banner to storage.',
    };
  }

  // Replace any previous v= token once on upload (not on render/reload) so upsert: true refreshes cleanly
  const publicBannerUrl = replaceBannerVersionParam(uploaded.url, String(Date.now()));

  const dbRes = await updateUserBanner(cleanUserId, publicBannerUrl);
  let syncedUrl = publicBannerUrl;
  if (dbRes.ok) {
    if (dbRes.bannerUrl) {
      syncedUrl = dbRes.bannerUrl;
    } else {
      const reloaded = await fetchPublicUserBanner(cleanUserId);
      if (reloaded.found && reloaded.bannerUrl) {
        syncedUrl = reloaded.bannerUrl;
      }
    }
  }

  return {
    ok: true,
    url: syncedUrl,
    path: uploaded.path,
    persistedDb: dbRes.ok,
    missingColumn: dbRes.missingColumn,
    error: !dbRes.ok && !dbRes.missingColumn ? dbRes.error : undefined,
  };
}

export async function getUserProfile(
  userId: string,
  userEmail?: string,
  options?: { strictById?: boolean }
): Promise<Partial<User> | null> {
  if (!supabase) return null;
  try {
    const cleanId = (userId || '').trim();
    const sessionUid = (cachedAuthUser?.uid || cachedSession?.user?.id || '').trim();
    const isOwnLookup = Boolean(cleanId && sessionUid && cleanId === sessionUid);
    const cols = isOwnLookup ? OWN_USER_COLUMNS : PUBLIC_USER_COLUMNS;
    const colsLegacy = isOwnLookup ? OWN_USER_COLUMNS_LEGACY : PUBLIC_USER_COLUMNS_LEGACY;

    const colsMin = isOwnLookup ? OWN_USER_COLUMNS_MIN : PUBLIC_USER_COLUMNS_MIN;

    if (cleanId) {
      let { data, error } = await supabase
        .from('users')
        .select(cols)
        .eq('id', cleanId)
        .maybeSingle();
      if (error && isMissingColumnError(error)) {
        const legacyRes = await supabase
          .from('users')
          .select(colsLegacy)
          .eq('id', cleanId)
          .maybeSingle();
        if (legacyRes.error && isMissingColumnError(legacyRes.error)) {
          const minRes = await supabase
            .from('users')
            .select(colsMin)
            .eq('id', cleanId)
            .maybeSingle();
          data = minRes.data as any;
          error = minRes.error;
        } else {
          data = legacyRes.data as any;
          error = legacyRes.error;
        }
      }
      if (error) logDbFailure('users', 'select:by_id', error);
      if (data) return mapUserRow(data, { includeEmail: isOwnLookup });

      // When viewing a specific targetUserId, never fall back to a different user by username/email
      if (options?.strictById) {
        return null;
      }

      const cleanUname = cleanId.replace(/^@/, '');
      let { data: byUname, error: unameErr } = await supabase
        .from('users')
        .select(PUBLIC_USER_COLUMNS)
        .ilike('username', cleanUname)
        .maybeSingle();
      if (unameErr && isMissingColumnError(unameErr)) {
        const legacyRes = await supabase
          .from('users')
          .select(PUBLIC_USER_COLUMNS_LEGACY)
          .ilike('username', cleanUname)
          .maybeSingle();
        if (legacyRes.error && isMissingColumnError(legacyRes.error)) {
          const minRes = await supabase
            .from('users')
            .select(PUBLIC_USER_COLUMNS_MIN)
            .ilike('username', cleanUname)
            .maybeSingle();
          byUname = minRes.data as any;
          unameErr = minRes.error;
        } else {
          byUname = legacyRes.data as any;
          unameErr = legacyRes.error;
        }
      }
      if (unameErr) logDbFailure('users', 'select:by_username', unameErr);
      if (byUname) return mapUserRow(byUname, { includeEmail: false });
    }

    if (options?.strictById) return null;

    // Only allow email lookup for the signed-in user's own email
    const cleanEmail = (userEmail || '').trim().toLowerCase();
    const sessionEmail = String(cachedAuthUser?.email || '').trim().toLowerCase();
    if (cleanEmail && sessionEmail && cleanEmail === sessionEmail) {
      let { data: byEmail, error: emailErr } = await supabase
        .from('users')
        .select(OWN_USER_COLUMNS)
        .eq('email', cleanEmail)
        .maybeSingle();
      if (emailErr && isMissingColumnError(emailErr)) {
        const legacyRes = await supabase
          .from('users')
          .select(OWN_USER_COLUMNS_LEGACY)
          .eq('email', cleanEmail)
          .maybeSingle();
        if (legacyRes.error && isMissingColumnError(legacyRes.error)) {
          const minRes = await supabase
            .from('users')
            .select(OWN_USER_COLUMNS_MIN)
            .eq('email', cleanEmail)
            .maybeSingle();
          byEmail = minRes.data as any;
          emailErr = minRes.error;
        } else {
          byEmail = legacyRes.data as any;
          emailErr = legacyRes.error;
        }
      }
      if (emailErr) logDbFailure('users', 'select:by_email', emailErr);
      if (byEmail) return mapUserRow(byEmail, { includeEmail: true });
    }
    return null;
  } catch (err) {
    logDbFailure('users', 'getUserProfile', err);
    return null;
  }
}

export async function loadUsers(): Promise<User[]> {
  if (!supabase) return [];
  try {
    let { data, error } = await supabase
      .from('users')
      .select(PUBLIC_USER_COLUMNS)
      .order('updated_at', { ascending: false })
      .limit(500);
    if (error && isMissingColumnError(error)) {
      const legacyRes = await supabase
        .from('users')
        .select(PUBLIC_USER_COLUMNS_LEGACY)
        .order('updated_at', { ascending: false })
        .limit(500);
      if (legacyRes.error && isMissingColumnError(legacyRes.error)) {
        const minRes = await supabase
          .from('users')
          .select(PUBLIC_USER_COLUMNS_MIN)
          .limit(500);
        data = minRes.data as any;
        error = minRes.error;
      } else {
        data = legacyRes.data as any;
        error = legacyRes.error;
      }
    }
    if (error) {
      logDbFailure('users', 'select:list', error);
      return [];
    }
    if (!Array.isArray(data)) return [];
    return data.map((row) => mapUserRow(row, { includeEmail: false }));
  } catch (err) {
    logDbFailure('users', 'select:list', err);
    return [];
  }
}

export function subscribeToUsers(callback: (users: User[]) => void): () => void {
  let cancelled = false;
  const runFetch = async () => {
    const list = await loadUsers();
    if (!cancelled) callback(list);
  };
  runFetch();
  const offUsers = onDbChange('users', runFetch);
  const offFollows = onDbChange('follows', runFetch);

  const offRealtime = subscribeToTableChanges('public:users-changes', 'users', runFetch);

  return () => {
    cancelled = true;
    offUsers();
    offFollows();
    offRealtime();
  };
}

export function subscribeToUserProfile(
  userId: string,
  callback: (profile: Partial<User> | null) => void
): () => void {
  if (!userId) return () => {};
  let cancelled = false;
  const runFetch = async () => {
    const profile = await getUserProfile(userId);
    if (!cancelled) callback(profile);
  };
  runFetch();
  const offUsers = onDbChange('users', runFetch);
  const offFollows = onDbChange('follows', runFetch);
  const offRealtime = subscribeToTableChanges(
    `public:user-${userId}`,
    'users',
    runFetch,
    `id=eq.${userId}`
  );

  return () => {
    cancelled = true;
    offUsers();
    offFollows();
    offRealtime();
  };
}

export async function checkAndIncrementDailyUpload(
  userId: string,
  mediaType: 'video' | 'image' | 'photo' | 'reel'
): Promise<{ allowed: boolean; remainingReels: number; remainingPhotos: number; reason?: string }> {
  const MAX_REELS = 3;
  const MAX_PHOTOS = 3;
  if (!supabase || !userId) {
    return { allowed: true, remainingReels: MAX_REELS, remainingPhotos: MAX_PHOTOS };
  }
  const isVideo = mediaType === 'video' || mediaType === 'reel';
  const today = new Date().toISOString().split('T')[0];

  try {
    const { data: existing } = await supabase
      .from('users')
      .select('daily_reels_count, daily_photos_count, posts_count, last_upload_date')
      .eq('id', userId)
      .maybeSingle();

    const dailyReels = existing?.last_upload_date === today ? Number(existing.daily_reels_count || 0) : 0;
    const dailyPhotos = existing?.last_upload_date === today ? Number(existing.daily_photos_count || 0) : 0;
    const postsCount = Number(existing?.posts_count || 0);

    if (isVideo) {
      if (dailyReels >= MAX_REELS) {
        return {
          allowed: false,
          remainingReels: 0,
          remainingPhotos: Math.max(0, MAX_PHOTOS - dailyPhotos),
          reason: `Daily Reels limit reached (max ${MAX_REELS} reels/day). Resets tomorrow!`,
        };
      }
      await supabase
        .from('users')
        .update({
          daily_reels_count: dailyReels + 1,
          daily_photos_count: dailyPhotos,
          posts_count: postsCount + 1,
          last_upload_date: today,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId);
      emitDbChange('users', { id: userId });
      return {
        allowed: true,
        remainingReels: MAX_REELS - (dailyReels + 1),
        remainingPhotos: Math.max(0, MAX_PHOTOS - dailyPhotos),
      };
    }

    if (dailyPhotos >= MAX_PHOTOS) {
      return {
        allowed: false,
        remainingReels: Math.max(0, MAX_REELS - dailyReels),
        remainingPhotos: 0,
        reason: `Daily Photos limit reached (max ${MAX_PHOTOS} photos/day). Resets tomorrow!`,
      };
    }
    await supabase
      .from('users')
      .update({
        daily_photos_count: dailyPhotos + 1,
        daily_reels_count: dailyReels,
        posts_count: postsCount + 1,
        last_upload_date: today,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId);
    emitDbChange('users', { id: userId });
    return {
      allowed: true,
      remainingReels: Math.max(0, MAX_REELS - dailyReels),
      remainingPhotos: MAX_PHOTOS - (dailyPhotos + 1),
    };
  } catch {
    return { allowed: true, remainingReels: MAX_REELS - 1, remainingPhotos: MAX_PHOTOS - 1 };
  }
}

export async function decrementUserPostsCount(userId: string): Promise<void> {
  if (!supabase || !cachedAuthUser || !userId) return;
  try {
    const { data } = await supabase
      .from('users')
      .select('posts_count')
      .eq('id', userId)
      .maybeSingle();
    const next = Math.max(0, Number(data?.posts_count || 0) - 1);
    await supabase.from('users').update({ posts_count: next }).eq('id', userId);
    emitDbChange('users', { id: userId });
  } catch {}
}

export async function logWatchTime(userId: string, secondsWatched: number): Promise<void> {
  if (!supabase || !cachedAuthUser || !userId || secondsWatched <= 0) return;
  try {
    const { data } = await supabase
      .from('users')
      .select('watch_hours')
      .eq('id', userId)
      .maybeSingle();
    const nextHours = Number(data?.watch_hours || 0) + secondsWatched / 3600;
    await supabase.from('users').update({ watch_hours: nextHours }).eq('id', userId);
  } catch {}
}

// ==============================================================================
// POSTS & REELS (SUPABASE POSTGRES)
// ==============================================================================
export async function savePost(post: Post): Promise<void> {
  if (!supabase || !post?.id || moderationService.isPermanentlyDeleted(post.id)) return;
  try {
    const normMedia = normalizePlayableUrl(post.mediaUrl);
    const normDownload = normalizePlayableUrl(post.downloadURL);
    const normThumb = normalizePlayableUrl(post.thumbnailUrl);
    const permanentUrl =
      [normDownload, normMedia].find((u) => Boolean(u) && !u.startsWith('blob:')) || '';
    const finalOwnerId = cachedAuthUser?.uid || post.userId || '';
    const createdAtMs = Number(post.createdAt || Date.now());
    const privacy = post.privacy === 'private' || post.isPrivate ? 'private' : 'public';

    const payload = {
      id: post.id,
      user_id: finalOwnerId,
      author_id: String(post.authorId || finalOwnerId),
      creator_id: String(post.creatorId || finalOwnerId),
      user_email: String(cachedAuthUser?.email || post.userEmail || '').toLowerCase(),
      username: String(post.username || 'creator'),
      user_avatar: String(post.userAvatar || ''),
      is_verified: Boolean(post.isVerified),
      privacy,
      is_private: privacy === 'private',
      location: post.location || null,
      media_type: post.mediaType === 'image' ? 'image' : 'video',
      media_url: permanentUrl,
      download_url: normDownload && !normDownload.startsWith('blob:') ? normDownload : permanentUrl,
      thumbnail_url: normThumb && !normThumb.startsWith('blob:') ? normThumb : '',
      caption:
        post.videoType === 'long' && post.title
          ? post.description?.trim()
            ? `${post.title.trim()}\n\n${post.description.trim()}`
            : post.title.trim()
          : String(post.caption || ''),
      tags: (() => {
        const baseTags = Array.isArray(post.tags)
          ? post.tags.filter(
              (t) => !t.startsWith('__vtype:') && !t.startsWith('__dur:') && !t.startsWith('__prem:')
            )
          : [];
        if (post.videoType === 'long') {
          baseTags.push('__vtype:long');
          if (typeof post.durationSeconds === 'number' && post.durationSeconds > 0) {
            baseTags.push(`__dur:${Math.round(post.durationSeconds)}`);
          }
        }
        if (typeof post.premiereAt === 'number' && post.premiereAt > 0) {
          baseTags.push(`__prem:${Math.round(post.premiereAt)}`);
        }
        return baseTags;
      })(),
      category: post.category || null,
      likes_count: Number(post.likesCount || 0),
      comments_count: Array.isArray(post.comments) ? post.comments.length : 0,
      views_count: Number(post.viewsCount || 0),
      liked_by: Array.isArray(post.likedBy) ? post.likedBy : [],
      comments: Array.isArray(post.comments) ? post.comments : [],
      filter: post.filter || null,
      audio_title: post.audioTitle || null,
      audio_artist: post.audioArtist || null,
      audio_url: post.audioUrl || null,
      audio_cover: post.audioCover || null,
      language: post.language || null,
      product_tag: post.productTag || null,
      timestamp_label: String(post.timestamp || 'Just now'),
      created_at_ms: createdAtMs,
      created_at_iso: String(post.createdAtIso || new Date(createdAtMs).toISOString()),
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase.from('posts').upsert(payload, { onConflict: 'id' });
    if (error) console.warn('[Supabase] savePost notice:', error.message);
    else emitDbChange('posts', { id: post.id });
  } catch (err) {
    console.warn('[Supabase] savePost notice:', err);
  }
}

export async function updatePostPrivacy(
  postId: string,
  privacy: 'public' | 'private'
): Promise<void> {
  if (!supabase || !postId) return;
  try {
    await supabase
      .from('posts')
      .update({ privacy, is_private: privacy === 'private', updated_at: new Date().toISOString() })
      .eq('id', postId);
    emitDbChange('posts', { id: postId });
  } catch {}
}

export async function loadPosts(): Promise<Post[]> {
  if (!supabase) return [];
  try {
    const { data, error } = await supabase
      .from('posts')
      .select('*')
      .order('created_at_ms', { ascending: false })
      .limit(200);
    if (error) {
      logDbFailure('posts', 'select:feed', error);
      return [];
    }
    if (!Array.isArray(data)) return [];
    return data.map(mapPostRow).filter((p) => !moderationService.isPermanentlyDeleted(p.id));
  } catch (err) {
    logDbFailure('posts', 'select:feed', err);
    return [];
  }
}

export async function loadUserPosts(
  userId: string,
  userEmail?: string,
  username?: string,
  options?: { strictById?: boolean }
): Promise<Post[]> {
  if (!supabase) return [];
  try {
    const cleanId = (userId || '').trim();
    const filters: string[] = [];
    if (cleanId) filters.push(`user_id.eq.${cleanId}`, `author_id.eq.${cleanId}`);
    // When strictly viewing a target user by ID, do not broaden the query with email or username
    if (!options?.strictById || !cleanId) {
      if (userEmail) filters.push(`user_email.eq.${userEmail.trim().toLowerCase()}`);
      if (username && (!options?.strictById || !cleanId)) {
        filters.push(`username.ilike.${username.replace(/^@/, '').trim()}`);
      }
    }
    if (filters.length === 0) return [];

    const { data, error } = await supabase
      .from('posts')
      .select('*')
      .or(filters.join(','))
      .order('created_at_ms', { ascending: false })
      .limit(200);
    if (error) {
      logDbFailure('posts', 'select:user_posts', error);
      return [];
    }
    if (!Array.isArray(data)) return [];
    return data.map(mapPostRow).filter((p) => !moderationService.isPermanentlyDeleted(p.id));
  } catch (err) {
    logDbFailure('posts', 'select:user_posts', err);
    return [];
  }
}

export function subscribeToPosts(callback: (posts: Post[]) => void): () => void {
  let cancelled = false;
  const runFetch = async () => {
    const list = await loadPosts();
    if (!cancelled) callback(list);
  };
  runFetch();
  const off = onDbChange('posts', runFetch);
  const offRealtime = subscribeToTableChanges('public:posts-changes', 'posts', runFetch);

  return () => {
    cancelled = true;
    off();
    offRealtime();
  };
}

export async function toggleLike(
  postId: string,
  isLiked: boolean,
  userId?: string,
  _username?: string
): Promise<DbMutationResult> {
  if (!supabase || !postId) {
    return { ok: false, error: { code: 'CLIENT_UNAVAILABLE', message: 'Supabase unavailable' } };
  }
  const actorId = await getAuthenticatedUserId();
  const effectiveUserId = actorId || '';
  if (!effectiveUserId) {
    const authErr = { code: 'AUTH_REQUIRED', message: 'Please sign in to like posts.' };
    logDbFailure('posts', 'toggleLike:auth', authErr, 401);
    return { ok: false, error: authErr };
  }
  if (userId && userId !== effectiveUserId) {
    // Always enforce the authenticated session user's ID for DB writes
    console.warn('[Supabase] toggleLike using authenticated session user ID over caller ID');
  }

  try {
    // Prefer scoped SECURITY DEFINER RPC (works with owner-only posts_update_own RLS)
    const { data: rpcData, error: rpcErr } = await supabase.rpc('toggle_post_like', {
      p_post_id: postId,
      p_is_liked: isLiked,
    });
    if (!rpcErr && rpcData) {
      const persistedLikedBy = Array.isArray(rpcData.liked_by) ? rpcData.liked_by : [];
      const persistedLikesCount = Number(rpcData.likes_count ?? persistedLikedBy.length);
      emitDbChange('posts', { id: String(rpcData.id || postId) });
      return { ok: true, likedBy: persistedLikedBy, likesCount: persistedLikesCount };
    }
    if (rpcErr && !isMissingRpcError(rpcErr)) {
      logDbFailure('posts', 'rpc:toggle_post_like', rpcErr);
      return {
        ok: false,
        error: { code: rpcErr.code, message: rpcErr.message },
      };
    }

    const cleanId = postId.replace(/^(?:reel|post)-/i, '').trim();
    const candidateIds = Array.from(
      new Set([postId, cleanId, `post-${cleanId}`, `reel-${cleanId}`].filter(Boolean))
    );

    const { data, error: selectError } = await supabase
      .from('posts')
      .select('id, liked_by')
      .in('id', candidateIds)
      .limit(1)
      .maybeSingle();

    if (selectError) {
      logDbFailure('posts', 'select:liked_by', selectError);
      return {
        ok: false,
        error: { code: selectError.code, message: selectError.message },
      };
    }

    if (!data?.id) {
      const notFoundErr = {
        code: 'PGRST116',
        message: `Post not found in database (${postId})`,
        status: 404,
      };
      logDbFailure('posts', 'select:liked_by', notFoundErr, 404);
      return { ok: false, error: notFoundErr };
    }

    const current = new Set<string>(Array.isArray(data.liked_by) ? data.liked_by : []);
    if (isLiked) current.add(effectiveUserId);
    else current.delete(effectiveUserId);
    const likedBy = Array.from(current);

    const { data: updatedRows, error: updateError } = await supabase
      .from('posts')
      .update({
        liked_by: likedBy,
        likes_count: likedBy.length,
        updated_at: new Date().toISOString(),
      })
      .eq('id', data.id)
      .select('id, liked_by, likes_count');

    if (updateError) {
      logDbFailure('posts', 'update:liked_by', updateError);
      return {
        ok: false,
        error: { code: updateError.code, message: updateError.message },
      };
    }

    if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
      const rlsErr = {
        code: 'RLS_NO_ROWS',
        message: 'Like update did not affect any rows (check RLS or session).',
        status: 403,
      };
      logDbFailure('posts', 'update:liked_by', rlsErr, 403);
      return { ok: false, error: rlsErr };
    }

    const persisted = updatedRows[0];
    const persistedLikedBy = Array.isArray(persisted.liked_by) ? persisted.liked_by : likedBy;
    const persistedLikesCount = Number(persisted.likes_count ?? persistedLikedBy.length);

    emitDbChange('posts', { id: data.id });
    return { ok: true, likedBy: persistedLikedBy, likesCount: persistedLikesCount };
  } catch (err: any) {
    logDbFailure('posts', 'toggleLike', err);
    return { ok: false, error: { code: err?.code, message: err?.message || 'Failed to update like' } };
  }
}

export async function incrementViewCount(
  postId: string,
  _viewerId?: string,
  _authorId?: string,
  _authorUsername?: string
): Promise<void> {
  if (!supabase || !cachedAuthUser || !postId) return;
  try {
    const { error: rpcErr } = await supabase.rpc('increment_post_view', {
      p_post_id: postId,
    });
    if (!rpcErr) return;
    if (!isMissingRpcError(rpcErr)) return;

    const { data } = await supabase
      .from('posts')
      .select('views_count')
      .eq('id', postId)
      .maybeSingle();
    const next = Number(data?.views_count || 0) + 1;
    await supabase.from('posts').update({ views_count: next }).eq('id', postId);
  } catch {}
}

export async function addComment(postId: string, comment: Comment): Promise<void> {
  if (!supabase || !cachedAuthUser || !postId) return;
  try {
    const { error: rpcErr } = await supabase.rpc('add_post_comment', {
      p_post_id: postId,
      p_comment: comment,
    });
    if (!rpcErr) {
      emitDbChange('posts', { id: postId });
      return;
    }
    if (!isMissingRpcError(rpcErr)) {
      logDbFailure('posts', 'rpc:add_post_comment', rpcErr);
      return;
    }

    const { data, error: selectErr } = await supabase
      .from('posts')
      .select('comments')
      .eq('id', postId)
      .maybeSingle();
    if (selectErr) {
      logDbFailure('posts', 'select:comments', selectErr);
      return;
    }
    const list: Comment[] = Array.isArray(data?.comments) ? [...data.comments] : [];
    if (!list.some((c) => c.id === comment.id)) {
      list.push(comment);
    }
    const { error: updateErr } = await supabase
      .from('posts')
      .update({
        comments: list,
        comments_count: list.length,
        updated_at: new Date().toISOString(),
      })
      .eq('id', postId);
    if (updateErr) logDbFailure('posts', 'update:comments', updateErr);
    else emitDbChange('posts', { id: postId });
  } catch (err) {
    logDbFailure('posts', 'addComment', err);
  }
}

export async function deletePost(
  postId: string,
  _requesterOwnerId?: string,
  _requesterOwnerEmail?: string
): Promise<void> {
  if (!supabase || !postId) return;
  try {
    const { error } = await supabase.from('posts').delete().eq('id', postId);
    if (error) logDbFailure('posts', 'delete', error);
    else emitDbChange('posts', { id: postId });
  } catch (err) {
    logDbFailure('posts', 'delete', err);
  }
}

// ==============================================================================
// FOLLOWS / FOLLOWERS / FOLLOWING (SUPABASE POSTGRES)
// ==============================================================================
async function resolveUserId(
  identifier?: string,
  fallbackUsername?: string
): Promise<string> {
  if (!supabase) return '';
  const clean = (identifier || '').replace(/^@/, '').trim();
  if (clean) {
    const { data: direct, error: directErr } = await supabase
      .from('users')
      .select('id')
      .eq('id', clean)
      .maybeSingle();
    if (directErr) logDbFailure('users', 'resolveUserId:by_id', directErr);
    if (direct?.id) return direct.id;

    const { data: byUname, error: unameErr } = await supabase
      .from('users')
      .select('id')
      .ilike('username', clean)
      .maybeSingle();
    if (unameErr) logDbFailure('users', 'resolveUserId:by_username', unameErr);
    if (byUname?.id) return byUname.id;
  }

  const cleanFallback = (fallbackUsername || '').replace(/^@/, '').trim();
  if (cleanFallback && cleanFallback !== clean) {
    const { data: byFallback, error: fbErr } = await supabase
      .from('users')
      .select('id')
      .ilike('username', cleanFallback)
      .maybeSingle();
    if (fbErr) logDbFailure('users', 'resolveUserId:by_fallback', fbErr);
    if (byFallback?.id) return byFallback.id;
  }
  return '';
}

async function syncFollowCounts(followerId: string, targetId: string) {
  if (!supabase) return;
  try {
    const [
      { count: followingCount, error: followingErr, status: followingStatus },
      { count: followersCount, error: followersErr, status: followersStatus },
    ] = await Promise.all([
      supabase
        .from('follows')
        .select('follower_id', { count: 'exact', head: true })
        .eq('follower_id', followerId),
      supabase
        .from('follows')
        .select('following_id', { count: 'exact', head: true })
        .eq('following_id', targetId),
    ]);

    if (followingErr) logDbFailure('follows', 'count:following', followingErr, followingStatus, 'follower_id');
    if (followersErr) logDbFailure('follows', 'count:followers', followersErr, followersStatus, 'following_id');

    // Update the authenticated user's own following_count (allowed by RLS auth.uid() = id)
    if (!followingErr) {
      const { error: selfUpdateErr, status: selfStatus } = await supabase
        .from('users')
        .update({ following_count: followingCount || 0, updated_at: new Date().toISOString() })
        .eq('id', followerId);
      if (selfUpdateErr) {
        logDbFailure('users', 'update:following_count', selfUpdateErr, selfStatus, 'following_count, updated_at');
      }
    }

    // Attempt target followers_count sync non-fatally (RLS may restrict updating another user's row)
    if (!followersErr && targetId && targetId !== followerId) {
      const { error: targetUpdateErr, status: targetStatus } = await supabase
        .from('users')
        .update({ followers_count: followersCount || 0, updated_at: new Date().toISOString() })
        .eq('id', targetId);
      if (targetUpdateErr) {
        recordDebugError(
          'db',
          targetUpdateErr,
          'public.users (update:followers_count non-fatal) [followers_count, updated_at]',
          targetStatus || targetUpdateErr.code,
          { table: 'public.users', columns: 'followers_count, updated_at' }
        );
      }
    }
  } catch (err) {
    logDbFailure('users', 'syncFollowCounts', err);
  }
}

function updateLocalFollowCache(
  userId: string,
  targetUsername: string,
  targetUserId: string | undefined,
  isFollowing: boolean
): void {
  try {
    const cleanTarget = (targetUsername || '').replace(/^@/, '').trim();
    const apply = (map: Record<string, boolean>) => {
      if (cleanTarget) {
        map[cleanTarget] = isFollowing;
        map[`@${cleanTarget}`] = isFollowing;
        map[cleanTarget.toLowerCase()] = isFollowing;
        map[`@${cleanTarget.toLowerCase()}`] = isFollowing;
      }
      if (targetUserId) map[targetUserId] = isFollowing;
    };

    const localKey = `ig_following_${userId}`;
    const raw = localStorage.getItem(localKey);
    const map = raw ? JSON.parse(raw) : {};
    apply(map);
    localStorage.setItem(localKey, JSON.stringify(map));

    const globalRaw = localStorage.getItem('ig_followed_users');
    const globalMap = globalRaw ? JSON.parse(globalRaw) : {};
    apply(globalMap);
    localStorage.setItem('ig_followed_users', JSON.stringify(globalMap));
  } catch {}
}

export async function toggleFollowUser(
  currentUserId: string,
  _currentUsername: string,
  targetUsername: string,
  targetUserId?: string,
  isFollowing: boolean = true,
  _currentUserInfo?: { name?: string; avatar?: string; bio?: string; isVerified?: boolean }
): Promise<DbMutationResult> {
  if (!supabase) {
    return { ok: false, error: { code: 'CLIENT_UNAVAILABLE', message: 'Supabase unavailable' } };
  }
  const cleanTargetUsername = (targetUsername || '').replace(/^@/, '').trim();
  if (!cleanTargetUsername && !targetUserId) {
    return { ok: false, error: { code: 'INVALID_TARGET', message: 'Missing target user' } };
  }

  const session = await requireActiveAuthSession();
  const authUserId = session.userId;
  if (!authUserId) {
    const authErr = {
      code: 'AUTH_REQUIRED',
      message: 'Please sign in with Google to follow creators.',
      status: 401,
    };
    logDbFailure(
      'follows',
      `auth_required (${session.reason || 'no_session'})`,
      authErr,
      401,
      'follower_id, following_id'
    );
    return { ok: false, error: authErr };
  }
  if (currentUserId && currentUserId !== authUserId) {
    console.warn('[Supabase] toggleFollowUser using authenticated session user ID over caller ID');
  }

  const followColumns = 'follower_id, following_id';
  try {
    const resolvedTarget = await resolveUserId(targetUserId, cleanTargetUsername);
    if (!resolvedTarget) {
      const notFoundErr = {
        code: 'USER_NOT_FOUND',
        message: `Target user not found in Supabase (${targetUserId || cleanTargetUsername})`,
        status: 404,
      };
      logDbFailure('follows', 'resolveUserId', notFoundErr, 404, followColumns);
      return { ok: false, error: notFoundErr };
    }
    if (resolvedTarget === authUserId) {
      return { ok: false, error: { code: 'SELF_FOLLOW', message: 'You cannot follow yourself.' } };
    }

    if (isFollowing) {
      // Use INSERT (not UPSERT) because public.follows only grants SELECT/INSERT/DELETE (no UPDATE)
      const { error, status } = await supabase
        .from('follows')
        .insert({ follower_id: authUserId, following_id: resolvedTarget });

      // 23505 = unique_violation (already following) — treat as idempotent success
      if (error && error.code !== '23505') {
        logDbFailure('follows', 'insert', error, status, followColumns);
        return {
          ok: false,
          error: { code: error.code, message: error.message, status },
        };
      }
    } else {
      const { error, status } = await supabase
        .from('follows')
        .delete()
        .eq('follower_id', authUserId)
        .eq('following_id', resolvedTarget);
      if (error) {
        logDbFailure('follows', 'delete', error, status, followColumns);
        return {
          ok: false,
          error: { code: error.code, message: error.message, status },
        };
      }
    }

    // Only persist to localStorage cache after Supabase confirms the write succeeded
    updateLocalFollowCache(authUserId, cleanTargetUsername, resolvedTarget, isFollowing);
    if (targetUserId && targetUserId !== resolvedTarget) {
      updateLocalFollowCache(authUserId, cleanTargetUsername, targetUserId, isFollowing);
    }

    // Non-fatal follow count sync (never fails a succeeded follow/unfollow)
    syncFollowCounts(authUserId, resolvedTarget).catch(() => {});
    emitDbChange('follows', {
      targetUserId: resolvedTarget,
      targetUsername: cleanTargetUsername,
      isFollowing,
    });
    return { ok: true, targetUserId: resolvedTarget };
  } catch (err: any) {
    logDbFailure('follows', isFollowing ? 'insert' : 'delete', err, err?.status, followColumns);
    return {
      ok: false,
      error: { code: err?.code, message: err?.message || 'Follow request failed', status: err?.status },
    };
  }
}

export async function loadFollowedUsers(userId: string): Promise<string[]> {
  if (!supabase || !userId) return [];
  try {
    const { data, error, status } = await supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', userId);
    if (error) {
      logDbFailure('follows', 'select:followed_users', error, status, 'follower_id, following_id');
      return [];
    }
    const ids = (data || []).map((r: any) => String(r.following_id));
    if (ids.length === 0) return [];
    const { data: userRows, error: usersErr, status: usersStatus } = await supabase
      .from('users')
      .select('id, username')
      .in('id', ids);
    if (usersErr) logDbFailure('users', 'select:followed_usernames', usersErr, usersStatus, 'id, username');
    const keys = new Set<string>(ids);
    for (const row of userRows || []) {
      if (row.username) {
        keys.add(row.username);
        keys.add(row.username.toLowerCase());
      }
    }
    return Array.from(keys);
  } catch (err) {
    logDbFailure('follows', 'select:followed_users', err, undefined, 'follower_id, following_id');
    return [];
  }
}

export async function loadFollowersList(userId: string, username?: string): Promise<User[]> {
  if (!supabase) return [];
  try {
    const resolved = await resolveUserId(userId, username);
    if (!resolved) return [];
    const { data: edges, error: edgeErr, status: edgeStatus } = await supabase
      .from('follows')
      .select('follower_id')
      .eq('following_id', resolved);
    if (edgeErr) {
      logDbFailure('follows', 'select:followers', edgeErr, edgeStatus, 'follower_id, following_id');
      return [];
    }
    const ids = (edges || []).map((e: any) => String(e.follower_id));
    if (ids.length === 0) return [];
    let { data: usersData, error: usersErr, status: usersStatus } = await supabase
      .from('users')
      .select(PUBLIC_USER_COLUMNS)
      .in('id', ids);
    if (usersErr && isMissingColumnError(usersErr)) {
      const legacyRes = await supabase
        .from('users')
        .select(PUBLIC_USER_COLUMNS_LEGACY)
        .in('id', ids);
      if (legacyRes.error && isMissingColumnError(legacyRes.error)) {
        const minRes = await supabase
          .from('users')
          .select(PUBLIC_USER_COLUMNS_MIN)
          .in('id', ids);
        usersData = minRes.data as any;
        usersErr = minRes.error;
        usersStatus = minRes.status;
      } else {
        usersData = legacyRes.data as any;
        usersErr = legacyRes.error;
        usersStatus = legacyRes.status;
      }
    }
    if (usersErr) {
      logDbFailure('users', 'select:followers_profiles', usersErr, usersStatus, PUBLIC_USER_COLUMNS);
      return [];
    }
    return (usersData || []).map((row) => mapUserRow(row, { includeEmail: false }));
  } catch (err) {
    logDbFailure('follows', 'select:followers', err, undefined, 'follower_id, following_id');
    return [];
  }
}

export async function loadFollowingList(userId: string, username?: string): Promise<User[]> {
  if (!supabase) return [];
  try {
    const resolved = await resolveUserId(userId, username);
    if (!resolved) return [];
    const { data: edges, error: edgeErr, status: edgeStatus } = await supabase
      .from('follows')
      .select('following_id')
      .eq('follower_id', resolved);
    if (edgeErr) {
      logDbFailure('follows', 'select:following', edgeErr, edgeStatus, 'follower_id, following_id');
      return [];
    }
    const ids = (edges || []).map((e: any) => String(e.following_id));
    if (ids.length === 0) return [];
    let { data: usersData, error: usersErr, status: usersStatus } = await supabase
      .from('users')
      .select(PUBLIC_USER_COLUMNS)
      .in('id', ids);
    if (usersErr && isMissingColumnError(usersErr)) {
      const legacyRes = await supabase
        .from('users')
        .select(PUBLIC_USER_COLUMNS_LEGACY)
        .in('id', ids);
      if (legacyRes.error && isMissingColumnError(legacyRes.error)) {
        const minRes = await supabase
          .from('users')
          .select(PUBLIC_USER_COLUMNS_MIN)
          .in('id', ids);
        usersData = minRes.data as any;
        usersErr = minRes.error;
        usersStatus = minRes.status;
      } else {
        usersData = legacyRes.data as any;
        usersErr = legacyRes.error;
        usersStatus = legacyRes.status;
      }
    }
    if (usersErr) {
      logDbFailure('users', 'select:following_profiles', usersErr, usersStatus, PUBLIC_USER_COLUMNS);
      return [];
    }
    return (usersData || []).map((row) => mapUserRow(row, { includeEmail: false }));
  } catch (err) {
    logDbFailure('follows', 'select:following', err, undefined, 'follower_id, following_id');
    return [];
  }
}

export function subscribeToFollowersList(
  userId: string,
  callback: (users: User[]) => void,
  username?: string
): () => void {
  let cancelled = false;
  const runFetch = async () => {
    const list = await loadFollowersList(userId, username);
    if (!cancelled) callback(list);
  };
  runFetch();
  const offFollows = onDbChange('follows', runFetch);
  const offUsers = onDbChange('users', runFetch);
  const channelKey = `public:followers-${(userId || username || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const offRealtime = subscribeToTableChanges(channelKey, 'follows', runFetch);

  return () => {
    cancelled = true;
    offFollows();
    offUsers();
    offRealtime();
  };
}

export function subscribeToFollowingList(
  userId: string,
  callback: (users: User[]) => void,
  username?: string
): () => void {
  let cancelled = false;
  const runFetch = async () => {
    const list = await loadFollowingList(userId, username);
    if (!cancelled) callback(list);
  };
  runFetch();
  const offFollows = onDbChange('follows', runFetch);
  const offUsers = onDbChange('users', runFetch);
  const channelKey = `public:following-${(userId || username || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const offRealtime = subscribeToTableChanges(channelKey, 'follows', runFetch);

  return () => {
    cancelled = true;
    offFollows();
    offUsers();
    offRealtime();
  };
}

// ==============================================================================
// VIDEO & MEDIA STORAGE (SUPABASE STORAGE BUCKET: "media")
// ==============================================================================
export interface SupabaseUploadResult {
  url: string;
  path?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface SupabaseAudioObject {
  id: string;
  title: string;
  audioUrl: string;
  path: string;
  sizeBytes: number;
  language?: string;
  createdAt?: string;
}

export async function listSupabaseAudioTracks(): Promise<SupabaseAudioObject[]> {
  if (!supabase) return [];
  const audioExtRe = /\.(mp3|wav|m4a|ogg)$/i;
  const collected: SupabaseAudioObject[] = [];

  const inferLang = (name: string): string | undefined => {
    const lower = name.toLowerCase();
    if (lower.includes('bhojpuri') || lower.includes('bhoj')) return 'Bhojpuri';
    if (lower.includes('hindi')) return 'Hindi';
    if (lower.includes('punjabi')) return 'Punjabi';
    if (lower.includes('folk') || lower.includes('dholak')) return 'Folk & Dholak';
    return undefined;
  };

  const toTitle = (fileName: string): string =>
    fileName
      .replace(/\.[^/.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\b(bhojpuri|hindi|licensed|original)\b/gi, (m) => m.charAt(0).toUpperCase() + m.slice(1).toLowerCase())
      .trim() || 'Licensed Audio';

  try {
    const { data: rootEntries, error } = await supabase.storage
      .from(SUPABASE_STORAGE_BUCKET)
      .list('audio', { limit: 100, sortBy: { column: 'name', order: 'asc' } });

    if (error || !Array.isArray(rootEntries)) {
      return [];
    }

    for (const entry of rootEntries) {
      if (!entry?.name) continue;
      if (audioExtRe.test(entry.name)) {
        const storagePath = `audio/${entry.name}`;
        const { data: pubData } = supabase.storage
          .from(SUPABASE_STORAGE_BUCKET)
          .getPublicUrl(storagePath);
        if (pubData?.publicUrl) {
          collected.push({
            id: `sb-audio-${entry.name.replace(/[^a-zA-Z0-9_-]/g, '-')}`,
            title: toTitle(entry.name),
            audioUrl: pubData.publicUrl,
            path: storagePath,
            sizeBytes: Number((entry.metadata as any)?.size || 0),
            language: inferLang(entry.name),
            createdAt: entry.created_at,
          });
        }
      } else if (!entry.id || !entry.name.includes('.')) {
        // Subfolder under audio/ (e.g. audio/hindi/, audio/bhojpuri/, audio/{uid}/)
        const { data: subEntries } = await supabase.storage
          .from(SUPABASE_STORAGE_BUCKET)
          .list(`audio/${entry.name}`, { limit: 100, sortBy: { column: 'name', order: 'asc' } });
        if (Array.isArray(subEntries)) {
          for (const sub of subEntries) {
            if (!sub?.name || !audioExtRe.test(sub.name)) continue;
            const storagePath = `audio/${entry.name}/${sub.name}`;
            const { data: pubData } = supabase.storage
              .from(SUPABASE_STORAGE_BUCKET)
              .getPublicUrl(storagePath);
            if (pubData?.publicUrl) {
              collected.push({
                id: `sb-audio-${entry.name}-${sub.name}`.replace(/[^a-zA-Z0-9_-]/g, '-'),
                title: toTitle(sub.name),
                audioUrl: pubData.publicUrl,
                path: storagePath,
                sizeBytes: Number((sub.metadata as any)?.size || 0),
                language: inferLang(entry.name) || inferLang(sub.name),
                createdAt: sub.created_at,
              });
            }
          }
        }
      }
    }
  } catch {
    return [];
  }

  return collected;
}

const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const ALLOWED_VIDEO_MIME_TO_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-m4v': 'mp4',
  'video/3gpp': '3gp',
};

const ALLOWED_AUDIO_MIME_TO_EXT: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'audio/aac': 'm4a',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
};

const EXT_FALLBACK_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  '3gp': 'video/3gpp',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
};

const UPLOAD_SIZE_LIMITS_BYTES = {
  image: 15 * 1024 * 1024,
  avatarOrThumbnail: 10 * 1024 * 1024,
  audio: 25 * 1024 * 1024,
  video: 105 * 1024 * 1024,
  longVideo: 500 * 1024 * 1024,
};

export async function uploadMediaToSupabaseStorage(
  fileOrBlob: File | Blob,
  folder: 'reels' | 'videos' | 'photos' | 'thumbnails' | 'stories' | 'avatars' | 'banners' | 'audio' = 'reels',
  onProgress?: (percent: number, bytesTransferred?: number, totalBytes?: number) => void,
  mediaId?: string,
  signal?: AbortSignal
): Promise<SupabaseUploadResult> {
  if (!fileOrBlob || fileOrBlob.size <= 0) {
    return {
      url: '',
      errorCode: 'EMPTY_FILE',
      errorMessage: 'Selected file is empty.',
    };
  }
  if (signal?.aborted) {
    return { url: '', errorCode: 'ABORTED', errorMessage: 'Upload cancelled.' };
  }

  const rawMime = String(fileOrBlob.type || '').toLowerCase();
  const baseMime = rawMime.split(';')[0].trim();
  const fileName = fileOrBlob instanceof File ? fileOrBlob.name.toLowerCase() : '';
  const nameExt = fileName.includes('.') ? fileName.split('.').pop() || '' : '';
  const resolvedMime = baseMime || EXT_FALLBACK_MIME[nameExt] || '';

  const isAudioMime = resolvedMime in ALLOWED_AUDIO_MIME_TO_EXT;
  const isVideoMime = resolvedMime in ALLOWED_VIDEO_MIME_TO_EXT;
  const isImageMime = resolvedMime in ALLOWED_IMAGE_MIME_TO_EXT;

  if (!isAudioMime && !isVideoMime && !isImageMime) {
    return {
      url: '',
      errorCode: 'INVALID_FILE_TYPE',
      errorMessage: 'Unsupported file type. Upload a valid MP4/WebM/MOV video, JPG/PNG/WebP/GIF image, or MP3/WAV/M4A/OGG audio file.',
    };
  }

  if (folder === 'audio' && !isAudioMime) {
    return {
      url: '',
      errorCode: 'INVALID_FILE_TYPE',
      errorMessage: 'Audio uploads must be MP3, WAV, M4A, OGG, or WebM audio files.',
    };
  }
  if ((folder === 'photos' || folder === 'thumbnails' || folder === 'avatars' || folder === 'banners') && !isImageMime) {
    return {
      url: '',
      errorCode: 'INVALID_FILE_TYPE',
      errorMessage: 'Image uploads must be JPG, PNG, WebP, or GIF files.',
    };
  }
  if (folder === 'reels' && !isVideoMime) {
    return {
      url: '',
      errorCode: 'INVALID_FILE_TYPE',
      errorMessage: 'Reel uploads must be MP4, WebM, MOV, or 3GP video files.',
    };
  }

  const maxLimit = isAudioMime
    ? UPLOAD_SIZE_LIMITS_BYTES.audio
    : folder === 'videos' && isVideoMime
    ? UPLOAD_SIZE_LIMITS_BYTES.longVideo
    : isVideoMime
    ? UPLOAD_SIZE_LIMITS_BYTES.video
    : folder === 'avatars' || folder === 'thumbnails' || folder === 'banners'
    ? UPLOAD_SIZE_LIMITS_BYTES.avatarOrThumbnail
    : UPLOAD_SIZE_LIMITS_BYTES.image;

  if (fileOrBlob.size > maxLimit) {
    const mbLimit = Math.round(maxLimit / (1024 * 1024));
    return {
      url: '',
      errorCode: 'FILE_TOO_LARGE',
      errorMessage: `File size exceeds the ${mbLimit} MB limit for ${folder}.`,
    };
  }

  const ext = isAudioMime
    ? ALLOWED_AUDIO_MIME_TO_EXT[resolvedMime]
    : isVideoMime
    ? ALLOWED_VIDEO_MIME_TO_EXT[resolvedMime]
    : ALLOWED_IMAGE_MIME_TO_EXT[resolvedMime];
  const contentType = resolvedMime;

  const ownerFolder = cachedAuthUser?.uid || 'public';
  const assignedId = (mediaId || `${folder}_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`)
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `${assignedId}.${ext}`;
  const storagePath = `${folder}/${ownerFolder}/${filename}`;

  // 1. Primary: Direct upload to Supabase Storage bucket ("media")
  if (supabase) {
    try {
      // Use XHR for large videos so users get true 0–100% byte progress & instant Cancel support
      if (folder === 'videos' && SUPABASE_URL && SUPABASE_ANON_KEY && typeof XMLHttpRequest !== 'undefined') {
        const accessToken = (await cachedAuthUser?.getIdToken().catch(() => '')) || SUPABASE_ANON_KEY;
        const xhrResult = await new Promise<{ ok: boolean; status: number; message?: string; aborted?: boolean }>((resolve) => {
          if (signal?.aborted) {
            resolve({ ok: false, status: 0, aborted: true, message: 'Upload cancelled.' });
            return;
          }
          const xhr = new XMLHttpRequest();
          const encodedPath = storagePath.split('/').map(encodeURIComponent).join('/');
          xhr.open('POST', `${SUPABASE_URL}/storage/v1/object/${SUPABASE_STORAGE_BUCKET}/${encodedPath}`, true);
          xhr.setRequestHeader('apikey', SUPABASE_ANON_KEY);
          xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
          xhr.setRequestHeader('Content-Type', contentType);
          xhr.setRequestHeader('x-upsert', 'true');

          const onAbort = () => {
            try { xhr.abort(); } catch {}
            resolve({ ok: false, status: 0, aborted: true, message: 'Upload cancelled.' });
          };
          signal?.addEventListener('abort', onAbort, { once: true });

          xhr.upload.onprogress = (evt) => {
            if (evt.lengthComputable && evt.total > 0 && onProgress) {
              const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
              onProgress(pct, evt.loaded, evt.total);
            }
          };

          xhr.onload = () => {
            signal?.removeEventListener('abort', onAbort);
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve({ ok: true, status: xhr.status });
            } else {
              let msg = `Supabase Storage HTTP ${xhr.status}`;
              try {
                const body = JSON.parse(xhr.responseText || '{}');
                msg = body.message || body.error || msg;
              } catch {}
              resolve({ ok: false, status: xhr.status, message: msg });
            }
          };

          xhr.onerror = () => {
            signal?.removeEventListener('abort', onAbort);
            resolve({ ok: false, status: 0, message: 'Network error while uploading video.' });
          };

          xhr.send(fileOrBlob);
        });

        if (xhrResult.aborted) {
          return { url: '', errorCode: 'ABORTED', errorMessage: 'Upload cancelled.' };
        }
        if (xhrResult.ok) {
          const { data: pubData } = supabase.storage
            .from(SUPABASE_STORAGE_BUCKET)
            .getPublicUrl(storagePath);
          if (pubData?.publicUrl) {
            if (onProgress) onProgress(100, fileOrBlob.size, fileOrBlob.size);
            return { url: pubData.publicUrl, path: storagePath };
          }
        } else {
          const friendly =
            xhrResult.status === 413 || /maximum allowed size|payload too large|entity too large/i.test(xhrResult.message || '')
              ? 'File size exceeds the server/bucket limit. Try compressing the video or selecting a smaller file.'
              : xhrResult.message || 'Video upload failed.';
          return {
            url: '',
            errorCode: xhrResult.status === 413 ? 'FILE_TOO_LARGE' : `HTTP_${xhrResult.status}`,
            errorMessage: friendly,
          };
        }
      }

      if (onProgress) onProgress(15, 0, fileOrBlob.size);
      const { error } = await supabase.storage
        .from(SUPABASE_STORAGE_BUCKET)
        .upload(storagePath, fileOrBlob, {
          contentType,
          upsert: true,
        });

      if (!error) {
        const { data: pubData } = supabase.storage
          .from(SUPABASE_STORAGE_BUCKET)
          .getPublicUrl(storagePath);
        if (pubData?.publicUrl) {
          if (onProgress) onProgress(100, fileOrBlob.size, fileOrBlob.size);
          return { url: pubData.publicUrl, path: storagePath };
        }
      }

      // 2. Fallback: Authenticated server-side upload proxy using SUPABASE_SERVICE_ROLE_KEY
      const accessToken = await cachedAuthUser?.getIdToken().catch(() => '');
      if (accessToken) {
        const formData = new FormData();
        formData.append('folder', folder);
        formData.append('filename', filename);
        formData.append('media', fileOrBlob, filename);

        const res = await fetch('/api/supabase/upload', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          body: formData,
          signal,
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.url) {
            if (onProgress) onProgress(100, fileOrBlob.size, fileOrBlob.size);
            return { url: data.url, path: data.path };
          }
        }
        const serverErr = await res.json().catch(() => ({}));
        return {
          url: '',
          errorCode: error ? 'STORAGE_UPLOAD_ERROR' : `HTTP_${res.status}`,
          errorMessage:
            error?.message ||
            serverErr?.error ||
            `Supabase Storage upload failed (HTTP ${res.status}).`,
        };
      }

      return {
        url: '',
        errorCode: 'STORAGE_UPLOAD_ERROR',
        errorMessage: error?.message || 'Supabase Storage upload failed.',
      };
    } catch (err: any) {
      return {
        url: '',
        errorCode: 'STORAGE_EXCEPTION',
        errorMessage: err?.message || 'Supabase Storage upload error.',
      };
    }
  }

  return {
    url: '',
    errorCode: 'SUPABASE_NOT_CONFIGURED',
    errorMessage:
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.',
  };
}

export async function uploadMediaToStorage(
  fileOrBlob: File | Blob,
  folder: 'reels' | 'photos' | 'thumbnails' | 'stories' | 'avatars' = 'reels',
  onProgress?: (percent: number) => void,
  mediaId?: string
): Promise<string> {
  const res = await uploadMediaToSupabaseStorage(
    fileOrBlob,
    folder,
    onProgress ? (pct) => onProgress(pct) : undefined,
    mediaId
  );
  if (!res.url) {
    throw new Error(res.errorMessage || 'Supabase Storage upload failed.');
  }
  return res.url;
}

// ==============================================================================
// CONVERSATIONS / DIRECT MESSAGES (SUPABASE POSTGRES)
// ==============================================================================
export function subscribeToConversations(
  userId: string,
  username: string,
  callback: (conversations: Conversation[]) => void
): () => void {
  if (!supabase || !cachedAuthUser || (!userId && !username)) {
    callback([]);
    return () => {};
  }

  let cancelled = false;
  const runFetch = async () => {
    try {
      const { data, error } = await supabase
        .from('conversations')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(100);
      if (error || !Array.isArray(data) || cancelled) return;
      const cleanUname = (username || '').replace(/^@/, '').toLowerCase();
      const filtered: Conversation[] = data
        .filter((row: any) => {
          const participants = Array.isArray(row.participants) ? row.participants : [];
          const pUsers = Array.isArray(row.participant_usernames)
            ? row.participant_usernames.map((u: string) => String(u).toLowerCase())
            : [];
          return (
            participants.includes(userId) ||
            (cleanUname && pUsers.includes(cleanUname)) ||
            row.user_snapshot?.id === userId
          );
        })
        .map((row: any) => ({
          id: String(row.id),
          user: row.user_snapshot || {
            id: 'contact',
            username: 'creator',
            name: 'Creator',
            avatar: '',
            isOnline: false,
          },
          messages: Array.isArray(row.messages) ? row.messages : [],
          unreadCount: Number(row.unread_count || 0),
          lastMessage: String(row.last_message || ''),
          lastMessageTimestamp: String(row.last_message_timestamp || ''),
        }));
      callback(filtered);
    } catch {}
  };

  runFetch();
  const off = onDbChange('conversations', runFetch);
  const offRealtime = subscribeToTableChanges(
    'public:conversations-changes',
    'conversations',
    runFetch
  );

  return () => {
    cancelled = true;
    off();
    offRealtime();
  };
}

export async function sendMessage(
  conversationId: string,
  message: Message,
  participants: string[],
  contactUser?: any
): Promise<void> {
  const client = getSupabaseClient();
  const { data: existing } = await client
    .from('conversations')
    .select('*')
    .eq('id', conversationId)
    .maybeSingle();

  if (!existing) {
    const { error } = await client.from('conversations').insert({
      id: conversationId,
      participants: Array.from(new Set([...participants, cachedAuthUser?.uid].filter(Boolean))),
      participant_usernames: [message.senderId, contactUser?.username].filter(Boolean),
      user_snapshot: contactUser || {
        id: 'contact',
        username: 'user',
        name: 'User',
        avatar: '',
        isOnline: false,
      },
      messages: [message],
      last_message: message.text || '',
      last_message_timestamp: message.timestamp || '',
      unread_count: 0,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
  } else {
    const list: Message[] = Array.isArray(existing.messages) ? [...existing.messages] : [];
    if (!list.some((m) => m.id === message.id)) list.push(message);
    const { error } = await client
      .from('conversations')
      .update({
        messages: list,
        last_message: message.text || '',
        last_message_timestamp: message.timestamp || '',
        updated_at: new Date().toISOString(),
      })
      .eq('id', conversationId);
    if (error) throw error;
  }
  emitDbChange('conversations', { conversationId });
}

// ==============================================================================
// NOTIFICATIONS (SUPABASE POSTGRES)
// ==============================================================================
export interface AppNotification {
  id: string;
  recipientUserId?: string;
  recipientUsername: string;
  senderUserId?: string;
  senderUsername: string;
  senderAvatar?: string;
  type: 'like' | 'follow' | 'live' | 'comment';
  title: string;
  description: string;
  postId?: string;
  read: boolean;
  createdAt: string;
  createdAtMs: number;
}

export async function createNotification(
  notif: Omit<AppNotification, 'id' | 'createdAt' | 'createdAtMs' | 'read'>
): Promise<void> {
  const cleanRecipient = (notif.recipientUsername || '').replace(/^@/, '').toLowerCase().trim();
  const cleanSender = (notif.senderUsername || '').replace(/^@/, '').toLowerCase().trim();
  if (!cleanRecipient || !cleanSender || cleanRecipient === cleanSender) return;
  if (
    moderationService.isUserBlocked(cleanSender) ||
    moderationService.isUserBlocked(cleanRecipient)
  ) {
    return;
  }

  const notifId = `notif-${cleanRecipient}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const nowIso = new Date().toISOString();
  const doc: AppNotification = {
    ...notif,
    id: notifId,
    recipientUsername: cleanRecipient,
    senderUsername: cleanSender,
    read: false,
    createdAt: nowIso,
    createdAtMs: Date.now(),
  };

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('jhalak:new_notification', { detail: doc }));
  }

  if (!supabase || !cachedAuthUser) return;
  try {
    await supabase.from('notifications').insert({
      id: notifId,
      recipient_user_id: notif.recipientUserId || '',
      recipient_username: cleanRecipient,
      sender_user_id: notif.senderUserId || cachedAuthUser?.uid || '',
      sender_username: cleanSender,
      sender_avatar: notif.senderAvatar || '',
      type: notif.type,
      title: notif.title,
      description: notif.description,
      post_id: notif.postId || null,
      read: false,
      created_at_iso: nowIso,
    });
    emitDbChange('notifications');
  } catch {}
}

export async function fetchUserNotifications(
  recipientUsername: string,
  recipientUserId?: string
): Promise<AppNotification[]> {
  if (!supabase || !cachedAuthUser) return [];
  const cleanRecipient = (recipientUsername || '').replace(/^@/, '').toLowerCase().trim();
  const targetUid = recipientUserId || cachedAuthUser?.uid || '';
  if (!cleanRecipient && !targetUid) return [];

  try {
    const filters: string[] = [];
    if (cleanRecipient) filters.push(`recipient_username.eq.${cleanRecipient}`);
    if (targetUid) filters.push(`recipient_user_id.eq.${targetUid}`);

    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .or(filters.join(','))
      .order('created_at', { ascending: false })
      .limit(60);

    if (error || !Array.isArray(data)) return [];
    return data
      .map((row: any): AppNotification => ({
        id: String(row.id),
        recipientUserId: row.recipient_user_id || undefined,
        recipientUsername: String(row.recipient_username || ''),
        senderUserId: row.sender_user_id || undefined,
        senderUsername: String(row.sender_username || ''),
        senderAvatar: row.sender_avatar || undefined,
        type: row.type,
        title: String(row.title || ''),
        description: String(row.description || ''),
        postId: row.post_id || undefined,
        read: Boolean(row.read),
        createdAt: String(row.created_at_iso || row.created_at),
        createdAtMs: new Date(row.created_at || Date.now()).getTime(),
      }))
      .filter((n) => !n.senderUsername || !moderationService.isUserBlocked(n.senderUsername));
  } catch {
    return [];
  }
}

export async function markNotificationsAsRead(
  notificationIds: string[],
  recipientUsername?: string
): Promise<void> {
  if (!supabase || !cachedAuthUser || !notificationIds?.length) return;
  try {
    let query = supabase.from('notifications').update({ read: true }).in('id', notificationIds);
    const cleanRecipient = (recipientUsername || '').replace(/^@/, '').toLowerCase().trim();
    if (cleanRecipient) {
      query = query.eq('recipient_username', cleanRecipient);
    }
    await query;
    emitDbChange('notifications');
  } catch {}
}

export async function broadcastLiveNotificationToFollowers(
  creatorUsername: string,
  creatorUserId?: string,
  creatorAvatar?: string,
  streamTitle?: string
): Promise<void> {
  const cleanCreator = (creatorUsername || '').replace(/^@/, '').toLowerCase().trim();
  if (!cleanCreator || moderationService.isUserBlocked(cleanCreator)) return;
  const followers = await loadFollowersList(creatorUserId || cleanCreator, cleanCreator);
  await Promise.all(
    followers.slice(0, 50).map((f) =>
      createNotification({
        recipientUserId: f.id,
        recipientUsername: f.username,
        senderUserId: creatorUserId,
        senderUsername: cleanCreator,
        senderAvatar: creatorAvatar,
        type: 'live',
        title: `${cleanCreator} is Live!`,
        description: streamTitle || 'Join the live stream now',
      })
    )
  );
}

// ==============================================================================
// ACCOUNT DELETION & COMPLIANCE AUDIT (SUPABASE POSTGRES)
// ==============================================================================
export async function deleteUserAccountAndData(
  userId: string,
  username: string,
  email?: string
): Promise<{ success: boolean; ticketId: string }> {
  const ticketId = `DEL-${Date.now()}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
  if (!supabase || !userId) return { success: false, ticketId };
  try {
    const nowIso = new Date().toISOString();
    await supabase.from('posts').delete().eq('user_id', userId);
    await supabase
      .from('follows')
      .delete()
      .or(`follower_id.eq.${userId},following_id.eq.${userId}`);
    await supabase
      .from('notifications')
      .delete()
      .or(`recipient_user_id.eq.${userId},sender_user_id.eq.${userId}`);
    await supabase.from('account_deletion_audit').insert({
      ticket_id: ticketId,
      user_id: userId,
      username,
      email: email || '',
      status: 'completed',
      requested_at: nowIso,
      purged_at: nowIso,
      policy: 'Supabase complete purge',
    });
    await supabase.from('users').delete().eq('id', userId);
    return { success: true, ticketId };
  } catch {
    return { success: false, ticketId };
  }
}

export async function submitAccountDeletionRequest(
  identifier: string,
  reason?: string
): Promise<{ success: boolean; ticketId: string }> {
  const ticketId = `REQ-${Date.now()}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
  if (!supabase) return { success: false, ticketId };
  try {
    await supabase.from('account_deletion_requests').insert({
      ticket_id: ticketId,
      identifier,
      reason: reason || '',
      status: 'pending',
      platform: 'web',
      created_at_iso: new Date().toISOString(),
    });
    return { success: true, ticketId };
  } catch {
    return { success: false, ticketId };
  }
}

// ==============================================================================
// CREATOR MONETIZATION (YouTube-style Earn / Studio)
// ==============================================================================
function mapMonetizationRow(row: any, fallbackUserId: string): CreatorMonetizationRecord {
  const status =
    row?.status === 'active' || row?.status === 'in_review' ? row.status : 'not_eligible';
  return {
    userId: String(row?.user_id || fallbackUserId),
    status,
    watchSeconds: Math.max(0, Number(row?.watch_seconds || 0)),
    shortsViews: Math.max(0, Number(row?.shorts_views || 0)),
    estimatedRevenue: Math.max(0, Number(row?.estimated_revenue || 0)),
    estimatedRevenueWatch: Math.max(0, Number(row?.estimated_revenue_watch || 0)),
    estimatedRevenueShorts: Math.max(0, Number(row?.estimated_revenue_shorts || 0)),
    estimatedRevenueTips: Math.max(0, Number(row?.estimated_revenue_tips || 0)),
    rpmEstimate: MONETIZATION_POLICY.DEFAULT_WATCH_RPM_INR,
    cpmEstimate: MONETIZATION_POLICY.DEFAULT_WATCH_CPM_INR,
    payoutMethodType:
      row?.payout_method_type === 'upi' || row?.payout_method_type === 'bank'
        ? row.payout_method_type
        : null,
    payoutMethodMasked: String(row?.payout_method_masked || ''),
    taxIdMasked: String(row?.tax_id_masked || ''),
    strikes: Math.max(0, Number(row?.strikes || 0)),
    verifiedByServer: Boolean(row?.verified_by_server),
    appliedAt: row?.applied_at ? String(row.applied_at) : null,
    updatedAt: row?.updated_at ? String(row.updated_at) : null,
  };
}

function isMissingMonetizationTableError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('creator_monetization') && msg.includes('does not exist'))
  );
}

async function ensureCreatorMonetizationRow(userId: string): Promise<{
  ok: boolean;
  tableAvailable: boolean;
  syncError: string | null;
}> {
  if (!supabase || !userId) {
    return { ok: false, tableAvailable: false, syncError: null };
  }

  // Only attempt auto-create when authenticated Supabase session matches userId (satisfies RLS)
  const { data: sessionData } = await supabase.auth.getSession();
  const sessionUid = sessionData?.session?.user?.id || '';
  if (!sessionUid || sessionUid !== userId) {
    return {
      ok: false,
      tableAvailable: true,
      syncError: null,
    };
  }

  const { error: insertError } = await supabase
    .from('creator_monetization')
    .upsert(
      {
        user_id: userId,
        status: 'not_eligible',
      },
      { onConflict: 'user_id', ignoreDuplicates: true }
    );

  if (insertError) {
    if (isMissingMonetizationTableError(insertError)) {
      return { ok: false, tableAvailable: false, syncError: null };
    }
    logDbFailure('creator_monetization', 'insert:auto_create', insertError);
    return {
      ok: false,
      tableAvailable: true,
      syncError: insertError.message || 'Permission denied while initializing monetization record.',
    };
  }

  return { ok: true, tableAvailable: true, syncError: null };
}

export async function fetchCreatorMonetization(userId: string): Promise<{
  record: CreatorMonetizationRecord;
  tableAvailable: boolean;
  syncError: string | null;
}> {
  const empty = createEmptyMonetizationRecord(userId);
  if (!supabase || !userId) {
    return { record: empty, tableAvailable: false, syncError: null };
  }
  try {
    const { data, error } = await supabase
      .from('creator_monetization')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      if (isMissingMonetizationTableError(error)) {
        return { record: empty, tableAvailable: false, syncError: null };
      }
      logDbFailure('creator_monetization', 'select', error);
      return {
        record: empty,
        tableAvailable: true,
        syncError: error.message || 'Failed to load monetization status from Supabase.',
      };
    }

    if (data) {
      return {
        record: mapMonetizationRow(data, userId),
        tableAvailable: true,
        syncError: null,
      };
    }

    // Row missing: auto-create with status = 'not_eligible' (never overwrites existing rows)
    const ensured = await ensureCreatorMonetizationRow(userId);
    if (!ensured.tableAvailable) {
      return { record: empty, tableAvailable: false, syncError: null };
    }
    if (!ensured.ok) {
      return { record: empty, tableAvailable: true, syncError: ensured.syncError };
    }

    const { data: created, error: refetchErr } = await supabase
      .from('creator_monetization')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (refetchErr) {
      logDbFailure('creator_monetization', 'select:after_create', refetchErr);
      return {
        record: empty,
        tableAvailable: true,
        syncError: refetchErr.message || 'Failed to read newly created monetization record.',
      };
    }

    return {
      record: created ? mapMonetizationRow(created, userId) : empty,
      tableAvailable: true,
      syncError: null,
    };
  } catch (err: any) {
    logDbFailure('creator_monetization', 'select', err);
    return {
      record: empty,
      tableAvailable: true,
      syncError: err?.message || 'Network error while syncing monetization status.',
    };
  }
}

/**
 * Save ONLY masked payout display metadata to Supabase.
 * NEVER overwrites status, estimated_revenue*, watch_seconds, shorts_views, or strikes.
 * TODO: Send raw bank/UPI/tax fields directly to a secured backend / Edge Function
 * backed by your payout provider (e.g. RazorpayX / Stripe Connect) — never store
 * raw bank account numbers or PAN/tax IDs in client-accessible tables.
 */
export async function saveCreatorPayoutDetails(
  userId: string,
  details: {
    payoutMethodType: PayoutMethodType;
    payoutMethodMasked: string;
    taxIdMasked: string;
  }
): Promise<{ success: boolean; error?: string; persistedRemote?: boolean }> {
  if (!userId) return { success: false, error: 'Please sign in first.' };
  if (!supabase) return { success: true, persistedRemote: false };

  try {
    // 1. Ensure row exists without overwriting any existing columns
    const { data: existing, error: selectErr } = await supabase
      .from('creator_monetization')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle();

    if (selectErr) {
      if (isMissingMonetizationTableError(selectErr)) {
        return { success: true, persistedRemote: false };
      }
      logDbFailure('creator_monetization', 'select:payout', selectErr);
      return {
        success: false,
        error: selectErr.message || 'Could not verify monetization record.',
      };
    }

    if (!existing) {
      const ensured = await ensureCreatorMonetizationRow(userId);
      if (!ensured.tableAvailable) {
        return { success: true, persistedRemote: false };
      }
      if (!ensured.ok) {
        return {
          success: false,
          error: ensured.syncError || 'Please sign in with Google to save payout details.',
        };
      }
    }

    // 2. Partial update ONLY payout display columns (never touches status/revenue/watch/views/strikes)
    const { error: updateErr } = await supabase
      .from('creator_monetization')
      .update({
        payout_method_type: details.payoutMethodType,
        payout_method_masked: details.payoutMethodMasked,
        tax_id_masked: details.taxIdMasked,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId);

    if (updateErr) {
      if (isMissingMonetizationTableError(updateErr)) {
        return { success: true, persistedRemote: false };
      }
      logDbFailure('creator_monetization', 'update:payout', updateErr);
      return {
        success: false,
        error: updateErr.message || 'Could not save payout method. Please try again.',
      };
    }

    return { success: true, persistedRemote: true };
  } catch (err: any) {
    logDbFailure('creator_monetization', 'update:payout', err);
    return {
      success: false,
      error: err?.message || 'Network error while saving payout method.',
    };
  }
}

/**
 * Request monetization review ('in_review').
 * Clients can NEVER set status = 'active' directly (enforced by DB trigger).
 * TODO: Trigger Supabase Edge Function `verify-creator-monetization` (using service_role)
 * to independently validate followers, 365d public watch hours, 90d Shorts views,
 * Google/2-step verification, and copyright/UGC strikes before approving payouts.
 */
export async function submitMonetizationApplication(
  userId: string
): Promise<{ success: boolean; error?: string; status: 'in_review'; persistedRemote?: boolean }> {
  if (!userId) {
    return { success: false, error: 'Sign in with Google required.', status: 'in_review' };
  }
  if (!supabase) {
    return { success: true, status: 'in_review', persistedRemote: false };
  }

  try {
    const { data: existing, error: selectErr } = await supabase
      .from('creator_monetization')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle();

    if (selectErr) {
      if (isMissingMonetizationTableError(selectErr)) {
        return { success: true, status: 'in_review', persistedRemote: false };
      }
      logDbFailure('creator_monetization', 'select:apply', selectErr);
      return {
        success: false,
        error: selectErr.message || 'Could not check monetization status.',
        status: 'in_review',
      };
    }

    if (!existing) {
      const ensured = await ensureCreatorMonetizationRow(userId);
      if (!ensured.tableAvailable) {
        return { success: true, status: 'in_review', persistedRemote: false };
      }
      if (!ensured.ok) {
        return {
          success: false,
          error: ensured.syncError || 'Please sign in with Google to apply.',
          status: 'in_review',
        };
      }
    }

    const { error: updateErr } = await supabase
      .from('creator_monetization')
      .update({
        status: 'in_review',
        applied_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId);

    if (updateErr) {
      if (isMissingMonetizationTableError(updateErr)) {
        return { success: true, status: 'in_review', persistedRemote: false };
      }
      logDbFailure('creator_monetization', 'update:apply', updateErr);
      return {
        success: false,
        error: updateErr.message || 'Application submit nahi ho payi. Dobara try karein.',
        status: 'in_review',
      };
    }

    return { success: true, status: 'in_review', persistedRemote: true };
  } catch (err: any) {
    logDbFailure('creator_monetization', 'update:apply', err);
    return {
      success: false,
      error: err?.message || 'Network error while submitting application.',
      status: 'in_review',
    };
  }
}

// ==============================================================================
// CREATOR COINS & IDEMPOTENT RPC (record_creator_coin_event)
// ==============================================================================

export type CreatorCoinEventType = 'watch' | 'like' | 'comment' | 'share' | 'shagun';

export interface CreatorCoinHistoryRow {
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

export interface RecordCreatorCoinEventParams {
  creatorUserId: string;
  actorUserId?: string;
  postId?: string;
  eventType: CreatorCoinEventType;
  videoTitle?: string;
  videoType?: 'reel' | 'video' | 'post';
  thumbnailUrl?: string;
  idempotencyKey: string;
}

export interface RecordCreatorCoinEventResult {
  ok: boolean;
  credited: boolean;
  duplicate?: boolean;
  coinsAdded: number;
  coinsBalance?: number;
  source: 'rpc' | 'local_preview' | 'skipped';
  error?: string;
}

const LOCAL_COIN_REWARDS: Record<string, number> = {
  watch_reel: 2,
  watch_video: 5,
  watch_post: 2,
  like: 5,
  comment: 10,
  share: 15,
  shagun: 25,
};

const COIN_EVENT_LABELS: Record<CreatorCoinEventType, string> = {
  watch: 'Video watch',
  like: 'Like received',
  comment: 'Comment received',
  share: 'Share bonus',
  shagun: 'Shagun support',
};

function isMissingCoinRpcOrTableError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42883' ||
    code === '42P01' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    (msg.includes('record_creator_coin_event') && (msg.includes('does not exist') || msg.includes('not find'))) ||
    (msg.includes('creator_coin_') && msg.includes('does not exist'))
  );
}

function getLocalCoinBalance(userId: string): number {
  if (!userId) return 0;
  try {
    const raw = localStorage.getItem(`jhalak_coins_${userId}`);
    const parsed = raw !== null ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

function saveLocalCoinCredit(params: {
  creatorUserId: string;
  idempotencyKey: string;
  coinsToAdd: number;
  explicitBalance?: number;
  postId?: string;
  title?: string;
  videoType: 'reel' | 'video' | 'post';
  thumbnailUrl?: string;
  reason: string;
  skipIdempotencyCheck?: boolean;
}): { credited: boolean; duplicate: boolean; coinsBalance: number } {
  const uid = params.creatorUserId;
  const idemKey = `jhalak_coin_idem_${uid}`;
  const histKey = `jhalak_coin_history_${uid}`;
  const balKey = `jhalak_coins_${uid}`;

  let seenKeys: string[] = [];
  try {
    const rawSeen = localStorage.getItem(idemKey);
    const parsed = rawSeen ? JSON.parse(rawSeen) : [];
    if (Array.isArray(parsed)) seenKeys = parsed.map(String);
  } catch {
    seenKeys = [];
  }

  if (!params.skipIdempotencyCheck && seenKeys.includes(params.idempotencyKey)) {
    return { credited: false, duplicate: true, coinsBalance: getLocalCoinBalance(uid) };
  }

  const prevBalance = getLocalCoinBalance(uid);
  const nextBalance =
    typeof params.explicitBalance === 'number' && Number.isFinite(params.explicitBalance)
      ? Math.max(0, Math.floor(params.explicitBalance))
      : prevBalance + Math.max(0, Math.floor(params.coinsToAdd));

  try {
    localStorage.setItem(balKey, String(nextBalance));
  } catch {}

  try {
    const nextSeen = Array.from(new Set([...seenKeys, params.idempotencyKey])).slice(-500);
    localStorage.setItem(idemKey, JSON.stringify(nextSeen));
  } catch {}

  try {
    const rawHist = localStorage.getItem(histKey);
    const prevHist: CreatorCoinHistoryRow[] = rawHist ? JSON.parse(rawHist) : [];
    const safeHist = Array.isArray(prevHist) ? prevHist : [];
    if (!safeHist.some((item) => item && item.id === params.idempotencyKey)) {
      const entry: CreatorCoinHistoryRow = {
        id: params.idempotencyKey,
        userId: uid,
        postId: params.postId,
        title: (params.title || '').trim().slice(0, 140),
        videoType: params.videoType,
        thumbnailUrl: params.thumbnailUrl,
        coins: Math.max(0, Math.floor(params.coinsToAdd)),
        reason: params.reason,
        createdAt: Date.now(),
      };
      localStorage.setItem(histKey, JSON.stringify([entry, ...safeHist].slice(0, 200)));
    }
  } catch {}

  try {
    window.dispatchEvent(
      new CustomEvent('jhalak:coins-updated', {
        detail: { userId: uid, coinsBalance: nextBalance, delta: params.coinsToAdd },
      })
    );
  } catch {}

  return { credited: true, duplicate: false, coinsBalance: nextBalance };
}

/**
 * Idempotently credits creator coins on watch/engagement via Supabase RPC
 * `record_creator_coin_event`. Falls back cleanly to a strictly per-user_id
 * local preview ledger if the RPC/table is not yet deployed.
 */
export async function recordCreatorCoinEvent(
  params: RecordCreatorCoinEventParams
): Promise<RecordCreatorCoinEventResult> {
  const creatorUserId = (params.creatorUserId || '').trim();
  const idempotencyKey = (params.idempotencyKey || '').trim();
  const actorUserId = (params.actorUserId || cachedAuthUser?.uid || '').trim();
  const videoType: 'reel' | 'video' | 'post' = params.videoType || 'reel';
  const reasonLabel = COIN_EVENT_LABELS[params.eventType] || 'Engagement';

  if (!creatorUserId || !idempotencyKey) {
    return { ok: false, credited: false, coinsAdded: 0, source: 'skipped' };
  }
  // Never credit demo/placeholder IDs or self-actions
  if (creatorUserId === 'user-me' || creatorUserId.startsWith('guest')) {
    return { ok: true, credited: false, coinsAdded: 0, source: 'skipped' };
  }
  if (actorUserId && actorUserId === creatorUserId) {
    return { ok: true, credited: false, coinsAdded: 0, source: 'skipped' };
  }

  const localReward =
    params.eventType === 'watch'
      ? LOCAL_COIN_REWARDS[`watch_${videoType}`] ?? 2
      : LOCAL_COIN_REWARDS[params.eventType] ?? 2;

  const fallbackLocal = (): RecordCreatorCoinEventResult => {
    const res = saveLocalCoinCredit({
      creatorUserId,
      idempotencyKey,
      coinsToAdd: localReward,
      postId: params.postId,
      title: params.videoTitle,
      videoType,
      thumbnailUrl: params.thumbnailUrl,
      reason: reasonLabel,
    });
    return {
      ok: true,
      credited: res.credited,
      duplicate: res.duplicate,
      coinsAdded: res.credited ? localReward : 0,
      coinsBalance: res.coinsBalance,
      source: 'local_preview',
    };
  };

  if (!supabase || !cachedAuthUser?.uid) {
    return fallbackLocal();
  }

  try {
    const { data, error } = await supabase.rpc('record_creator_coin_event', {
      p_idempotency_key: idempotencyKey,
      p_creator_user_id: creatorUserId,
      p_post_id: params.postId || null,
      p_event_type: params.eventType,
      p_video_title: (params.videoTitle || '').trim().slice(0, 160),
      p_video_type: videoType,
      p_thumbnail_url: (params.thumbnailUrl || '').trim().slice(0, 500),
    });

    if (error) {
      if (isMissingCoinRpcOrTableError(error)) {
        return fallbackLocal();
      }
      return {
        ok: false,
        credited: false,
        coinsAdded: 0,
        source: 'rpc',
        error: error.message || 'Could not credit coins.',
      };
    }

    const payload = (data && typeof data === 'object' ? data : {}) as Record<string, any>;
    const credited = Boolean(payload.credited);
    const duplicate = Boolean(payload.duplicate);
    const coinsAdded = Math.max(0, Math.floor(Number(payload.coins_added || 0)));
    const serverBalance =
      typeof payload.coins_balance === 'number' || typeof payload.coins_balance === 'string'
        ? Math.max(0, Math.floor(Number(payload.coins_balance) || 0))
        : undefined;

    if (credited || typeof serverBalance === 'number') {
      saveLocalCoinCredit({
        creatorUserId,
        idempotencyKey,
        coinsToAdd: coinsAdded,
        explicitBalance: serverBalance,
        postId: params.postId,
        title: params.videoTitle,
        videoType,
        thumbnailUrl: params.thumbnailUrl,
        reason: reasonLabel,
        skipIdempotencyCheck: !credited,
      });
    }

    return {
      ok: true,
      credited,
      duplicate,
      coinsAdded,
      coinsBalance: serverBalance,
      source: 'rpc',
    };
  } catch {
    return fallbackLocal();
  }
}

export async function fetchCreatorCoinBalance(userId: string): Promise<{
  coinsBalance: number;
  tableAvailable: boolean;
}> {
  const uid = (userId || '').trim();
  const localBal = getLocalCoinBalance(uid);
  if (!uid || !supabase) {
    return { coinsBalance: localBal, tableAvailable: false };
  }

  try {
    const { data, error } = await supabase
      .from('creator_coin_balances')
      .select('coins_balance')
      .eq('user_id', uid)
      .maybeSingle();

    if (error) {
      if (isMissingCoinRpcOrTableError(error)) {
        return { coinsBalance: localBal, tableAvailable: false };
      }
      return { coinsBalance: localBal, tableAvailable: true };
    }

    if (!data) {
      return { coinsBalance: localBal, tableAvailable: true };
    }

    const remoteBal = Math.max(0, Math.floor(Number(data.coins_balance || 0)));
    try {
      localStorage.setItem(`jhalak_coins_${uid}`, String(remoteBal));
    } catch {}
    return { coinsBalance: remoteBal, tableAvailable: true };
  } catch {
    return { coinsBalance: localBal, tableAvailable: false };
  }
}

export async function fetchCreatorCoinHistory(userId: string): Promise<{
  entries: CreatorCoinHistoryRow[];
  tableAvailable: boolean;
}> {
  const uid = (userId || '').trim();
  if (!uid) return { entries: [], tableAvailable: false };

  const readLocal = (): CreatorCoinHistoryRow[] => {
    try {
      const raw = localStorage.getItem(`jhalak_coin_history_${uid}`);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((x: any) => x && (!x.userId || x.userId === uid));
    } catch {
      return [];
    }
  };

  if (!supabase) return { entries: readLocal(), tableAvailable: false };

  try {
    const { data, error } = await supabase
      .from('creator_coin_events')
      .select('id, creator_user_id, post_id, video_title, video_type, thumbnail_url, event_type, coins, created_at')
      .eq('creator_user_id', uid)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      if (isMissingCoinRpcOrTableError(error)) {
        return { entries: readLocal(), tableAvailable: false };
      }
      return { entries: readLocal(), tableAvailable: true };
    }

    const rows: CreatorCoinHistoryRow[] = (data || []).map((r: any) => ({
      id: String(r.id),
      userId: uid,
      postId: r.post_id || undefined,
      title: r.video_title || undefined,
      videoType:
        r.video_type === 'video' ? 'video' : r.video_type === 'post' ? 'post' : 'reel',
      thumbnailUrl: r.thumbnail_url || undefined,
      coins: Math.max(0, Math.floor(Number(r.coins || 0))),
      reason: COIN_EVENT_LABELS[r.event_type as CreatorCoinEventType] || r.event_type || 'Reward',
      createdAt: r.created_at ? new Date(r.created_at).getTime() : undefined,
    }));

    return { entries: rows, tableAvailable: true };
  } catch {
    return { entries: readLocal(), tableAvailable: false };
  }
}

/**
 * Backend review hook when a creator reaches >= ₹100 (10,000 coins) and taps
 * "Open Monetization & Claim Blue Tick".
 * Transitions creator_monetization.status from 'not_eligible' -> 'in_review'
 * without overwriting server-authoritative fields.
 * TODO: Call Supabase Edge Function `request-blue-tick-verification` (service_role)
 * to queue final identity & payout review before granting is_verified = true.
 */
export async function claimBlueTickWithMonetizationHook(
  userId: string,
  coinsBalance: number
): Promise<{
  success: boolean;
  status: 'in_review';
  persistedRemote?: boolean;
  error?: string;
}> {
  const uid = (userId || '').trim();
  if (!uid) {
    return { success: false, status: 'in_review', error: 'Sign in with Google required.' };
  }
  if (coinsBalance < 10000) {
    return {
      success: false,
      status: 'in_review',
      error: 'Reach ₹100 (10,000 coins) to unlock Blue Tick claim.',
    };
  }

  const res = await submitMonetizationApplication(uid);
  if (!res.success) {
    return {
      success: false,
      status: 'in_review',
      error: res.error || 'Could not submit Blue Tick review request.',
    };
  }

  try {
    localStorage.setItem(
      `jhalak_blue_tick_claim_${uid}`,
      JSON.stringify({
        userId: uid,
        status: 'in_review',
        requestedAt: new Date().toISOString(),
        coinsAtRequest: Math.floor(coinsBalance),
      })
    );
  } catch {}

  try {
    window.dispatchEvent(
      new CustomEvent('jhalak:monetization-updated', {
        detail: {
          userId: uid,
          status: 'in_review',
          blueTickRequested: true,
        },
      })
    );
  } catch {}

  return {
    success: true,
    status: 'in_review',
    persistedRemote: res.persistedRemote,
  };
}


