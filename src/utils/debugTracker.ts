import { isDebugAuthorizedEmail } from '../constants/admin';

export interface DebugEntry {
  id: string;
  timestamp: string;
  source: 'oauth' | 'fetch' | 'auth' | 'db' | 'storage' | 'runtime';
  status?: number | string;
  code?: string;
  table?: string;
  columns?: string;
  message: string;
  endpoint?: string;
  details?: string;
}

export interface DebugUrlSnapshot {
  pathname: string;
  search: string;
  hash: string;
  capturedAt: string;
}

export type OAuthCallbackReason =
  | 'ok'
  | 'cancelled'
  | 'missing_verifier'
  | 'exchange_error'
  | 'hash_error'
  | 'no_session_after_timeout';

export interface DebugOAuthDiagnostics {
  reason: OAuthCallbackReason;
  detail?: string;
  currentOrigin: string;
  redirectTo: string;
  originMatchesRedirect: boolean;
  isVercelPreview?: boolean;
  sessionStatus?: string;
  verifierInLocalStorage: boolean;
  verifierInSessionStorage: boolean;
  hadCode: boolean;
  hadHashToken: boolean;
  hadSession: boolean;
  timestamp: string;
}

const DEBUG_STORAGE_KEY = 'jhalak_debug_panel_enabled';
const DEBUG_REQUESTED_KEY = 'jhalak_debug_requested';
const DEBUG_URL_KEY = 'jhalak_debug_initial_url';
const DEBUG_ENTRIES_KEY = 'jhalak_debug_entries';
const DEBUG_OAUTH_KEY = 'jhalak_debug_oauth_diagnostics';
const DEBUG_REDIRECT_TO_KEY = 'jhalak_debug_last_redirect_to';
const DEBUG_EVENT = 'jhalak:debug_update';

let currentDebugUserEmail: string | null = null;

export function isDevelopmentEnvironment(): boolean {
  try {
    if (Boolean((import.meta as any).env?.DEV)) {
      return true;
    }
  } catch {}
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
      return true;
    }
  }
  return false;
}

export function canAccessDebugMode(): boolean {
  return isDevelopmentEnvironment() || isDebugAuthorizedEmail(currentDebugUserEmail);
}

export function setDebugUserEmail(email?: string | null): void {
  const normalized = email && typeof email === 'string' ? email.trim().toLowerCase() : null;
  if (currentDebugUserEmail === normalized) return;
  currentDebugUserEmail = normalized;
  if (typeof window !== 'undefined' && !canAccessDebugMode()) {
    try {
      window.sessionStorage.removeItem(DEBUG_STORAGE_KEY);
    } catch {}
  }
  if (isDebugModeEnabled()) {
    initDebugTracker();
  }
  emitUpdate();
}

const SENSITIVE_PARAMS = new Set([
  'access_token',
  'refresh_token',
  'provider_token',
  'provider_refresh_token',
  'id_token',
  'apikey',
]);

export function redactQueryString(raw: string): string {
  if (!raw) return '';
  const prefix = raw.startsWith('?') || raw.startsWith('#') ? raw[0] : '';
  const body = prefix ? raw.slice(1) : raw;
  if (!body) return '';
  try {
    const params = new URLSearchParams(body);
    const out = new URLSearchParams();
    params.forEach((value, key) => {
      if (SENSITIVE_PARAMS.has(key.toLowerCase())) {
        out.set(key, '[redacted]');
      } else if (key.toLowerCase() === 'code' && value.length > 10) {
        out.set(key, `${value.slice(0, 6)}...(${value.length} chars)`);
      } else {
        out.set(key, value);
      }
    });
    return `${prefix}${out.toString()}`;
  } catch {
    return raw.slice(0, 200);
  }
}

