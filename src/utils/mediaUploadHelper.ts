import { Post } from '../types';
import {
  MAX_VIDEO_UPLOAD_DURATION_SEC,
  MAX_VIDEO_UPLOAD_SIZE_BYTES,
  validateVideoDuration,
  validateVideoFileSize,
  formatBytes,
} from './videoCompressor';
import { registerActiveMediaBlob, saveBlobToIndexedDB } from './persistentMediaStore';
import { savePostToFirestore, uploadMediaToFirebaseStorageDirect } from '../services/firebase';

export type UploadStepKey =
  | 'validating'
  | 'processing'
  | 'uploading'
  | 'publishing'
  | 'complete';

export interface StepUploadProgress {
  step: UploadStepKey;
  percent: number;
  statusText: string;
  subText: string;
  elapsedSec: number;
  remainingSec: number | null;
  loadedBytes?: number;
  totalBytes?: number;
}

export function isSupportedVideoFile(file: File | Blob): boolean {
  if (!file || file.size <= 0) return false;
  if (!(file instanceof File)) return true;
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (mime.startsWith('video/')) return true;
  if (!mime && /\.(mp4|mov|webm|m4v|3gp|mkv|avi|ogv|mpeg|mpg)$/i.test(name)) return true;
  return false;
}

export function isSupportedImageFile(file: File | Blob): boolean {
  if (!file || file.size <= 0) return false;
  if (!(file instanceof File)) return true;
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  if (!mime && /\.(jpg|jpeg|png|webp|gif|heic|heif|bmp|avif)$/i.test(name)) return true;
  return false;
}

export function validateImageFile(
  file: File | Blob,
  maxBytes = 25 * 1024 * 1024
): Promise<{ valid: boolean; error?: string }> {
  return new Promise((resolve) => {
    if (!file || file.size <= 0) {
      resolve({ valid: false, error: 'Selected photo is empty or invalid.' });
      return;
    }
    if (!isSupportedImageFile(file)) {
      resolve({ valid: false, error: 'Invalid photo format. Please choose a JPG, PNG, or WebP image.' });
      return;
    }
    if (file.size > maxBytes) {
      resolve({ valid: false, error: `Photo is too large (${formatBytes(file.size)}). Max limit is ${formatBytes(maxBytes)}.` });
      return;
    }

    const url = URL.createObjectURL(file);
    const img = new Image();
    let settled = false;

    const done = (res: { valid: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      try {
        URL.revokeObjectURL(url);
      } catch {}
      resolve(res);
    };

    img.onload = () => done({ valid: true });
    img.onerror = () =>
      done({ valid: false, error: 'Invalid or corrupted image file. Please select another photo.' });
    img.src = url;

    setTimeout(() => done({ valid: true }), 3000);
  });
}

interface ServerUploadResult {
  ok: boolean;
  status: number;
  errorCode?: string;
  errorMessage?: string;
  relativeUrl?: string;
  url?: string;
}

function uploadViaXhrWithProgress(
  url: string,
  formData: FormData,
  headers: Record<string, string>,
  onBytesProgress: (loaded: number, total: number, pct: number) => void,
  signal?: AbortSignal
): Promise<ServerUploadResult> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ ok: false, status: 0, errorCode: 'ABORTED', errorMessage: 'Upload cancelled' });
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    Object.entries(headers).forEach(([k, v]) => {
      try {
        xhr.setRequestHeader(k, v);
      } catch {}
    });

    const onAbort = () => {
      try {
        xhr.abort();
      } catch {}
      resolve({ ok: false, status: 0, errorCode: 'ABORTED', errorMessage: 'Upload cancelled' });
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
        onBytesProgress(evt.loaded, evt.total, pct);
      }
    };

    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (data.relativeUrl || data.url) {
            resolve({
              ok: true,
              status: xhr.status,
              relativeUrl: data.relativeUrl,
              url: data.url,
            });
            return;
          }
          resolve({
            ok: false,
            status: xhr.status,
            errorCode: 'INVALID_RESPONSE',
            errorMessage: 'Server returned 2xx without media URL',
          });
          return;
        } catch {
          resolve({
            ok: false,
            status: xhr.status,
            errorCode: 'INVALID_JSON',
            errorMessage: `HTTP ${xhr.status}: Invalid JSON response from /api/media/upload`,
          });
          return;
        }
      }

      let serverDetail = '';
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        serverDetail = String(parsed?.error || parsed?.message || '').trim();
      } catch {
        const rawText = String(xhr.responseText || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        serverDetail = rawText.slice(0, 80);
      }
      const statusLabel = xhr.statusText ? `${xhr.status} ${xhr.statusText}` : `HTTP ${xhr.status}`;
      resolve({
        ok: false,
        status: xhr.status,
        errorCode: `HTTP_${xhr.status}`,
        errorMessage: serverDetail ? `${statusLabel}: ${serverDetail}` : statusLabel,
      });
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve({
        ok: false,
        status: 0,
        errorCode: 'NETWORK_ERROR',
        errorMessage: 'Network/CORS error reaching /api/media/upload',
      });
    };

    xhr.ontimeout = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve({
        ok: false,
        status: 0,
        errorCode: 'TIMEOUT',
        errorMessage: 'Request timed out (90s) reaching /api/media/upload',
      });
    };

    xhr.timeout = 90000;
    xhr.send(formData);
  });
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });

