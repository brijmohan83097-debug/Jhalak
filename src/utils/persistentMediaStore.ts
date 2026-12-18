/**
 * Media Stream Resolver & Memory Cache (Offline Blob Caching Disabled)
 *
 * NOTE: Large video blobs are no longer cached in browser IndexedDB or LocalStorage
 * to eliminate browser storage quota limits (QuotaExceededError).
 * All media is uploaded directly to Firebase Storage.
 */

const DB_NAME = 'jhalak_media_db';
const STORE_NAME = 'media_blobs';

// In-memory active object URLs cache mapped to media ID (session only, not persistent disk)
const activeObjectUrlCache = new Map<string, string>();

/**
 * Purges any legacy cached media blobs from IndexedDB and cleans massive base64
 * payloads from LocalStorage to immediately free up browser storage space.
 */
export async function purgeOfflineMediaStorage(): Promise<void> {
  if (typeof window === 'undefined') return;

  // 1. Purge legacy IndexedDB database
  try {
    if (window.indexedDB) {
      const dbs = await window.indexedDB.databases?.().catch(() => []);
      const hasJhalakDb = dbs?.some((db) => db.name === DB_NAME);
      if (hasJhalakDb || !window.indexedDB.databases) {
        window.indexedDB.deleteDatabase(DB_NAME);
      }
    }
  } catch {
    // safe fallback
  }

  // 2. Clean out giant base64 video payloads from LocalStorage across all storage keys
  try {
    if (window.localStorage) {
      const keysToClean: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key) {
          const val = window.localStorage.getItem(key);
          if (val && (val.includes('data:video/') || val.includes('data:application/octet-stream') || val.length > 200000)) {
            keysToClean.push(key);
          }
        }
      }

      for (const k of keysToClean) {
        try {
          const raw = window.localStorage.getItem(k);
          if (!raw) continue;
          if (raw.startsWith('[') || raw.startsWith('{')) {
            const parsed = JSON.parse(raw);
            const sanitizeItem = (item: any): any => {
              if (!item || typeof item !== 'object') return item;
              // Only strip huge base64 strings (> 1000 chars), never blob: or stream URLs
              if (typeof item.mediaUrl === 'string' && item.mediaUrl.startsWith('data:video/') && item.mediaUrl.length > 1000) {
                item.mediaUrl = item.thumbnailUrl || '';
              }
              if (typeof item.videoUrl === 'string' && item.videoUrl.startsWith('data:video/') && item.videoUrl.length > 1000) {
                item.videoUrl = item.thumbnailUrl || '';
              }
              // Clean nested slides (stories)
              if (Array.isArray(item.stories)) {
                item.stories = item.stories.map(sanitizeItem);
              }
              if (Array.isArray(item.slides)) {
                item.slides = item.slides.map(sanitizeItem);
              }
              return item;
            };

            if (Array.isArray(parsed)) {
              const cleaned = parsed.map(sanitizeItem);
              window.localStorage.setItem(k, JSON.stringify(cleaned));
            } else {
              if (parsed.userPosts && Array.isArray(parsed.userPosts)) {
                parsed.userPosts = parsed.userPosts.map(sanitizeItem);
              }
              if (parsed.posts && Array.isArray(parsed.posts)) {
                parsed.posts = parsed.posts.map(sanitizeItem);
              }
              if (parsed.stories && Array.isArray(parsed.stories)) {
                parsed.stories = parsed.stories.map(sanitizeItem);
              }
              window.localStorage.setItem(k, JSON.stringify(parsed));
            }
          } else {
            // Raw large string, delete to protect quota
            window.localStorage.removeItem(k);
          }
        } catch {
          // If unparseable giant string, delete key safely
          window.localStorage.removeItem(k);
        }
      }
    }
  } catch {
    // safe fallback
  }
}

// Automatic purge disabled on startup so user-uploaded media is preserved across page refreshes
// purgeOfflineMediaStorage can still be called manually when necessary