export function isDebugModeEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('debug') === '0') {
      window.sessionStorage.removeItem(DEBUG_REQUESTED_KEY);
      window.sessionStorage.removeItem(DEBUG_STORAGE_KEY);
      window.sessionStorage.removeItem(DEBUG_URL_KEY);
      window.sessionStorage.removeItem(DEBUG_ENTRIES_KEY);
      window.sessionStorage.removeItem(DEBUG_OAUTH_KEY);
      window.sessionStorage.removeItem(DEBUG_REDIRECT_TO_KEY);
      return false;
    }
    if (params.get('debug') === '1') {
      window.sessionStorage.setItem(DEBUG_REQUESTED_KEY, '1');
    }

    const requested =
      params.get('debug') === '1' ||
      window.sessionStorage.getItem(DEBUG_REQUESTED_KEY) === '1' ||
      window.sessionStorage.getItem(DEBUG_STORAGE_KEY) === '1';

    if (!requested) {
      return false;
    }

    // Never expose the debug panel or capture diagnostics for regular users in production
    if (!canAccessDebugMode()) {
      window.sessionStorage.removeItem(DEBUG_STORAGE_KEY);
      return false;
    }

    window.sessionStorage.setItem(DEBUG_STORAGE_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

export function disableDebugMode(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(DEBUG_REQUESTED_KEY);
    window.sessionStorage.removeItem(DEBUG_STORAGE_KEY);
    window.sessionStorage.removeItem(DEBUG_URL_KEY);
    window.sessionStorage.removeItem(DEBUG_ENTRIES_KEY);
    window.sessionStorage.removeItem(DEBUG_OAUTH_KEY);
    window.sessionStorage.removeItem(DEBUG_REDIRECT_TO_KEY);
  } catch {}
  emitUpdate();
}

let inMemoryEntries: DebugEntry[] = [];
let initialUrlSnapshot: DebugUrlSnapshot | null = null;
let oauthDiagnostics: DebugOAuthDiagnostics | null = null;
let lastRedirectTo = '';
let fetchPatched = false;

function loadPersisted(): void {
  if (typeof window === 'undefined') return;
  try {
    const rawEntries = window.sessionStorage.getItem(DEBUG_ENTRIES_KEY);
    if (rawEntries) {
      const parsed = JSON.parse(rawEntries);
      if (Array.isArray(parsed)) inMemoryEntries = parsed.slice(0, 50);
    }
    const rawUrl = window.sessionStorage.getItem(DEBUG_URL_KEY);
    if (rawUrl) {
      initialUrlSnapshot = JSON.parse(rawUrl);
    }
    const rawOAuth = window.sessionStorage.getItem(DEBUG_OAUTH_KEY);
    if (rawOAuth) {
      oauthDiagnostics = JSON.parse(rawOAuth);
    }
    const rawRedirect = window.sessionStorage.getItem(DEBUG_REDIRECT_TO_KEY);
    if (rawRedirect) {
      lastRedirectTo = rawRedirect;
    }
  } catch {}
}

function persistEntries(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(DEBUG_ENTRIES_KEY, JSON.stringify(inMemoryEntries.slice(0, 50)));
  } catch {}
}

function emitUpdate(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(DEBUG_EVENT));
}

export function getDebugEntries(): DebugEntry[] {
  return [...inMemoryEntries];
}

export function getInitialDebugUrl(): DebugUrlSnapshot | null {
  return initialUrlSnapshot;
}

export function getDebugOAuthDiagnostics(): DebugOAuthDiagnostics | null {
  return oauthDiagnostics;
}

export function recordDebugLastRedirectTo(redirectTo: string): void {
  if (typeof window === 'undefined' || !isDebugModeEnabled()) return;
  lastRedirectTo = redirectTo;
  try {
    window.sessionStorage.setItem(DEBUG_REDIRECT_TO_KEY, redirectTo);
  } catch {}
  try {
    window.localStorage.setItem(DEBUG_REDIRECT_TO_KEY, redirectTo);
  } catch {}
  emitUpdate();
}

export function getDebugLastRedirectTo(): string {
  if (lastRedirectTo) return lastRedirectTo;
  if (typeof window === 'undefined') return '';
  try {
    const sVal = window.sessionStorage.getItem(DEBUG_REDIRECT_TO_KEY);
    if (sVal) return sVal;
  } catch {}
  try {
    return window.localStorage.getItem(DEBUG_REDIRECT_TO_KEY) || '';
  } catch {
    return '';
  }
}

export function recordDebugOAuthDiagnostics(diag: DebugOAuthDiagnostics): void {
  if (typeof window === 'undefined' || !isDebugModeEnabled()) return;
  oauthDiagnostics = diag;
  try {
    window.sessionStorage.setItem(DEBUG_OAUTH_KEY, JSON.stringify(diag));
  } catch {}
  emitUpdate();
}

