import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const env = (import.meta as any).env || {};
const procEnv = typeof process !== 'undefined' ? process.env || {} : {};

export const SUPABASE_PROJECT_ID = 'giknffyesvkxszcktwsh';

export const SUPABASE_URL = String(
  env.NEXT_PUBLIC_SUPABASE_URL ||
    env.VITE_SUPABASE_URL ||
    procEnv.NEXT_PUBLIC_SUPABASE_URL ||
    procEnv.VITE_SUPABASE_URL ||
    `https://${SUPABASE_PROJECT_ID}.supabase.co`
).trim();

export const SUPABASE_ANON_KEY = String(
  env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    procEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    procEnv.VITE_SUPABASE_ANON_KEY ||
    ''
).trim();

export const SUPABASE_STORAGE_BUCKET = 'media';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const SUPABASE_AUTH_STORAGE_KEY = 'jhalak-reels-supabase-auth';
export const SUPABASE_PKCE_VERIFIER_KEY = `${SUPABASE_AUTH_STORAGE_KEY}-code-verifier`;

// Safe auth storage adapter so session persistence works cleanly across production,
// preview deployments, private browsing, and embedded webviews without throwing.
// Mirrors only the ephemeral PKCE code_verifier across localStorage + sessionStorage
// to reduce missing_verifier failures during mobile redirects while removing both on cleanup.
const memoryAuthStorage = new Map<string, string>();
const isVerifierKey = (key: string): boolean => key.endsWith('-code-verifier');

const safeAuthStorage = {
  getItem: (key: string): string | null => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const val = window.localStorage.getItem(key);
        if (val !== null) return val;
      }
    } catch {}
    if (isVerifierKey(key)) {
      try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          const val = window.sessionStorage.getItem(key);
          if (val !== null) return val;
        }
      } catch {}
    }
    return memoryAuthStorage.get(key) ?? null;
  },
  setItem: (key: string, value: string): void => {
    let wrote = false;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
        wrote = true;
      }
    } catch {}
    if (isVerifierKey(key)) {
      try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          window.sessionStorage.setItem(key, value);
          wrote = true;
        }
      } catch {}
    }
    if (!wrote) {
      memoryAuthStorage.set(key, value);
    }
  },
  removeItem: (key: string): void => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    } catch {}
    if (isVerifierKey(key)) {
      try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          window.sessionStorage.removeItem(key);
        }
      } catch {}
    }
    memoryAuthStorage.delete(key);
  },
};

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // Single-flight URL exchange is handled explicitly by handleOAuthCallback()
        // to avoid racing with supabase-js auto-detection and double-consuming PKCE codes.
        detectSessionInUrl: false,
        flowType: 'pkce',
        storageKey: SUPABASE_AUTH_STORAGE_KEY,
        storage: typeof window !== 'undefined' ? safeAuthStorage : undefined,
      },
    })
  : null;

export function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Please set NEXT_PUBLIC_SUPABASE_URL (or VITE_SUPABASE_URL) and NEXT_PUBLIC_SUPABASE_ANON_KEY (or VITE_SUPABASE_ANON_KEY) in your environment variables.'
    );
  }
  return supabase;
}