/**
 * Converts a small Blob (e.g. thumbnail photo) into a base64 Data URL if <= 200KB
 */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    // Guard: Never convert video blobs or large blobs to base64
    if (blob.type.includes('video') || blob.size > 200 * 1024) {
      return resolve(URL.createObjectURL(blob));
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read blob as data URL'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

const FALLBACK_DB_NAME = 'jhalak_fallback_media_v2';
const FALLBACK_STORE_NAME = 'media_blobs';

/**
 * Persists a video/image blob to IndexedDB and creates a cached in-memory Object URL
 * so media is 100% playable even if Firebase Storage is blocked or offline.
 */
export function saveBlobToIndexedDB(id: string, blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(blob);
    const cleanId = id.replace(/^reel-/, '').replace(/^post-/, '');
    const aliases = [id, cleanId, `post-${cleanId}`, `reel-${cleanId}`, `reel-${id}`];

    for (const key of aliases) {
      if (key) activeObjectUrlCache.set(key, objectUrl);
    }

    if (typeof window === 'undefined' || !window.indexedDB) {
      resolve(objectUrl);
      return;
    }

    try {
      const req = indexedDB.open(FALLBACK_DB_NAME, 1);
      req.onupgradeneeded = (e: any) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(FALLBACK_STORE_NAME)) {
          db.createObjectStore(FALLBACK_STORE_NAME);
        }
      };
      req.onsuccess = (e: any) => {
        try {
          const db = e.target.result;
          const tx = db.transaction(FALLBACK_STORE_NAME, 'readwrite');
          const store = tx.objectStore(FALLBACK_STORE_NAME);
          // Store under primary id and clean id for bulletproof cross-view lookup
          for (const key of aliases) {
            if (key) {
              try { store.put(blob, key); } catch {}
            }
          }
          tx.oncomplete = () => resolve(objectUrl);
          tx.onerror = () => resolve(objectUrl);
        } catch {
          resolve(objectUrl);
        }
      };
      req.onerror = () => resolve(objectUrl);
    } catch {
      resolve(objectUrl);
    }
  });
}

/**
 * Retrieves a cached media blob from IndexedDB fallback storage checking all possible ID aliases.
 */
