/**
 * Client-Side Video Compressor & File Size Validator
 *
 * Compresses large video files directly in the browser before uploading to Firebase/server:
 * 1. Scales down high-resolution videos (1080p, 4K) to 720p (720x1280 for portrait Reels, 1280x720 for landscape).
 * 2. Optimizes bitrate using HTML5 Canvas + MediaRecorder (target ~2 Mbps for crisp 720p video).
 * 3. Enforces a strict maximum file size limit (25MB default).
 * 4. Provides progress tracking, cancellation, and detailed compression statistics.
 */

export const MAX_VIDEO_UPLOAD_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_VIDEO_UPLOAD_SIZE_MB = 100;
export const MAX_VIDEO_UPLOAD_DURATION_SEC = 60; // 60 seconds
export const MAX_LONG_VIDEO_UPLOAD_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB
export const MAX_LONG_VIDEO_UPLOAD_SIZE_MB = 500;

export interface VideoCompressionOptions {
  /** Maximum dimension for the short edge (default: 720 for 720p) */
  maxDimension?: number;
  /** Target video bitrate in bits per second (default: 2_000_000 = 2 Mbps) */
  targetBitrate?: number;
  /** Maximum allowed size in bytes (default: 100MB) */
  maxSizeBytes?: number;
  /** Callback for compression progress (0 - 100) */
  onProgress?: (progress: {
    percent: number;
    currentTime: number;
    duration: number;
    status: string;
  }) => void;
  /** Abort signal to cancel ongoing compression */
  signal?: AbortSignal;
}

export interface VideoCompressionResult {
  blob: Blob;
  originalSize: number;
  compressedSize: number;
  originalWidth: number;
  originalHeight: number;
  targetWidth: number;
  targetHeight: number;
  duration: number;
  savedBytes: number;
  compressionRatio: number;
  wasCompressed: boolean;
}

export interface VideoValidationResult {
  valid: boolean;
  sizeMB: number;
  limitMB: number;
  requiresCompression: boolean;
  error?: string;
}

/**
 * Format bytes to human-readable string (e.g. "14.2 MB", "850 KB")
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Validates whether a video file is within initial upload constraints (max 100MB).
 */
export function validateVideoFileSize(
  file: File | Blob,
  maxSizeBytes = MAX_VIDEO_UPLOAD_SIZE_BYTES
): VideoValidationResult {
  const sizeMB = Number((file.size / (1024 * 1024)).toFixed(2));
  const limitMB = Math.round(maxSizeBytes / (1024 * 1024));

  if (file.size > maxSizeBytes) {
    return {
      valid: false,
      sizeMB,
      limitMB,
      requiresCompression: true,
      error: `File is too large (${sizeMB} MB). Maximum allowed video size is ${limitMB} MB. Please choose a smaller video clip.`,
    };
  }

  const requiresCompression = file.size > 8 * 1024 * 1024;

  return {
    valid: true,
    sizeMB,
    limitMB,
    requiresCompression,
  };
}

/**
 * Formats seconds as mm:ss (e.g. 75 -> "1m 15s (75s)")
 */
export function formatDurationLabel(totalSeconds: number): string {
  const rounded = Math.max(0, Math.round(totalSeconds));
  if (rounded < 60) return `${rounded}s`;
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return secs > 0 ? `${mins}m ${secs}s (${rounded}s)` : `${mins}m (${rounded}s)`;
}

/**
 * Formats seconds into compact YouTube-style duration badge (e.g. 0:45, 12:40, 1:04:22).
 */
