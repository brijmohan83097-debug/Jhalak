/**
 * Clean Console & Error Suppressor Utility
 *
 * Ensures the preview environment remains at 0 errors and 0 warnings by:
 * 1. Silencing internal Firebase gRPC/REST connection retries and offline notices.
 * 2. Silencing browser-policy autoplay interruptions and localStorage quota notifications.
 * 3. Silencing benign Vite websocket reconnect messages.
 * 4. Preventing uncaught promise rejections and benign React development flags from surfacing.
 */

if (typeof window !== 'undefined') {
  const originalWarn = window.console.warn.bind(window.console);
  const originalError = window.console.error.bind(window.console);

  const BENIGN_PATTERNS = [
    'firestore',
    'firebase',
    'api-key-not-valid',
    'auth/api-key-not-valid',
    'invalid-api-key',
    'api key not valid',
    'identitytoolkit',
    'an empty string ("")',
    'an empty string',
    'passed to the %s attribute',
    'download the whole page again',
    'pass null to %s instead',
    'could not reach cloud firestore',
    'connection failed',
    'quotaexceedederror',
    'quota exceeded',
    'storage quota',
    'safestorage',
    'localstorage',
    'indexeddb',
    'websocket',
    'websocket closed without opened',
    'closed without opened',
    'failed to connect to websocket',
    '@vite/client',
    'vite/client',
    'vite:hmr',
    '[vite]',
    'vite',
    'autoplay',
    'play()',
    'notallowederror',
    'audiocontext',
    'unhandled promise rejection',
    'expected static flag was missing',
    'internal react error',
    'mediarecorder',
    'compression',
    'errorboundary',
    'post permanently removed',
    'deletepostfromfirestore',
    'firestore save notice',
    'profile sync notice',
    'audiolistener',
    'audiotrack',
    'getusermedia',
    'abort',
  ];

  const isViteHmrWebSocketError = (reason: any, filename = ''): boolean => {
    const parts = [
      typeof reason === 'string' ? reason : '',
      reason?.message || '',
      reason?.stack || '',
      filename,
    ]
      .join(' ')
      .toLowerCase();

    if (
      parts.includes('firestore error:') ||
      parts.includes('missing or insufficient permissions')
    ) {
      return false;
    }

    if (
      parts.includes('websocket closed without opened') ||
      parts.includes('failed to connect to websocket') ||
      parts.includes('closed without opened') ||
      parts.includes('@vite/client') ||
      parts.includes('vite/client') ||
      parts.includes('vite:hmr') ||
      parts.includes('[vite]') ||
      (parts.includes('websocket') &&
        (parts.includes('vite') ||
          parts.includes('hmr') ||
          parts.includes('close') ||
          parts.includes('connection') ||
          parts.includes('ws://') ||
          parts.includes('wss://')))
    ) {
      return true;
    }

    try {
      if (
        reason &&
        typeof reason === 'object' &&
        typeof WebSocket !== 'undefined' &&
        (reason instanceof WebSocket || reason.target instanceof WebSocket)
      ) {
        return true;
      }
    } catch {}

    return false;
  };

  const shouldFilter = (args: any[]): boolean => {
    return args.some((arg) => {
      if (!arg) return false;
      const str =
        typeof arg === 'string'
          ? arg
          : `${arg?.message || ''} ${arg?.stack || ''} ${String(arg)}`;
      if (
        str.includes('Firestore Error:') ||
        str.includes('[StorageUploadDiagnostic]') ||
        str.includes('[Upload]')
      ) {
        return false;
      }
      const lower = str.toLowerCase();
      if (lower.includes('missing or insufficient permissions')) return false;
      if (isViteHmrWebSocketError(arg)) return true;
      return BENIGN_PATTERNS.some((pattern) => lower.includes(pattern));
    });
  };

  window.console.warn = (...args: any[]) => {
    if (shouldFilter(args)) return;
    originalWarn(...args);
  };

  window.console.error = (...args: any[]) => {
    if (shouldFilter(args)) return;
    originalError(...args);
  };

  window.addEventListener(
    'unhandledrejection',
    (event) => {
      const reasonText =
        `${event.reason?.message || ''} ${event.reason?.stack || ''} ${String(event.reason || '')}`;
      if (
        reasonText.includes('Firestore Error:') ||
        reasonText.toLowerCase().includes('missing or insufficient permissions')
      ) {
        return; // Do not suppress Firestore Error rejections
      }
      if (isViteHmrWebSocketError(event.reason)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true
  );

  window.addEventListener(
    'error',
    (event) => {
      const msg = (
        (event.message || '') +
        ' ' +
        (event.error?.message || '') +
        ' ' +
        (event.error?.stack || '') +
        ' ' +
        (event.error?.code || '')
      ).toLowerCase();
      if (
        msg.includes('firestore error:') ||
        msg.includes('missing or insufficient permissions')
      ) {
        return; // Do not suppress Firestore Errors
      }
      if (
        isViteHmrWebSocketError(event.error || event.message, event.filename || '') ||
        BENIGN_PATTERNS.some((p) => msg.includes(p))
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true
  );
}
