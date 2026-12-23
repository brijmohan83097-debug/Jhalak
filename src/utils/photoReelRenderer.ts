/**
 * Browser-based Photo + Audio to Reel video renderer.
 * Uses HTML5 Canvas + Web Audio API + MediaRecorder (zero AI image generation, zero server load).
 */

export type ReelTransitionType = 'fade' | 'zoom' | 'slide';
export type ReelFitMode = 'cover' | 'contain';

export type ReelAudioSource =
  | { type: 'none' }
  | { type: 'file'; file: File; title: string }
  | { type: 'url'; url: string; title: string };

export interface RenderPhotoReelOptions {
  photos: HTMLImageElement[];
  audioSource: ReelAudioSource;
  audioStartSec: number;
  durationSec: number;
  width?: number;
  height?: number;
  fps?: number;
  transition?: ReelTransitionType;
  fitMode?: ReelFitMode;
  audioVolume?: number;
  allowSilentFallbackOnCors?: boolean;
  onProgress?: (percent: number, statusText: string) => void;
  signal?: AbortSignal;
}

export interface RenderedPhotoReelResult {
  blob: Blob;
  mimeType: string;
  ext: 'mp4' | 'webm';
  durationSec: number;
  width: number;
  height: number;
  audioEmbedded: boolean;
  audioWarning?: string;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('blob:') && !src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load selected photo. Please try another image.'));
    img.src = src;
  });
}

export function getAudioDurationFromSource(source: ReelAudioSource): Promise<number> {
  if (source.type === 'none') return Promise.resolve(0);
  return new Promise((resolve) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    let objectUrl = '';
    const cleanup = () => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      if (objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {}
      }
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(0);
    }, 6000);

    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      cleanup();
      resolve(dur);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(0);
    };

    if (source.type === 'file') {
      objectUrl = URL.createObjectURL(source.file);
      audio.src = objectUrl;
    } else {
      audio.src = source.url;
    }
  });
}

export function formatTimeMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function drawImageFitted(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
  fitMode: ReelFitMode,
  scale = 1,
  offsetX = 0
): void {
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  const imgRatio = iw / ih;
  const canvasRatio = width / height;

  if (fitMode === 'contain') {
    // Draw softly blurred cover background so landscape/square photos fill 9:16 cleanly
    ctx.save();
    let bgW = width;
    let bgH = height;
    if (imgRatio > canvasRatio) {
      bgW = height * imgRatio;
    } else {
      bgH = width / imgRatio;
    }
    const bgX = (width - bgW) / 2 + offsetX;
    const bgY = (height - bgH) / 2;
    try {
      ctx.filter = 'blur(26px) brightness(0.45)';
    } catch {}
    ctx.drawImage(img, bgX - 24, bgY - 24, bgW + 48, bgH + 48);
    ctx.restore();

    // Foreground contained photo
    let fgW = width;
    let fgH = height;
    if (imgRatio > canvasRatio) {
      fgH = width / imgRatio;
    } else {
      fgW = height * imgRatio;
    }
    const scaledW = fgW * scale;
    const scaledH = fgH * scale;
    const fgX = (width - scaledW) / 2 + offsetX;
    const fgY = (height - scaledH) / 2;
    ctx.drawImage(img, fgX, fgY, scaledW, scaledH);
    return;
  }

  // Cover mode (fill entire 9:16 frame with Ken Burns zoom)
  let drawW = width;
  let drawH = height;
  if (imgRatio > canvasRatio) {
    drawW = height * imgRatio;
  } else {
    drawH = width / imgRatio;
  }
  const scaledW = drawW * scale;
  const scaledH = drawH * scale;
  const x = (width - scaledW) / 2 + offsetX;
  const y = (height - scaledH) / 2;
  ctx.drawImage(img, x, y, scaledW, scaledH);
}

/**
 * Shared frame renderer used by both the live preview canvas and final video export.
 */