export function formatVideoDurationBadge(totalSeconds?: number): string {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${mins}:${pad(secs)}`;
}

/**
 * Validates whether a selected file is a valid, playable video within the duration limit (max 60 seconds).
 * Strictly rejects invalid/corrupted files, non-video files, and videos longer than 60s.
 */
export function validateVideoDuration(
  file: File | Blob,
  maxDurationSec = MAX_VIDEO_UPLOAD_DURATION_SEC
): Promise<{
  valid: boolean;
  duration: number;
  error?: string;
  reason?: 'invalid_file' | 'too_long' | 'empty';
}> {
  return new Promise((resolve) => {
    if (!file || file.size <= 0) {
      resolve({
        valid: false,
        duration: 0,
        reason: 'empty',
        error: 'Selected file is empty or invalid. Please choose a valid video file.',
      });
      return;
    }

    if (file instanceof File) {
      const mime = (file.type || '').toLowerCase();
      const name = (file.name || '').toLowerCase();
      const hasVideoExt = /\.(mp4|mov|webm|m4v|3gp|mkv|avi|ogv|mpeg|mpg)$/i.test(name);
      const isVideoMime = mime.startsWith('video/');
      if ((mime && !isVideoMime) || (!mime && !hasVideoExt)) {
        resolve({
          valid: false,
          duration: 0,
          reason: 'invalid_file',
          error: 'Invalid file format. Please select a valid video file (MP4, MOV, or WebM).',
        });
        return;
      }
    }

    let settled = false;
    let tempUrl = '';
    let tempVideo: HTMLVideoElement | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let trackCheckTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timeoutId) clearTimeout(timeoutId);
      if (trackCheckTimer) clearTimeout(trackCheckTimer);
      if (tempVideo) {
        tempVideo.onloadedmetadata = null;
        tempVideo.onloadeddata = null;
        tempVideo.oncanplay = null;
        tempVideo.ontimeupdate = null;
        tempVideo.onerror = null;
        try {
          tempVideo.pause();
          tempVideo.removeAttribute('src');
          tempVideo.load();
        } catch {}
        tempVideo = null;
      }
      if (tempUrl) {
        try {
          URL.revokeObjectURL(tempUrl);
        } catch {}
        tempUrl = '';
      }
    };

    const finish = (result: {
      valid: boolean;
      duration: number;
      error?: string;
      reason?: 'invalid_file' | 'too_long' | 'empty';
    }) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const evaluateDuration = (rawDuration: number, vidEl: HTMLVideoElement) => {
      if (!isFinite(rawDuration) || isNaN(rawDuration) || rawDuration <= 0) {
        finish({
          valid: false,
          duration: 0,
          reason: 'invalid_file',
          error: 'Invalid or unreadable video file. Please choose another video.',
        });
        return;
      }

      if (vidEl.readyState >= 2 && vidEl.videoWidth === 0 && vidEl.videoHeight === 0) {
        finish({
          valid: false,
          duration: rawDuration,
          reason: 'invalid_file',
          error: 'Selected file has no valid video stream. Please choose a valid video file.',
        });
        return;
      }

      if (rawDuration > maxDurationSec + 0.1) {
        const durLabel = formatDurationLabel(rawDuration);
        finish({
          valid: false,
          duration: rawDuration,
          reason: 'too_long',
          error: `Video duration (${durLabel}) exceeds the ${maxDurationSec}-second limit. Please choose or trim a video up to ${maxDurationSec} seconds.`,
        });
        return;
      }

      finish({ valid: true, duration: rawDuration });
    };

    try {
      tempVideo = document.createElement('video');
      tempVideo.preload = 'metadata';
      tempVideo.muted = true;
      tempVideo.playsInline = true;
      tempUrl = URL.createObjectURL(file);
      tempVideo.src = tempUrl;

      let awaitingInfinitySeek = false;

      tempVideo.onloadedmetadata = () => {
        if (!tempVideo || settled) return;
        const dur = tempVideo.duration;
        if (dur === Infinity) {
          // Some WebM files report Infinity until seeking near end
          awaitingInfinitySeek = true;
          try {
            tempVideo.currentTime = 1e10;
          } catch {
            finish({
              valid: false,
              duration: 0,
              reason: 'invalid_file',
              error: 'Could not read video duration. Please select a standard MP4/MOV/WebM video.',
            });
          }
          return;
        }
        if (dur > maxDurationSec + 0.1) {
          evaluateDuration(dur, tempVideo);
          return;
        }
        // Wait briefly for loadeddata so we also verify video track dimensions if available
        trackCheckTimer = setTimeout(() => {
          if (tempVideo && !settled) {
            evaluateDuration(tempVideo.duration, tempVideo);
          }
        }, 450);
      };

      tempVideo.ontimeupdate = () => {
        if (!tempVideo || settled || !awaitingInfinitySeek) return;
        const dur = tempVideo.duration;
        if (isFinite(dur) && dur > 0) {
          awaitingInfinitySeek = false;
          evaluateDuration(dur, tempVideo);
        }
      };

      tempVideo.onloadeddata = () => {
        if (!tempVideo || settled) return;
        if (tempVideo.duration !== Infinity) {
          evaluateDuration(tempVideo.duration, tempVideo);
        }
      };

      tempVideo.oncanplay = () => {
        if (!tempVideo || settled) return;
        if (tempVideo.duration !== Infinity) {
          evaluateDuration(tempVideo.duration, tempVideo);
        }
      };

      tempVideo.onerror = () => {
        finish({
          valid: false,
          duration: 0,
          reason: 'invalid_file',
          error: 'Invalid or corrupted video file. This file cannot be played or uploaded.',
        });
      };

      tempVideo.load();

      timeoutId = setTimeout(() => {
        finish({
          valid: false,
          duration: 0,
          reason: 'invalid_file',
          error: 'Could not verify video file or duration. Please select a valid MP4, MOV, or WebM video.',
        });
      }, 7000);
    } catch {
      finish({
        valid: false,
        duration: 0,
        reason: 'invalid_file',
        error: 'Unable to process selected video file. Please try a different video.',
      });
    }
  });
}

/**
 * Detect the best supported video mimeType for MediaRecorder in current browser
 */
function getSupportedMimeType(): string {
  const candidates = [
    'video/webm; codecs=vp8,opus',
    'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',
    'video/mp4',
    'video/webm',
    'video/webm; codecs=vp9,opus',
  ];

  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) {
    return 'video/webm';
  }

  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }

  return 'video/webm';
}

/**
 * Compresses a video File or Blob client-side to 720p resolution and optimized bitrate.
 */
export async function compressVideo(
  source: File | Blob,
  options?: VideoCompressionOptions
): Promise<VideoCompressionResult> {
  const maxSizeBytes = options?.maxSizeBytes || MAX_VIDEO_UPLOAD_SIZE_BYTES;
  const maxDim = options?.maxDimension || 720;
  const targetBitrate = options?.targetBitrate || 2_500_000; // 2.5 Mbps stable bitrate
  const originalSize = source.size;

  // Verify MediaRecorder & Canvas stream capture support
  const hasMediaRecorder = typeof MediaRecorder !== 'undefined';
  const hasCaptureStream = typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype;

  // Create temporary video element to read dimensions and duration
  const objectUrl = URL.createObjectURL(source);
  const video = document.createElement('video');
  video.src = objectUrl;
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  (video as any).webkitPlaysInline = true;

  try {
    // 1. Wait for video metadata to load
    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('Failed to load video metadata for compression'));
      };
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error('Timeout loading video metadata'));
      }, 15000);

      const cleanup = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onError);
        clearTimeout(timeout);
      };

      video.addEventListener('loadedmetadata', onLoaded);
      video.addEventListener('error', onError);
    });

    const originalWidth = video.videoWidth || 720;
    const originalHeight = video.videoHeight || 1280;
    const duration = video.duration || 1;

    // Calculate 720p target dimensions preserving aspect ratio
    const isPortrait = originalHeight >= originalWidth;
    let targetWidth = originalWidth;
    let targetHeight = originalHeight;

    if (isPortrait) {
      // Portrait Reel: short edge is width (max 720), long edge is height (max 1280)
      if (originalWidth > maxDim) {
        const ratio = maxDim / originalWidth;
        targetWidth = maxDim;
        targetHeight = Math.round(originalHeight * ratio);
      }
      if (targetHeight > 1280) {
        const ratio = 1280 / targetHeight;
        targetHeight = 1280;
        targetWidth = Math.round(targetWidth * ratio);
      }
    } else {
      // Landscape: short edge is height (max 720), long edge is width (max 1280)
      if (originalHeight > maxDim) {
        const ratio = maxDim / originalHeight;
        targetHeight = maxDim;
        targetWidth = Math.round(originalWidth * ratio);
      }
      if (targetWidth > 1280) {
        const ratio = 1280 / targetWidth;
        targetWidth = 1280;
        targetHeight = Math.round(targetHeight * ratio);
      }
    }

    // Codecs (H.264 / VP8 / VP9) strictly require even dimensions
    targetWidth = targetWidth % 2 === 0 ? targetWidth : targetWidth - 1;
    targetHeight = targetHeight % 2 === 0 ? targetHeight : targetHeight - 1;

    // Check if compression can be skipped (file is already tiny <= 4MB and <= 720p)
    const isAlreadySmall = originalSize <= 4 * 1024 * 1024;
    const isAlready720p = originalWidth <= targetWidth && originalHeight <= targetHeight;

    if (isAlreadySmall && isAlready720p && originalSize <= maxSizeBytes) {
      return {
        blob: source,
        originalSize,
        compressedSize: originalSize,
        originalWidth,
        originalHeight,
        targetWidth,
        targetHeight,
        duration,
        savedBytes: 0,
        compressionRatio: 1,
        wasCompressed: false,
      };
    }

    // If browser lacks MediaRecorder or Canvas captureStream, handle fallback
    if (!hasMediaRecorder || !hasCaptureStream) {
      if (originalSize <= maxSizeBytes) {
        return {
          blob: source,
          originalSize,
          compressedSize: originalSize,
          originalWidth,
          originalHeight,
          targetWidth: originalWidth,
          targetHeight: originalHeight,
          duration,
          savedBytes: 0,
          compressionRatio: 1,
          wasCompressed: false,
        };
      } else {
        throw new Error(
          `Video size (${formatBytes(originalSize)}) exceeds ${formatBytes(maxSizeBytes)} limit and your browser does not support client-side video encoding. Please choose a smaller video.`
        );
      }
    }

    // 2. Setup Canvas & Audio routing
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d', { alpha: false });

    if (!ctx) {
      throw new Error('Canvas 2D context not available');
    }

    // Capture canvas stream at 30 fps
    const canvasStream = canvas.captureStream(30);

    // Capture audio track from video if present
    let audioTrack: MediaStreamTrack | null = null;
    try {
      const vStream =
        (video as any).captureStream ? (video as any).captureStream() :
        (video as any).mozCaptureStream ? (video as any).mozCaptureStream() : null;
      if (vStream && vStream.getAudioTracks && vStream.getAudioTracks().length > 0) {
        audioTrack = vStream.getAudioTracks()[0];
      }
    } catch {}

    const streamTracks: MediaStreamTrack[] = [canvasStream.getVideoTracks()[0]];
    if (audioTrack) {
      streamTracks.push(audioTrack);
    }
    const combinedStream = new MediaStream(streamTracks);

    // 3. Initialize MediaRecorder with optimized bitrate and chosen mimeType
    const mimeType = getSupportedMimeType();
    const recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: targetBitrate,
    });

    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        chunks.push(e.data);
      }
    };

    // 4. Run recording loop while playing video
    const compressedBlob = await new Promise<Blob>((resolve, reject) => {
      let isCompleted = false;
      let animId: number | null = null;

      const finish = (resultBlob?: Blob, err?: Error) => {
        if (isCompleted) return;
        isCompleted = true;

        if (animId !== null) cancelAnimationFrame(animId);
        video.pause();

        combinedStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });

        if (err) {
          reject(err);
        } else if (resultBlob) {
          resolve(resultBlob);
        }
      };

      recorder.onstop = () => {
        if (chunks.length === 0) {
          finish(undefined, new Error('No video data chunks captured during compression'));
          return;
        }
        const outputBlob = new Blob(chunks, { type: mimeType });
        finish(outputBlob);
      };

      recorder.onerror = (e: any) => {
        finish(undefined, new Error(`MediaRecorder error: ${e?.error?.message || 'Unknown recording error'}`));
      };

      // Watch for external cancellation via AbortSignal
      if (options?.signal) {
        options.signal.addEventListener('abort', () => {
          try {
            recorder.stop();
          } catch {}
          finish(undefined, new Error('Video compression was cancelled by user'));
        });
      }

      // Start recording
      recorder.start(250); // collect chunks every 250ms

      let lastTimestamp = 0;
      const FRAME_INTERVAL = 1000 / 30; // 33.33ms = 30 FPS

      const drawLoop = (timestamp: number) => {
        if (isCompleted) return;

        if (timestamp - lastTimestamp >= FRAME_INTERVAL - 2) {
          try {
            ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
          } catch {}
          lastTimestamp = timestamp;
        }

        const currentTime = video.currentTime;
        const dur = video.duration || 1;
        const rawPct = Math.min(99, Math.round((currentTime / dur) * 100));

        if (options?.onProgress) {
          options.onProgress({
            percent: rawPct,
            currentTime,
            duration: dur,
            status: `Compressing to 720p (${rawPct}%)...`,
          });
        }

        animId = requestAnimationFrame(drawLoop);
      };

      video.onended = () => {
        if (options?.onProgress) {
          options.onProgress({
            percent: 100,
            currentTime: video.duration,
            duration: video.duration,
            status: 'Finalizing compressed 720p video...',
          });
        }
        if (recorder.state === 'recording') {
          recorder.stop();
        }
      };

      // Play video to push frames
      video.currentTime = 0;
      video.playbackRate = 1.0;
      video
        .play()
        .then(() => {
          animId = requestAnimationFrame(drawLoop);
        })
        .catch((playErr) => {
          // If playback failed, reject
          finish(undefined, new Error(`Playback failed during compression: ${playErr.message}`));
        });

      // Safety timeout (max 45 seconds)
      const maxWaitMs = Math.min(60000, Math.max(15000, (duration + 5) * 1000));
      setTimeout(() => {
        if (!isCompleted) {
          if (recorder.state === 'recording') {
            recorder.stop();
          } else {
            finish(undefined, new Error('Compression timed out'));
          }
        }
      }, maxWaitMs);
    });

    const compressedSize = compressedBlob.size;

    // Check if compressed video exceeds limit
    if (compressedSize > maxSizeBytes) {
      throw new Error(
        `Compressed video (${formatBytes(compressedSize)}) still exceeds the ${formatBytes(maxSizeBytes)} limit. Please choose a shorter clip.`
      );
    }

    const savedBytes = Math.max(0, originalSize - compressedSize);
    const compressionRatio = Number((compressedSize / originalSize).toFixed(2));

    return {
      blob: compressedBlob,
      originalSize,
      compressedSize,
      originalWidth,
      originalHeight,
      targetWidth,
      targetHeight,
      duration,
      savedBytes,
      compressionRatio,
      wasCompressed: true,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
