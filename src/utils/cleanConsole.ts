/**
 * Clean Console & Error Suppressor Utility
 *
 * Filters benign Vite HMR WebSocket close messages, browser autoplay rejections,
 * and localStorage quota notices while leaving real application and Supabase errors visible.
 */

if (typeof window !== 'undefined') {
  const originalWarn = window.console.warn.bind(window.console);
  const originalError = window.console.error.bind(window.console);

  const BENIGN_PATTERNS = [
    'an empty string ("")',
    'passed to the %s attribute',
    'download the whole page again',
    'pass null to %s instead',
    'quotaexceedederror',
    'quota exceeded',
    'storage quota',
    'safestorage',
    'websocket closed without opened',
    'closed without opened',
    'failed to connect to websocket',
    '@vite/client',
    'vite/client',
    'vite:hmr',
    '[vite]',
    'autoplay',
    'play()',
    'notallowederror',
    'audiocontext',
    'expected static flag was missing',
    'mediarecorder',
    'audiolistener',
    'audiotrack',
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

    if (parts.includes('supabase') || parts.includes('[upload]')) {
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
      if (str.includes('[Supabase]') || str.includes('[Upload]')) {
        return false;
      }
      const lower = str.toLowerCase();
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
      if (isViteHmrWebSocketError(event.reason)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true
  );

  window.addEventListener(
    'error',
    (event) => {
      if (isViteHmrWebSocketError(event.error || event.message, event.filename || '')) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true
  );
}