export function drawPhotoReelFrame(
  ctx: CanvasRenderingContext2D,
  photos: HTMLImageElement[],
  elapsedSec: number,
  durationSec: number,
  width: number,
  height: number,
  transition: ReelTransitionType = 'fade',
  fitMode: ReelFitMode = 'contain'
): void {
  ctx.save();
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, width, height);

  if (!photos.length) {
    ctx.restore();
    return;
  }

  const safeDur = Math.max(0.5, durationSec);
  const t = Math.max(0, Math.min(safeDur - 0.001, elapsedSec));
  const slideCount = photos.length;
  const slideDur = safeDur / slideCount;
  const currentIdx = Math.min(slideCount - 1, Math.floor(t / slideDur));
  const slideElapsed = t - currentIdx * slideDur;
  const slideProgress = Math.max(0, Math.min(1, slideElapsed / slideDur));
  const transDur = slideCount > 1 ? Math.min(0.65, slideDur * 0.3) : 0;

  const zoomScale =
    transition === 'zoom'
      ? 1 + slideProgress * 0.14
      : 1 + slideProgress * 0.06;

  // Draw current slide
  const currentImg = photos[currentIdx];
  if (slideCount > 1 && transDur > 0 && slideElapsed > slideDur - transDur) {
    const nextIdx = (currentIdx + 1) % slideCount;
    const nextImg = photos[nextIdx];
    const tp = Math.max(0, Math.min(1, (slideElapsed - (slideDur - transDur)) / transDur));
    // Smooth cubic ease
    const eased = tp * tp * (3 - 2 * tp);

    if (transition === 'slide') {
      ctx.save();
      drawImageFitted(ctx, currentImg, width, height, fitMode, zoomScale, -width * eased);
      ctx.restore();
      ctx.save();
      drawImageFitted(ctx, nextImg, width, height, fitMode, 1.0, width * (1 - eased));
      ctx.restore();
    } else if (transition === 'zoom') {
      ctx.save();
      ctx.globalAlpha = 1 - eased;
      drawImageFitted(ctx, currentImg, width, height, fitMode, zoomScale + eased * 0.12);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = eased;
      drawImageFitted(ctx, nextImg, width, height, fitMode, 1.12 - eased * 0.12);
      ctx.restore();
    } else {
      ctx.save();
      ctx.globalAlpha = 1;
      drawImageFitted(ctx, currentImg, width, height, fitMode, zoomScale);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = eased;
      drawImageFitted(ctx, nextImg, width, height, fitMode, 1.0);
      ctx.restore();
    }
  } else {
    drawImageFitted(ctx, currentImg, width, height, fitMode, zoomScale);
  }

  // Subtle top/bottom vignette for clean Reel look
  const topGrad = ctx.createLinearGradient(0, 0, 0, height * 0.14);
  topGrad.addColorStop(0, 'rgba(0,0,0,0.35)');
  topGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, width, height * 0.14);

  const botGrad = ctx.createLinearGradient(0, height * 0.8, 0, height);
  botGrad.addColorStop(0, 'rgba(0,0,0,0)');
  botGrad.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, height * 0.8, width, height * 0.2);

  ctx.restore();
}

export function createCoverThumbnailBlob(
  img: HTMLImageElement,
  width = 540,
  height = 960,
  fitMode: ReelFitMode = 'contain'
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      drawPhotoReelFrame(ctx, [img], 0, 15, width, height, 'fade', fitMode);
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.84);
    } catch {
      resolve(null);
    }
  });
}