export function clearDebugEntries(): void {
  inMemoryEntries = [];
  oauthDiagnostics = null;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(DEBUG_OAUTH_KEY);
    } catch {}
  }
  persistEntries();
  emitUpdate();
}

export function subscribeDebugUpdates(handler: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(DEBUG_EVENT, handler);
  return () => window.removeEventListener(DEBUG_EVENT, handler);
}

export function recordDebugError(
  source: DebugEntry['source'],
  err: unknown,
  endpoint?: string,
  status?: number | string,
  meta?: { table?: string; columns?: string }
): void {
  if (!isDebugModeEnabled()) return;
  const errObj = (err && typeof err === 'object' ? err : {}) as Record<string, any>;
  const code = String(errObj.code || errObj.error_code || errObj.error || '').trim() || undefined;
  const message =
    typeof err === 'string'
      ? err
      : String(
          errObj.message ||
            errObj.error_description ||
            errObj.msg ||
            (code ? `Error (${code})` : 'Unknown error')
        ).trim();
  const details = [errObj.details, errObj.hint].filter(Boolean).join(' | ') || undefined;

  const entry: DebugEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toLocaleTimeString(),
    source,
    status: status ?? errObj.status ?? errObj.statusCode,
    code,
    table: meta?.table,
    columns: meta?.columns,
    message,
    endpoint,
    details,
  };

  inMemoryEntries = [entry, ...inMemoryEntries].slice(0, 50);
  persistEntries();
  emitUpdate();
}

function sanitizeEndpoint(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return `${parsed.origin}${parsed.pathname}${redactQueryString(parsed.search)}`;
  } catch {
    return rawUrl.slice(0, 200);
  }
}

export function initDebugTracker(): void {
  if (typeof window === 'undefined') return;
  const enabled = isDebugModeEnabled();
  if (!enabled) return;

  loadPersisted();

  // Capture the current URL whenever it has callback params or no snapshot exists yet
  const hasCallbackParams =
    window.location.pathname === '/auth/callback' ||
    window.location.pathname === '/auth/callback/' ||
    window.location.search.includes('code=') ||
    window.location.search.includes('error=') ||
    window.location.hash.includes('access_token=') ||
    window.location.hash.includes('error=');

  if (!initialUrlSnapshot || hasCallbackParams) {
    initialUrlSnapshot = {
      pathname: window.location.pathname,
      search: redactQueryString(window.location.search),
      hash: redactQueryString(window.location.hash),
      capturedAt: new Date().toLocaleTimeString(),
    };
    try {
      window.sessionStorage.setItem(DEBUG_URL_KEY, JSON.stringify(initialUrlSnapshot));
    } catch {}
  }

  // Intercept failed Supabase requests (only when ?debug=1 is active)
  if (!fetchPatched && typeof window.fetch === 'function') {
    fetchPatched = true;
    const origFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const rawUrl =
        typeof input === 'string'
          ? input
          : input instanceof URL
          ? input.toString()
          : input.url;
      const isSupabaseCall = rawUrl.includes('supabase.co') || rawUrl.includes('/api/supabase/');
      try {
        const res = await origFetch(input, init);
        if (isSupabaseCall && !res.ok) {
          const clone = res.clone();
          clone
            .text()
            .then((text) => {
              let parsed: Record<string, any> | null = null;
              try {
                parsed = JSON.parse(text);
              } catch {}
              const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
              recordDebugError(
                'fetch',
                parsed
                  ? {
                      code: parsed.code || parsed.error_code || parsed.error,
                      message:
                        parsed.message ||
                        parsed.error_description ||
                        parsed.msg ||
                        parsed.error ||
                        text.slice(0, 220),
                      details: parsed.details,
                      hint: parsed.hint,
                    }
                  : { message: text.slice(0, 220) || res.statusText || `HTTP ${res.status}` },
                `${method} ${sanitizeEndpoint(rawUrl)}`,
                res.status
              );
            })
            .catch(() => {});
        }
        return res;
      } catch (err) {
        if (isSupabaseCall) {
          const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
          recordDebugError('fetch', err, `${method} ${sanitizeEndpoint(rawUrl)}`, 'NETWORK');
        }
        throw err;
      }
    };
  }
}