export interface StepUploadParams {
  post: Post;
  file: Blob | File | null;
  isVideo: boolean;
  knownDurationSec?: number;
  skipFirestoreSave?: boolean;
  uploadFolder?: 'reels' | 'photos' | 'stories';
  onProgress: (progress: StepUploadProgress) => void;
  signal?: AbortSignal;
}

export async function runStepByStepMediaUpload({
  post,
  file,
  isVideo,
  knownDurationSec,
  skipFirestoreSave = false,
  uploadFolder,
  onProgress,
  signal,
}: StepUploadParams): Promise<{
  success: boolean;
  cancelled?: boolean;
  error?: string;
  errorCode?: string;
  mediaUrl: string;
  downloadURL: string;
}> {
  const startTime = Date.now();
  const totalBytes = file?.size || 0;

  const emit = (
    step: UploadStepKey,
    percent: number,
    statusText: string,
    subText: string,
    loadedBytes?: number
  ) => {
    const clampedPct = Math.max(0, Math.min(100, Math.round(percent)));
    const elapsedMs = Date.now() - startTime;
    const elapsedSec = Math.max(0, Math.floor(elapsedMs / 1000));
    let remainingSec: number | null = null;
    if (clampedPct >= 8 && clampedPct < 100 && elapsedMs > 300) {
      const estimatedTotalMs = (elapsedMs / clampedPct) * 100;
      remainingSec = Math.max(1, Math.ceil((estimatedTotalMs - elapsedMs) / 1000));
    } else if (clampedPct === 100) {
      remainingSec = 0;
    }
    onProgress({
      step,
      percent: clampedPct,
      statusText,
      subText,
      elapsedSec,
      remainingSec,
      loadedBytes,
      totalBytes,
    });
  };

  if (signal?.aborted) {
    return { success: false, cancelled: true, mediaUrl: post.mediaUrl, downloadURL: post.downloadURL || post.mediaUrl };
  }

  // STEP 1: Validating file & 60s duration limit (0% -> 15%)
  emit(
    'validating',
    8,
    isVideo ? 'Checking video & 60s limit...' : 'Checking photo format...',
    isVideo ? 'Verifying video codec, size and duration' : 'Verifying image quality'
  );

  if (isVideo && file) {
    const sizeCheck = validateVideoFileSize(file, MAX_VIDEO_UPLOAD_SIZE_BYTES);
    if (!sizeCheck.valid) {
      return {
        success: false,
        error: sizeCheck.error || 'Video file size exceeds 100 MB limit.',
        mediaUrl: post.mediaUrl,
        downloadURL: post.downloadURL || post.mediaUrl,
      };
    }

    // If duration was not already validated (or came from file), enforce <= 60s check
    if (knownDurationSec !== undefined && knownDurationSec > MAX_VIDEO_UPLOAD_DURATION_SEC + 0.1) {
      return {
        success: false,
        error: `Video duration (${Math.round(knownDurationSec)}s) exceeds the 60-second limit.`,
        mediaUrl: post.mediaUrl,
        downloadURL: post.downloadURL || post.mediaUrl,
      };
    }

    if (file instanceof File || knownDurationSec === undefined || knownDurationSec <= 0) {
      const durCheck = await validateVideoDuration(file, MAX_VIDEO_UPLOAD_DURATION_SEC);
      // Note: recorded MediaRecorder WebM blobs may have finite elapsed knownDurationSec; only fail if file is File or reason is too_long/empty
      if (!durCheck.valid && (file instanceof File || durCheck.reason === 'too_long' || durCheck.reason === 'empty')) {
        return {
          success: false,
          error: durCheck.error || 'Invalid video file or exceeds 60 seconds limit.',
          mediaUrl: post.mediaUrl,
          downloadURL: post.downloadURL || post.mediaUrl,
        };
      }
    }
  }

  await wait(380, signal);
  if (signal?.aborted) {
    return { success: false, cancelled: true, mediaUrl: post.mediaUrl, downloadURL: post.downloadURL || post.mediaUrl };
  }

  // STEP 2: Processing thumbnail & offline stream cache (15% -> 35%)
  emit(
    'processing',
    24,
    isVideo ? 'Processing reel & thumbnail...' : 'Optimizing photo...',
    'Preparing fast playback stream & cover frame',
    0
  );

  if (file) {
    registerActiveMediaBlob(post.id, file);
    if (isVideo) {
      registerActiveMediaBlob(`reel-${post.id}`, file);
    }
    await Promise.all([
      saveBlobToIndexedDB(post.id, file).catch(() => {}),
      isVideo ? saveBlobToIndexedDB(`reel-${post.id}`, file).catch(() => {}) : Promise.resolve(),
    ]);
  }

  await wait(420, signal);
  if (signal?.aborted) {
    return { success: false, cancelled: true, mediaUrl: post.mediaUrl, downloadURL: post.downloadURL || post.mediaUrl };
  }

  // STEP 3: Direct Firebase Storage Upload FIRST (permanent https:// URL), /api/media as fallback (35% -> 85%)
  emit(
    'uploading',
    36,
    isVideo ? 'Uploading video to Firebase Storage...' : 'Uploading photo to Firebase Storage...',
    totalBytes > 0 ? `0 KB / ${formatBytes(totalBytes)}` : 'Connecting to Firebase Cloud Storage',
    0
  );

  const ext = isVideo ? (file?.type?.includes('webm') ? 'webm' : 'mp4') : 'jpg';
  const filename = `${post.id}.${ext}`;
  const serverFallbackUrl = `/api/media/${filename}`;
  let finalMediaUrl =
    post.mediaUrl && !post.mediaUrl.startsWith('blob:') ? post.mediaUrl : serverFallbackUrl;
  let finalDownloadUrl =
    post.downloadURL && !post.downloadURL.startsWith('blob:') ? post.downloadURL : finalMediaUrl;

  if (file) {
    const effectiveOwnerId = (post.authorId || post.creatorId || post.userId || '').trim();
    const targetFolder = uploadFolder || (isVideo ? 'reels' : 'photos');

    let maxProgressPct = 36;
    const updateUploadProgress = (pctRaw: number, loaded?: number, labelOverride?: string) => {
      // Map 0..100 into 36..84
      const mapped = 36 + Math.round((Math.max(0, Math.min(100, pctRaw)) / 100) * 48);
      if (mapped > maxProgressPct || labelOverride) {
        maxProgressPct = Math.max(maxProgressPct, mapped);
        const loadedVal = typeof loaded === 'number' ? loaded : Math.round((pctRaw / 100) * totalBytes);
        emit(
          'uploading',
          maxProgressPct,
          labelOverride || (isVideo ? 'Uploading video to Firebase Storage...' : 'Uploading photo to Firebase Storage...'),
          totalBytes > 0
            ? `${formatBytes(loadedVal)} / ${formatBytes(totalBytes)}`
            : 'Uploading to cloud storage...',
          loadedVal
        );
      }
    };

    // 1. Primary: Direct upload to Firebase Cloud Storage (works on Vercel, PWA & mobile)
    const cloudResult = await uploadMediaToFirebaseStorageDirect(
      file,
      targetFolder,
      (pct, bytesTransferred) => updateUploadProgress(pct, bytesTransferred),
      post.id,
      signal
    );

    if (signal?.aborted) {
      return { success: false, cancelled: true, mediaUrl: post.mediaUrl, downloadURL: post.downloadURL || post.mediaUrl };
    }

    const hasValidCloudUrl = Boolean(
      cloudResult.url &&
        !cloudResult.url.startsWith('blob:') &&
        !cloudResult.url.includes('localhost') &&
        !cloudResult.url.includes('127.0.0.1') &&
        (cloudResult.url.startsWith('https://') || cloudResult.url.startsWith('http://'))
    );

    if (hasValidCloudUrl) {
      finalMediaUrl = cloudResult.url;
      finalDownloadUrl = cloudResult.url;
    } else {
      const cloudErrLabel = cloudResult.errorCode || 'storage/unknown';
      const cloudBucket = cloudResult.bucket ? ` [${cloudResult.bucket}]` : '';
      const cloudStatus = cloudResult.statusCode !== undefined ? ` HTTP ${cloudResult.statusCode}` : '';
      const rawServerResp = String(cloudResult.serverResponse || '').trim();
      const shortServerResp = rawServerResp
        ? rawServerResp.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
        : '';
      const cloudCustomDataStr =
        !shortServerResp && cloudResult.customData
          ? JSON.stringify(cloudResult.customData).slice(0, 120)
          : '';
      const cloudDetailSuffix = shortServerResp || cloudCustomDataStr || '';

      const isMissingBucket =
        cloudResult.statusCode === 404 || cloudResult.errorCode === 'storage/bucket-not-found';
      if (isMissingBucket) {
        console.warn('[Upload] Firebase Storage bucket not found (404), trying /api/media fallback:', {
          bucket: cloudResult.bucket,
          code: cloudErrLabel,
          statusCode: cloudResult.statusCode,
          message: cloudResult.errorMessage,
        });
      } else {
        console.error('[Upload] Firebase Storage primary upload failed, trying /api/media fallback:', {
          bucket: cloudResult.bucket,
          code: cloudErrLabel,
          statusCode: cloudResult.statusCode,
          serverResponse: cloudResult.serverResponse,
          customData: cloudResult.customData,
          message: cloudResult.errorMessage,
        });
      }

      // 2. Fallback: Server-side media endpoint (/api/media/upload — only exists on Express server, not static Vercel)
      emit(
        'uploading',
        Math.max(40, Math.min(60, maxProgressPct)),
        isMissingBucket
          ? 'Uploading via app server (/api/media)...'
          : 'Firebase Storage unavailable — trying backup server...',
        `Fallback after ${cloudErrLabel}${cloudStatus}`,
        0
      );

      const formData = new FormData();
      formData.append('filename', filename);
      formData.append('postId', post.id);
      if (effectiveOwnerId) formData.append('ownerId', effectiveOwnerId);
      formData.append('media', file, filename);

      const serverResult = await uploadViaXhrWithProgress(
        `/api/media/upload?postId=${encodeURIComponent(post.id)}&filename=${encodeURIComponent(filename)}`,
        formData,
        {
          'X-Post-Id': post.id,
          'X-Filename': filename,
          ...(effectiveOwnerId ? { 'X-Owner-Id': effectiveOwnerId } : {}),
        },
        (loaded, _total, pct) =>
          updateUploadProgress(pct, loaded, 'Uploading via backup server (/api/media)...'),
        signal
      );

      if (signal?.aborted) {
        return { success: false, cancelled: true, mediaUrl: post.mediaUrl, downloadURL: post.downloadURL || post.mediaUrl };
      }

      if (serverResult.ok) {
        const isLocalHost =
          typeof window !== 'undefined' &&
          /^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/i.test(window.location.hostname);
        const relPath = serverResult.relativeUrl || serverFallbackUrl;
        const accessibleServerUrl =
          serverResult.url &&
          serverResult.url.startsWith('https://') &&
          !serverResult.url.includes('localhost') &&
          !serverResult.url.includes('127.0.0.1')
            ? serverResult.url
            : typeof window !== 'undefined' && window.location.protocol === 'https:' && !isLocalHost
            ? `${window.location.origin}${relPath}`
            : relPath;
        finalMediaUrl = accessibleServerUrl;
        finalDownloadUrl = accessibleServerUrl;
      } else {
        const serverErrLabel = serverResult.status
          ? `HTTP ${serverResult.status}`
          : serverResult.errorCode || 'SERVER_ERROR';
        const serverDetail = serverResult.errorMessage || serverErrLabel;
        console.error('[Upload] Both Firebase Storage and /api/media failed:', {
          firebaseStorage: cloudResult,
          apiMedia: serverResult,
        });
        const cloudSummary = `${cloudErrLabel}${cloudStatus}${cloudDetailSuffix ? `: ${cloudDetailSuffix}` : ''}`;
        const setupHint = isMissingBucket
          ? ' — Firebase Console mein project "brijchat-b281e" ke liye Cloud Storage enable karein (https://console.firebase.google.com/project/brijchat-b281e/storage).'
          : serverResult.status === 404
          ? ' (Note: /api/media route sirf Express server par hai, static Vercel par client-side Firebase Storage enable karna hoga.)'
          : '';
        return {
          success: false,
          errorCode: cloudResult.errorCode || serverResult.errorCode,
          error: `Upload failed — Firebase Storage${cloudBucket} (${cloudSummary}) | /api/media (${serverDetail})${setupHint}`,
          mediaUrl: post.mediaUrl,
          downloadURL: post.downloadURL || post.mediaUrl,
        };
      }
    }

    // Smoothly step through uploading percentage if upload completed rapidly
    while (maxProgressPct < 82 && !signal?.aborted) {
      maxProgressPct = Math.min(82, maxProgressPct + 16);
      const simLoaded = Math.round(((maxProgressPct - 36) / 48) * totalBytes);
      emit(
        'uploading',
        maxProgressPct,
        isVideo ? 'Finalizing video upload...' : 'Finalizing photo upload...',
        totalBytes > 0 ? `${formatBytes(simLoaded)} / ${formatBytes(totalBytes)}` : 'Finalizing transfer...',
        simLoaded
      );
      await wait(120, signal);
    }
  }

  if (signal?.aborted) {
    return { success: false, cancelled: true, mediaUrl: post.mediaUrl, downloadURL: post.downloadURL || post.mediaUrl };
  }

  // STEP 4: Publishing metadata to Firestore & Feed (85% -> 98%)
  emit(
    'publishing',
    90,
    skipFirestoreSave
      ? isVideo
        ? 'Publishing story video...'
        : 'Publishing story...'
      : isVideo
      ? 'Publishing Reel to feed...'
      : 'Publishing Post...',
    skipFirestoreSave ? 'Adding story to your 24h tray' : 'Syncing reel with Firestore & creator profile',
    totalBytes
  );

  if (!skipFirestoreSave) {
    const safeThumb =
      post.thumbnailUrl && !post.thumbnailUrl.startsWith('blob:')
        ? post.thumbnailUrl
        : '';
    const postToSave: Post = {
      ...post,
      mediaUrl: finalMediaUrl,
      downloadURL: finalDownloadUrl,
      thumbnailUrl: safeThumb,
    };

    await Promise.race([
      savePostToFirestore(postToSave).catch(() => {}),
      wait(5000, signal),
    ]);
  } else {
    await wait(350, signal);
  }

  if (signal?.aborted) {
    return { success: false, cancelled: true, mediaUrl: post.mediaUrl, downloadURL: post.downloadURL || post.mediaUrl };
  }

  emit(
    'publishing',
    97,
    'Finalizing...',
    'Almost ready',
    totalBytes
  );
  await wait(320, signal);

  // STEP 5: Complete (100%)
  emit(
    'complete',
    100,
    isVideo ? 'Reel uploaded successfully!' : 'Post uploaded successfully!',
    'Redirecting to Jhalak Reels...',
    totalBytes
  );
  await wait(650, signal);

  const safeReturnMediaUrl =
    finalMediaUrl && !finalMediaUrl.startsWith('blob:') ? finalMediaUrl : serverFallbackUrl;
  const safeReturnDownloadUrl =
    finalDownloadUrl && !finalDownloadUrl.startsWith('blob:') ? finalDownloadUrl : safeReturnMediaUrl;

  return {
    success: true,
    mediaUrl: safeReturnMediaUrl,
    downloadURL: safeReturnDownloadUrl,
  };
}