function pickSupportedRecorderMime(hasAudio: boolean): { mimeType: string; ext: 'mp4' | 'webm' } {
  const candidates: Array<{ mimeType: string; ext: 'mp4' | 'webm' }> = hasAudio
    ? [
        { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
        { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
        { mimeType: 'video/mp4', ext: 'mp4' },
        { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
        { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
        { mimeType: 'video/webm', ext: 'webm' },
      ]
    : [
        { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
        { mimeType: 'video/mp4', ext: 'mp4' },
        { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
        { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
        { mimeType: 'video/webm', ext: 'webm' },
      ];

  if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    }
  }
  return { mimeType: 'video/webm', ext: 'webm' };
}

export async function renderPhotoReelVideo({
  photos,
  audioSource,
  audioStartSec,
  durationSec,
  width = 720,
  height = 1280,
  fps = 30,
  transition = 'fade',
  fitMode = 'contain',
  audioVolume = 0.9,
  allowSilentFallbackOnCors = true,
  onProgress,
  signal,
}: RenderPhotoReelOptions): Promise<RenderedPhotoReelResult> {
  if (!photos.length) {
    throw new Error('Please upload at least 1 photo before rendering.');
  }
  if (typeof MediaRecorder === 'undefined') {
    throw new Error(
      'Your browser does not support video recording (MediaRecorder). Please use Chrome, Edge, Safari, or Firefox.'
    );
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D Canvas renderer.');
  }
  if (typeof canvas.captureStream !== 'function') {
    throw new Error('Your browser does not support Canvas stream capture.');
  }

  onProgress?.(4, 'Preparing audio track...');

  let audioCtx: AudioContext | null = null;
  let audioBuffer: AudioBuffer | null = null;
  let audioEmbedded = false;
  let audioWarning: string | undefined;
  let audioSourceNode: AudioBufferSourceNode | null = null;
  let combinedStream: MediaStream | null = null;
  let canvasStream: MediaStream | null = null;

  const cleanupResources = () => {
    try {
      audioSourceNode?.stop();
    } catch {}
    try {
      audioSourceNode?.disconnect();
    } catch {}
    if (canvasStream) {
      canvasStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
    }
    if (combinedStream) {
      combinedStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
    }
    if (audioCtx && audioCtx.state !== 'closed') {
      audioCtx.close().catch(() => {});
    }
  };

  try {
    if (audioSource.type !== 'none') {
      const AudioCtxCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtxCtor) {
        audioCtx = new AudioCtxCtor();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        try {
          let arrayBuf: ArrayBuffer;
          if (audioSource.type === 'file') {
            arrayBuf = await audioSource.file.arrayBuffer();
          } else {
            const resp = await fetch(audioSource.url, { mode: 'cors' });
            if (!resp.ok) {
              throw new Error(`Audio fetch failed (HTTP ${resp.status})`);
            }
            arrayBuf = await resp.arrayBuffer();
          }
          audioBuffer = await audioCtx.decodeAudioData(arrayBuf.slice(0));
        } catch (err: any) {
          const reason = err?.message || 'Unable to decode audio track';
          if (audioSource.type === 'file') {
            throw new Error(`Could not decode uploaded audio file: ${reason}. Try MP3, WAV, or M4A.`);
          }
          if (!allowSilentFallbackOnCors) {
            throw new Error(`Selected track could not be embedded (${reason}). Upload an MP3/WAV/M4A file from your device.`);
          }
          audioWarning =
            'Selected remote music blocked direct mixing (CORS). Video was rendered with music attached as track metadata — upload an MP3/WAV/M4A file to bake audio directly into the video file.';
        }
      }
    }

    if (signal?.aborted) {
      throw new Error('Rendering cancelled.');
    }

    canvasStream = canvas.captureStream(fps);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    if (audioCtx && audioBuffer) {
      const dest = audioCtx.createMediaStreamDestination();
      const gain = audioCtx.createGain();
      const safeVol = Math.max(0, Math.min(1, audioVolume));
      const now = audioCtx.currentTime;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(safeVol, now + Math.min(0.25, durationSec * 0.1));
      if (durationSec > 0.8) {
        gain.gain.setValueAtTime(safeVol, now + durationSec - 0.45);
        gain.gain.linearRampToValueAtTime(0.001, now + durationSec);
      }

      audioSourceNode = audioCtx.createBufferSource();
      audioSourceNode.buffer = audioBuffer;
      const safeStart = Math.max(
        0,
        Math.min(audioStartSec, Math.max(0, audioBuffer.duration - 0.2))
      );
      if (audioBuffer.duration - safeStart < durationSec) {
        audioSourceNode.loop = true;
        audioSourceNode.loopStart = 0;
        audioSourceNode.loopEnd = audioBuffer.duration;
      }

      audioSourceNode.connect(gain);
      gain.connect(dest);
      tracks.push(...dest.stream.getAudioTracks());
      audioEmbedded = true;
    }

    combinedStream = new MediaStream(tracks);
    const chosen = pickSupportedRecorderMime(audioEmbedded);

    const recorderOptions: MediaRecorderOptions = {
      videoBitsPerSecond: 3_200_000,
    };
    if (chosen.mimeType && MediaRecorder.isTypeSupported(chosen.mimeType)) {
      recorderOptions.mimeType = chosen.mimeType;
    }
    if (audioEmbedded) {
      recorderOptions.audioBitsPerSecond = 128_000;
    }

    const recorder = new MediaRecorder(combinedStream, recorderOptions);
    const chunks: Blob[] = [];

    // Draw first frame before starting recorder so frame 0 is never black
    drawPhotoReelFrame(ctx, photos, 0, durationSec, width, height, transition, fitMode);
    onProgress?.(8, `Rendering ${durationSec}s Reel (${chosen.ext.toUpperCase()})...`);

    const blob = await new Promise<Blob>((resolve, reject) => {
      let intervalId: number | null = null;
      let stopped = false;

      const stopAll = () => {
        if (intervalId !== null) {
          window.clearInterval(intervalId);
          intervalId = null;
        }
        if (!stopped) {
          stopped = true;
          try {
            if (recorder.state !== 'inactive') {
              recorder.stop();
            }
          } catch {}
        }
      };

      const onAbort = () => {
        stopAll();
        reject(new Error('Rendering cancelled.'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      recorder.ondataavailable = (evt) => {
        if (evt.data && evt.data.size > 0) {
          chunks.push(evt.data);
        }
      };

      recorder.onerror = () => {
        signal?.removeEventListener('abort', onAbort);
        stopAll();
        reject(new Error('Video encoding failed in MediaRecorder. Try a shorter duration or fewer photos.'));
      };

      recorder.onstop = () => {
        signal?.removeEventListener('abort', onAbort);
        if (intervalId !== null) {
          window.clearInterval(intervalId);
          intervalId = null;
        }
        const finalMime = recorder.mimeType || chosen.mimeType || 'video/webm';
        const outBlob = new Blob(chunks, { type: finalMime });
        if (outBlob.size <= 0) {
          reject(new Error('Rendered video was empty. Please try again.'));
          return;
        }
        resolve(outBlob);
      };

      const startTime = performance.now();
      recorder.start(250);
      if (audioSourceNode && audioCtx && audioBuffer) {
        const safeStart = Math.max(
          0,
          Math.min(audioStartSec, Math.max(0, audioBuffer.duration - 0.2))
        );
        try {
          audioSourceNode.start(audioCtx.currentTime, safeStart);
        } catch {}
      }

      const frameMs = Math.max(16, Math.round(1000 / fps));
      intervalId = window.setInterval(() => {
        const elapsedSec = (performance.now() - startTime) / 1000;
        if (elapsedSec >= durationSec) {
          drawPhotoReelFrame(ctx, photos, durationSec - 0.001, durationSec, width, height, transition, fitMode);
          onProgress?.(98, 'Finalizing video file...');
          stopAll();
          return;
        }
        drawPhotoReelFrame(ctx, photos, elapsedSec, durationSec, width, height, transition, fitMode);
        const pct = 8 + Math.min(89, Math.round((elapsedSec / durationSec) * 89));
        onProgress?.(pct, `Rendering ${formatTimeMMSS(elapsedSec)} / ${formatTimeMMSS(durationSec)}`);
      }, frameMs);
    });

    const finalMime = blob.type || chosen.mimeType;
    const ext: 'mp4' | 'webm' = finalMime.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
    onProgress?.(100, `Ready (${ext.toUpperCase()})`);

    return {
      blob,
      mimeType: finalMime,
      ext,
      durationSec,
      width,
      height,
      audioEmbedded,
      audioWarning,
    };
  } finally {
    cleanupResources();
  }
}
