import React, { useEffect, useState } from 'react';
import { Bug, X, Trash2, Copy, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import {
  clearDebugEntries,
  disableDebugMode,
  getDebugEntries,
  getDebugLastRedirectTo,
  getDebugOAuthDiagnostics,
  getInitialDebugUrl,
  isDebugModeEnabled,
  redactQueryString,
  setDebugUserEmail,
  subscribeDebugUpdates,
  type DebugEntry,
  type DebugOAuthDiagnostics,
} from '../utils/debugTracker';
import {
  isSupabaseConfigured,
  SUPABASE_URL,
  SUPABASE_PKCE_VERIFIER_KEY,
  supabase,
} from '../lib/supabase';

interface ProbeResult {
  name: string;
  status: number | string;
  code?: string;
  message: string;
  ok: boolean;
}

export const DebugAuthPanel: React.FC = () => {
  const [enabled, setEnabled] = useState<boolean>(() => isDebugModeEnabled());
  const [minimized, setMinimized] = useState(false);
  const [entries, setEntries] = useState<DebugEntry[]>(() => getDebugEntries());
  const [oauthDiag, setOauthDiag] = useState<DebugOAuthDiagnostics | null>(() =>
    getDebugOAuthDiagnostics()
  );
  const [authSummary, setAuthSummary] = useState<string>('checking...');
  const [copied, setCopied] = useState(false);
  const [isProbing, setIsProbing] = useState(false);
  const [probeResults, setProbeResults] = useState<ProbeResult[]>([]);

  useEffect(() => {
    const syncState = () => {
      setEnabled(isDebugModeEnabled());
      setEntries(getDebugEntries());
      setOauthDiag(getDebugOAuthDiagnostics());
    };
    const unsub = subscribeDebugUpdates(syncState);

    let authUnsub: (() => void) | undefined;
    if (supabase) {
      supabase.auth
        .getSession()
        .then(({ data, error }) => {
          if (error) {
            setDebugUserEmail(null);
            setAuthSummary(`error: ${error.message}`);
          } else if (data.session?.user) {
            const u = data.session.user;
            setDebugUserEmail(u.email || null);
            setAuthSummary(`signed in (${u.email || u.id.slice(0, 8)})`);
          } else {
            setDebugUserEmail(null);
            setAuthSummary('guest (no session)');
          }
          syncState();
        })
        .catch((err) => {
          setDebugUserEmail(null);
          setAuthSummary(`error: ${err?.message || 'unknown'}`);
          syncState();
        });

      const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
        if (session?.user) {
          const u = session.user;
          setDebugUserEmail(u.email || null);
          setAuthSummary(`signed in (${u.email || u.id.slice(0, 8)}) [${event}]`);
        } else {
          setDebugUserEmail(null);
          setAuthSummary(`guest (no session) [${event}]`);
        }
        syncState();
      });
      authUnsub = () => authSub.subscription.unsubscribe();
    } else {
      setDebugUserEmail(null);
      setAuthSummary('supabase client not initialized');
      syncState();
    }

    return () => {
      unsub();
      authUnsub?.();
    };
  }, []);

  if (!enabled) return null;

  const currentOrigin = (() => {
    if (typeof window === 'undefined') return '';
    try {
      return new URL(window.location.origin).origin;
    } catch {
      return window.location.origin || '';
    }
  })();
  const isVercelPreview = (() => {
    if (!currentOrigin) return false;
    try {
      const parsed = new URL(currentOrigin);
      return (
        parsed.hostname.endsWith('.vercel.app') &&
        parsed.origin !== 'https://jhalak-six.vercel.app'
      );
    } catch {
      return false;
    }
  })();
  const redirectToUrl =
    oauthDiag?.redirectTo ||
    getDebugLastRedirectTo() ||
    (currentOrigin ? `${currentOrigin}/auth/callback` : '');
  const originMatchesRedirect = (() => {
    if (!currentOrigin || !redirectToUrl) return false;
    try {
      return new URL(redirectToUrl).origin === currentOrigin;
    } catch {
      return false;
    }
  })();
  const liveVerifierState = (() => {
    if (typeof window === 'undefined') return { local: false, session: false };
    let local = false;
    let session = false;
    try {
      local = Boolean(window.localStorage?.getItem(SUPABASE_PKCE_VERIFIER_KEY));
    } catch {}
    try {
      session = Boolean(window.sessionStorage?.getItem(SUPABASE_PKCE_VERIFIER_KEY));
    } catch {}
    return { local, session };
  })();

  const initialUrl = getInitialDebugUrl();
  const currentUrl =
    typeof window !== 'undefined'
      ? {
          pathname: window.location.pathname,
          search: redactQueryString(window.location.search),
          hash: redactQueryString(window.location.hash),
        }
      : { pathname: '', search: '', hash: '' };

  const runProbe = async () => {
    if (!supabase) return;
    setIsProbing(true);
    const results: ProbeResult[] = [];
    const tables: Array<{ name: string; cols: string }> = [
      { name: 'users', cols: 'id' },
      { name: 'follows', cols: 'follower_id,following_id' },
      { name: 'posts', cols: 'id' },
      { name: 'conversations', cols: 'id' },
      { name: 'notifications', cols: 'id' },
    ];
    for (const tbl of tables) {
      try {
        const { error, status } = await supabase.from(tbl.name).select(tbl.cols).limit(1);
        results.push({
          name: `public.${tbl.name} (${tbl.cols})`,
          status: error ? `${status || 'ERR'}${error.code ? `/${error.code}` : ''}` : String(status || 200),
          code: error?.code,
          message: error ? error.message : 'OK',
          ok: !error,
        });
      } catch (err: any) {
        results.push({
          name: `public.${tbl.name} (${tbl.cols})`,
          status: 'ERR',
          message: err?.message || 'Network error',
          ok: false,
        });
      }
    }
    try {
      const { error } = await supabase.storage.from('media').list('', { limit: 1 });
      results.push({
        name: 'storage:media',
        status: error ? (error as any)?.statusCode || 'ERR' : '200',
        message: error ? error.message : 'OK',
        ok: !error,
      });
    } catch (err: any) {
      results.push({
        name: 'storage:media',
        status: 'ERR',
        message: err?.message || 'Network error',
        ok: false,
      });
    }
    setProbeResults(results);
    setIsProbing(false);
  };

  const handleCopy = () => {
    const report = JSON.stringify(
      {
        origin: currentOrigin,
        isVercelPreview,
        redirectTo: redirectToUrl,
        originMatchesRedirect,
        sessionStatus: authSummary,
        supabaseUrl: SUPABASE_URL,
        supabaseConfigured: isSupabaseConfigured,
        authSummary,
        oauthDiagnostics: oauthDiag,
        liveVerifierState,
        initialUrl,
        currentUrl,
        probeResults,
        errors: entries,
      },
      null,
      2
    );
    navigator.clipboard?.writeText(report).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };

  return (
    <aside
      id="jhalak-debug-panel"
      aria-label="Debug Panel"
      className="fixed bottom-3 right-3 z-[9999] w-[min(94vw,440px)] max-h-[75vh] flex flex-col rounded-2xl border border-amber-500/50 bg-neutral-950/95 text-neutral-100 shadow-2xl backdrop-blur-md font-mono text-[11px]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-neutral-800 bg-neutral-900/90 rounded-t-2xl">
        <div className="flex items-center gap-1.5 font-bold text-amber-400">
          <Bug className="w-3.5 h-3.5" />
          <span>Debug Mode (?debug=1)</span>
          {entries.length > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px]">
              {entries.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={runProbe}
            disabled={isProbing}
            title="Probe Supabase tables & storage"
            className="p-1 rounded hover:bg-neutral-800 text-sky-400 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isProbing ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={handleCopy}
            title="Copy JSON report"
            className="px-1.5 py-0.5 rounded hover:bg-neutral-800 text-emerald-400 flex items-center gap-1 cursor-pointer"
          >
            <Copy className="w-3 h-3" />
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={clearDebugEntries}
            title="Clear errors"
            className="p-1 rounded hover:bg-neutral-800 text-neutral-400 hover:text-white cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMinimized((m) => !m)}
            title={minimized ? 'Expand' : 'Collapse'}
            className="p-1 rounded hover:bg-neutral-800 text-neutral-400 hover:text-white cursor-pointer"
          >
            {minimized ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              disableDebugMode();
              setEnabled(false);
            }}
            title="Close debug panel"
            className="p-1 rounded hover:bg-neutral-800 text-neutral-400 hover:text-rose-400 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!minimized && (
        <div className="p-3 overflow-y-auto space-y-2.5">
          {/* Config & Auth Summary */}
          <div className="rounded-lg bg-neutral-900/80 border border-neutral-800 p-2 space-y-1">
            <div className="text-neutral-400">
              Supabase: <span className="text-sky-300 break-all">{SUPABASE_URL}</span>
            </div>
            <div className="text-neutral-400">
              Config:{' '}
              <span className={isSupabaseConfigured ? 'text-emerald-400' : 'text-rose-400'}>
                {isSupabaseConfigured ? 'configured' : 'missing anon key'}
              </span>
            </div>
            <div className="text-neutral-400">
              Auth: <span className="text-neutral-100">{authSummary}</span>
            </div>
          </div>

          {/* OAuth Callback Diagnostics */}
          <div className="rounded-lg bg-neutral-900/80 border border-neutral-800 p-2 space-y-1">
            <div className="font-semibold text-amber-300">OAuth Callback Diagnostics</div>
            <div className="text-neutral-400">
              reason:{' '}
              <span
                className={
                  !oauthDiag
                    ? 'text-neutral-300'
                    : oauthDiag.reason === 'ok'
                    ? 'text-emerald-400 font-bold'
                    : oauthDiag.reason === 'cancelled'
                    ? 'text-amber-300 font-bold'
                    : 'text-rose-400 font-bold'
                }
              >
                {oauthDiag ? oauthDiag.reason : '(no callback captured)'}
              </span>
            </div>
            <div className="text-neutral-400 break-all">
              origin:{' '}
              <span className="text-neutral-200">{currentOrigin || '(none)'}</span>{' '}
              <span className={isVercelPreview ? 'text-amber-400' : 'text-emerald-400'}>
                [{isVercelPreview ? 'PREVIEW' : 'PRIMARY'}]
              </span>
            </div>
            <div className="text-neutral-400 break-all">
              redirectTo:{' '}
              <span className={originMatchesRedirect ? 'text-emerald-300' : 'text-rose-300'}>
                {redirectToUrl || '(none)'}
              </span>{' '}
              <span className={originMatchesRedirect ? 'text-emerald-400' : 'text-rose-400'}>
                [{originMatchesRedirect ? 'MATCH' : 'MISMATCH'}]
              </span>
            </div>
            <div className="text-neutral-400 break-all">
              session status:{' '}
              <span className="text-sky-300">{oauthDiag?.sessionStatus || authSummary}</span>
            </div>
            <div className="text-neutral-400">
              PKCE verifier (callback):{' '}
              <span className="text-neutral-200">
                local={oauthDiag ? String(oauthDiag.verifierInLocalStorage) : 'n/a'}, session=
                {oauthDiag ? String(oauthDiag.verifierInSessionStorage) : 'n/a'}
              </span>
            </div>
            <div className="text-neutral-400">
              PKCE verifier (now):{' '}
              <span className="text-neutral-200">
                local={String(liveVerifierState.local)}, session={String(liveVerifierState.session)}
              </span>
            </div>
            {oauthDiag?.detail && (
              <div className="text-rose-200/90 text-[10px] break-all">{oauthDiag.detail}</div>
            )}
          </div>

          {/* Captured URL Query / Hash */}
          <div className="rounded-lg bg-neutral-900/80 border border-neutral-800 p-2 space-y-1">
            <div className="font-semibold text-amber-300">Captured URL (tokens redacted)</div>
            <div className="text-neutral-400 break-all">
              initial: <span className="text-neutral-200">{initialUrl ? `${initialUrl.pathname}${initialUrl.search}${initialUrl.hash}` : '(none)'}</span>
            </div>
            <div className="text-neutral-400 break-all">
              current: <span className="text-neutral-200">{`${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`}</span>
            </div>
          </div>

          {/* Probe Results */}
          {probeResults.length > 0 && (
            <div className="rounded-lg bg-neutral-900/80 border border-neutral-800 p-2 space-y-1">
              <div className="font-semibold text-sky-300">Live Supabase Probe</div>
              {probeResults.map((r) => (
                <div key={r.name} className="flex items-start justify-between gap-2 text-[10px]">
                  <span className="text-neutral-300 shrink-0">{r.name}</span>
                  <span className={`${r.ok ? 'text-emerald-400' : 'text-rose-400'} text-right break-all`}>
                    [{r.status}] {r.message}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Captured Errors & Failed Endpoints */}
          <div className="space-y-1.5">
            <div className="font-semibold text-rose-300">
              Captured Errors / Failed Supabase Calls ({entries.length})
            </div>
            {entries.length === 0 ? (
              <div className="rounded-lg bg-neutral-900/60 border border-neutral-800 p-2 text-neutral-400">
                No errors captured yet. Trigger sign-in or click refresh above to probe endpoints.
              </div>
            ) : (
              entries.map((e) => (
                <div
                  key={e.id}
                  className="rounded-lg bg-rose-950/30 border border-rose-500/40 p-2 space-y-0.5 break-all"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="font-bold text-rose-300">
                      [{e.source.toUpperCase()}] {e.status ? `HTTP ${e.status}` : ''} {e.code ? `• ${e.code}` : ''}
                    </span>
                    <span className="text-neutral-400">{e.timestamp}</span>
                  </div>
                  {e.endpoint && (
                    <div className="text-amber-200 text-[10px]">{e.endpoint}</div>
                  )}
                  {(e.table || e.columns) && (
                    <div className="text-sky-300 text-[10px]">
                      {e.table ? `table: ${e.table}` : ''}
                      {e.table && e.columns ? ' • ' : ''}
                      {e.columns ? `columns: ${e.columns}` : ''}
                    </div>
                  )}
                  <div className="text-neutral-100">{e.message}</div>
                  {e.details && (
                    <div className="text-neutral-400 text-[10px]">{e.details}</div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