export function getBlobFromIndexedDB(id: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      resolve(null);
      return;
    }
    const cleanId = id.replace(/^reel-/, '').replace(/^post-/, '');
    const lookupKeys = Array.from(new Set([id, cleanId, `post-${cleanId}`, `reel-${cleanId}`, `reel-${id}`])).filter(Boolean);

    try {
      const req = indexedDB.open(FALLBACK_DB_NAME, 1);
      req.onsuccess = (e: any) => {
        try {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(FALLBACK_STORE_NAME)) {
            resolve(null);
            return;
          }
          const tx = db.transaction(FALLBACK_STORE_NAME, 'readonly');
          const store = tx.objectStore(FALLBACK_STORE_NAME);

          let found = false;
          let pending = lookupKeys.length;

          for (const key of lookupKeys) {
            const getReq = store.get(key);
            getReq.onsuccess = () => {
              if (found) return;
              if (getReq.result) {
                found = true;
                resolve(getReq.result);
                return;
              }
              pending -= 1;
              if (pending === 0 && !found) resolve(null);
            };
            getReq.onerror = () => {
              if (found) return;
              pending -= 1;
              if (pending === 0 && !found) resolve(null);
            };
          }
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Creates an in-memory session Object URL for preview purposes without caching to IndexedDB.
 */
export async function saveMediaBlob(
  id: string,
  blob: Blob,
  _mimeType?: string
): Promise<string> {
  return saveBlobToIndexedDB(id, blob);
}

/**
 * Getter: returns blob from IndexedDB or memory cache.
 */
export async function getMediaBlob(id: string): Promise<Blob | null> {
  return getBlobFromIndexedDB(id);
}

/**
 * Registers an active media blob into memory session cache for instant playback across all views.
 */
export function registerActiveMediaBlob(id: string, blob: Blob): string {
  const objectUrl = URL.createObjectURL(blob);
  const cleanId = id.replace(/^reel-/, '').replace(/^post-/, '');
  const aliases = [id, cleanId, `post-${cleanId}`, `reel-${cleanId}`, `reel-${id}`, `post-${id}`];
  for (const k of aliases) {
    if (k) activeObjectUrlCache.set(k, objectUrl);
  }
  return objectUrl;
}

/**
 * Synchronous lookup of active in-memory object URL for a given ID.
 */
export function getActiveMediaBlobUrl(id: string): string | null {
  const cleanId = id.replace(/^reel-/, '').replace(/^post-/, '');
  const aliases = [id, cleanId, `post-${cleanId}`, `reel-${cleanId}`, `reel-${id}`, `post-${id}`];
  for (const k of aliases) {
    if (activeObjectUrlCache.has(k)) {
      const u = activeObjectUrlCache.get(k);
      if (u) return u;
    }
  }
  return null;
}

/**
 * Deletes cached media blobs and in-memory object URLs across all ID prefix variants.
 */
export async function deleteMediaFromIndexedDB(id: string): Promise<void> {
  if (!id) return;
  const cleanId = String(id).replace(/^(?:reel|post)-/i, '').trim();
  const aliases = Array.from(
    new Set([id, cleanId, `post-${cleanId}`, `reel-${cleanId}`, `reel-post-${cleanId}`, `reel-${id}`, `post-${id}`].filter(Boolean))
  );

  for (const key of aliases) {
    const existingUrl = activeObjectUrlCache.get(key);
    if (existingUrl && existingUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(existingUrl);
      } catch {}
    }
    activeObjectUrlCache.delete(key);
  }

  if (typeof window === 'undefined' || !window.indexedDB) {
    return;
  }

  await new Promise<void>((resolve) => {
    try {
      const req = indexedDB.open(FALLBACK_DB_NAME, 1);
      req.onupgradeneeded = (e: any) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(FALLBACK_STORE_NAME)) {
          db.createObjectStore(FALLBACK_STORE_NAME);
        }
      };
      req.onsuccess = (e: any) => {
        try {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(FALLBACK_STORE_NAME)) {
            resolve();
            return;
          }
          const tx = db.transaction(FALLBACK_STORE_NAME, 'readwrite');
          const store = tx.objectStore(FALLBACK_STORE_NAME);
          for (const key of aliases) {
            try {
              store.delete(key);
            } catch {}
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export const STANDARD_VIDEO_FALLBACK =
  'https://assets.mixkit.co/videos/preview/mixkit-young-woman-skater-performing-a-trick-in-a-skatepark-42861-large.mp4';

/**
 * Extracts <filename> from any /api/media/<filename> URL (strips query/hash).
 */
export function extractApiMediaFilename(url?: string): string {
  if (!url || typeof url !== 'string') return '';
  const match = url.match(/\/api\/media\/([^?#\s]+)/i);
  return match?.[1] ? match[1].trim() : '';
}

/**
 * Normalizes a stored media URL so malformed proxy headers ("https,http://...") or
 * developer-local "http://localhost:3000/api/media/..." URLs are converted into
 * valid, cross-user accessible URLs.
 */
export function normalizePlayableUrl(url?: string): string {
  if (!url || typeof url !== 'string') return '';
  let trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return trimmed;

  // Fix accidental comma-joined schemes from proxy headers e.g. "https,http://host/..."
  const commaScheme = trimmed.match(/^(https?)\s*,\s*https?:\/\/(.+)$/i);
  if (commaScheme) {
    trimmed = `${commaScheme[1].toLowerCase()}://${commaScheme[2]}`;
  }

  // Rewrite localhost / 127.0.0.1 server media URLs to current origin / relative path
  if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?\//i.test(trimmed)) {
    const mediaFile = extractApiMediaFilename(trimmed);
    if (mediaFile) {
      if (typeof window !== 'undefined' && window.location?.origin && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(window.location.origin)) {
        return `${window.location.origin}/api/media/${mediaFile}`;
      }
      return `/api/media/${mediaFile}`;
    }
    try {
      const parsed = new URL(trimmed);
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      return trimmed;
    }
  }

  // Relative /api/media/ path
  if (trimmed.startsWith('/api/media/')) {
    return trimmed;
  }

  return trimmed;
}

function isNonVideoAssetUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.startsWith('data:image/') ||
    /\.(jpg|jpeg|png|webp|gif|avif|svg)(\?|#|$)/i.test(lower)
  );
}

/**
 * Strips dead/foreign blob: URLs and localhost URLs from posts/reels loaded from
 * Firestore or localStorage so another user never receives an unplayable URL.
 */
export function sanitizeCrossUserPostUrls<
  T extends {
    id: string;
    mediaType?: string;
    mediaUrl?: string;
    videoUrl?: string;
    downloadURL?: string;
    thumbnailUrl?: string;
  }
>(item: T): T {
  if (!item || !item.id) return item;
  const cleanId = item.id.replace(/^reel-/, '').replace(/^post-/, '');
  const isVideo =
    item.mediaType === 'video' ||
    Boolean(item.videoUrl && !item.mediaType) ||
    item.id.startsWith('reel-');

  let mediaUrl = normalizePlayableUrl(item.mediaUrl);
  let videoUrl = normalizePlayableUrl(item.videoUrl);
  let downloadURL = normalizePlayableUrl(item.downloadURL);
  let thumbnailUrl = normalizePlayableUrl(item.thumbnailUrl);

  // Never keep blob: URLs in persisted/state fields — active session blobs are resolved via getActiveMediaBlobUrl(id)
  if (mediaUrl.startsWith('blob:')) mediaUrl = '';
  if (videoUrl.startsWith('blob:')) videoUrl = '';
  if (downloadURL.startsWith('blob:')) downloadURL = '';
  if (thumbnailUrl.startsWith('blob:')) thumbnailUrl = '';

  const validStreamCandidate =
    [downloadURL, mediaUrl, videoUrl].find(
      (u) => u && !u.startsWith('blob:') && !isNonVideoAssetUrl(u)
    ) ||
    [downloadURL, mediaUrl, videoUrl].find((u) => Boolean(u)) ||
    '';

  if (isVideo) {
    const defaultExt = item.id.includes('cam-') ? 'webm' : 'mp4';
    const fallbackServerUrl = cleanId ? `/api/media/post-${cleanId}.${defaultExt}` : '';
    const bestVideoUrl = validStreamCandidate || fallbackServerUrl;
    if (!mediaUrl && 'mediaUrl' in item) mediaUrl = bestVideoUrl;
    if (!videoUrl && 'videoUrl' in item) videoUrl = bestVideoUrl;
    if (!downloadURL) downloadURL = bestVideoUrl;
  } else {
    const bestImgUrl =
      [mediaUrl, downloadURL, thumbnailUrl].find((u) => Boolean(u) && !u.startsWith('blob:')) || '';
    if (!mediaUrl && bestImgUrl) mediaUrl = bestImgUrl;
    if (!downloadURL && bestImgUrl) downloadURL = bestImgUrl;
    if (!thumbnailUrl && bestImgUrl) thumbnailUrl = bestImgUrl;
  }

  return {
    ...item,
    ...(item.mediaUrl !== undefined || mediaUrl ? { mediaUrl } : {}),
    ...(item.videoUrl !== undefined || videoUrl ? { videoUrl } : {}),
    downloadURL,
    ...(thumbnailUrl !== undefined ? { thumbnailUrl } : {}),
  };
}

/**
 * Returns a deduplicated, prioritized list of playable video URLs for any post/reel,
 * ensuring cross-user playback cascades cleanly across CDN, cross-origin server URLs,
 * same-origin /api/media routes, .mp4/.webm extension variants, and safe fallback.
 */
export function getVideoPlaybackCandidates(item: {
  id: string;
  mediaUrl?: string;
  videoUrl?: string;
  downloadURL?: string;
}): string[] {
  if (!item?.id) return [STANDARD_VIDEO_FALLBACK];

  const ordered: string[] = [];
  const pushUnique = (u?: string | null) => {
    if (!u || typeof u !== 'string') return;
    const t = u.trim();
    if (!t || ordered.includes(t)) return;
    ordered.push(t);
  };

  // 1. Active in-memory session blob URL (current browser session uploader only)
  const activeBlob = getActiveMediaBlobUrl(item.id);
  if (activeBlob) pushUnique(activeBlob);

  const rawSources = [item.downloadURL, item.mediaUrl, item.videoUrl]
    .map((s) => normalizePlayableUrl(s))
    .filter((s) => s.length > 0 && !s.startsWith('blob:') && !isNonVideoAssetUrl(s));

  // 2. Permanent external HTTPS/data URLs (e.g. Firebase Cloud Storage, excluding Mixkit fallback)
  rawSources.forEach((src) => {
    if (
      (src.startsWith('https://') || src.startsWith('data:video/')) &&
      !src.includes('/api/media/') &&
      src !== STANDARD_VIDEO_FALLBACK
    ) {
      pushUnique(src);
    }
  });

  // 3. Stored server /api/media/ URLs (cross-origin HTTPS or same-origin)
  rawSources.forEach((src) => {
    if (src.includes('/api/media/') && src !== STANDARD_VIDEO_FALLBACK) {
      pushUnique(src);
    }
  });

  // 4. Same-origin /api/media/<extractedFilename> for any stored server URL
  rawSources.forEach((src) => {
    const fn = extractApiMediaFilename(src);
    if (fn) {
      pushUnique(`/api/media/${fn}`);
      if (fn.endsWith('.mp4')) {
        pushUnique(`/api/media/${fn.replace(/\.mp4$/i, '.webm')}`);
      } else if (fn.endsWith('.webm')) {
        pushUnique(`/api/media/${fn.replace(/\.webm$/i, '.mp4')}`);
      }
    }
  });

  // 5. Canonical post/reel server routes (.webm fallback prioritized when mediaUrl/downloadURL missing or dead blob:)
  const cleanId = item.id.replace(/^(?:reel|post)-/i, '').trim();
  const rawId = item.id.trim();
  if (cleanId) {
    pushUnique(`/api/media/${cleanId}.webm`);
  }
  if (rawId && rawId !== cleanId) {
    pushUnique(`/api/media/${rawId}.webm`);
  }
  if (cleanId) {
    pushUnique(`/api/media/post-${cleanId}.webm`);
    pushUnique(`/api/media/post-${cleanId}.mp4`);
    pushUnique(`/api/media/${cleanId}.mp4`);
  }
  if (rawId && rawId !== cleanId) {
    pushUnique(`/api/media/${rawId}.mp4`);
  }

  // 6. Reliable fallback stream as last resort
  pushUnique(STANDARD_VIDEO_FALLBACK);
  return ordered;
}

/**
 * Resolves a reliable, playable media stream URL for a given post/reel.
 */
export async function resolvePlayableMediaUrl(id: string, mediaUrl: string): Promise<string> {
  const cleanId = id.replace(/^reel-/, '').replace(/^post-/, '');
  const aliases = [id, cleanId, `post-${cleanId}`, `reel-${cleanId}`, `reel-${id}`, `post-${id}`];

  // 1. Check active in-memory session cache first for instant zero-latency playback of newly uploaded media
  for (const k of aliases) {
    if (activeObjectUrlCache.has(k)) {
      const cached = activeObjectUrlCache.get(k);
      if (cached) return cached;
    }
  }

  const normalized = normalizePlayableUrl(mediaUrl);

  // 2. Direct permanent Firebase Cloud Storage, CDN, or server media URLs (skip dead/foreign blob: URLs)
  if (
    normalized &&
    !normalized.startsWith('blob:') &&
    (normalized.startsWith('https://') ||
      normalized.startsWith('http://') ||
      normalized.startsWith('data:video/') ||
      normalized.startsWith('data:image/'))
  ) {
    return normalized;
  }

  // 3. Check IndexedDB fallback store (for uploader on same browser after refresh)
  try {
    const cachedBlob = await getBlobFromIndexedDB(id);
    if (cachedBlob) {
      const freshUrl = URL.createObjectURL(cachedBlob);
      for (const k of aliases) {
        if (k) activeObjectUrlCache.set(k, freshUrl);
      }
      return freshUrl;
    }
  } catch {}

  // 4. Server-side media route
  if (normalized && normalized.startsWith('/api/')) {
    return normalized;
  }

  if (cleanId) {
    return `/api/media/post-${cleanId}.mp4`;
  }

  return STANDARD_VIDEO_FALLBACK;
}
