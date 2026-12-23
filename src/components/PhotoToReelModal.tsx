import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  X,
  ImagePlus,
  Music,
  Upload,
  Play,
  Pause,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Film,
  Download,
  Send,
  AlertCircle,
  Loader2,
  Volume2,
  Scissors,
  Globe,
  Lock,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { ContentCategory, CREATOR_NICHES, Post, Reel, User } from '../types';
import { ReelsAudioSelector } from './ReelsAudioSelector';
import { StepUploadProgressOverlay } from './StepUploadProgressOverlay';
import {
  addSessionAudioTrack,
  validateCustomAudioFile,
  formatAudioDuration,
  AUDIO_RIGHTS_CONFIRMATION_TEXT,
  AUDIO_UPLOAD_POLICY_NOTE,
} from '../services/audioApiService';
import { SAMPLE_COVER_ASSETS } from '../data/sampleAudioTracks';
import {
  createCoverThumbnailBlob,
  drawPhotoReelFrame,
  formatTimeMMSS,
  getAudioDurationFromSource,
  loadImageElement,
  renderPhotoReelVideo,
  type ReelAudioSource,
  type ReelFitMode,
  type ReelTransitionType,
  type RenderedPhotoReelResult,
} from '../utils/photoReelRenderer';
import {
  runStepByStepMediaUpload,
  type StepUploadProgress,
  validateImageFile,
} from '../utils/mediaUploadHelper';
import { uploadMediaToSupabaseStorage } from '../services/supabaseService';
import { formatBytes } from '../utils/videoCompressor';
import { pauseAllMedia } from '../utils/mediaCoordinator';

interface UploadedPhotoItem {
  id: string;
  file: File;
  objectUrl: string;
  img: HTMLImageElement;
}

interface SelectedAudioMeta {
  id?: string;
  title: string;
  artist?: string;
  coverUrl?: string;
  remoteUrl?: string;
  source: ReelAudioSource;
  durationSec: number;
  isCustomUpload?: boolean;
  licenseLabel: 'Licensed / Original';
}

export interface PhotoToReelModalProps {
  isOpen: boolean;
  currentUser: User;
  onClose: () => void;
  onPostCreated: (newPost: Post, newReel?: Reel) => void;
  onShowToast?: (message: string) => void;
}

const DURATION_PRESETS = [10, 15, 30, 45, 60] as const;
const MAX_PHOTOS = 15;
const PREVIEW_W = 540;
const PREVIEW_H = 960;

export const PhotoToReelModal: React.FC<PhotoToReelModalProps> = ({
  isOpen,
  currentUser,
  onClose,
  onPostCreated,
  onShowToast,
}) => {
  const [photos, setPhotos] = useState<UploadedPhotoItem[]>([]);
  const [activeTab, setActiveTab] = useState<'photos' | 'audio' | 'publish'>('photos');
  const [showAudioPicker, setShowAudioPicker] = useState(false);

  const [selectedAudio, setSelectedAudio] = useState<SelectedAudioMeta | null>(null);
  const [customAudioRightsConfirmed, setCustomAudioRightsConfirmed] = useState(false);
  const [audioStartSec, setAudioStartSec] = useState(0);
  const [durationSec, setDurationSec] = useState(15);
  const [audioVolume, setAudioVolume] = useState(0.9);
  const [transition, setTransition] = useState<ReelTransitionType>('fade');
  const [fitMode, setFitMode] = useState<ReelFitMode>('contain');

  // Preview playback state
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [previewTimeSec, setPreviewTimeSec] = useState(0);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewAudioObjUrlRef = useRef<string>('');
  const previewTimerRef = useRef<number | null>(null);

  // Caption & publishing metadata
  const [caption, setCaption] = useState('');
  const [category, setCategory] = useState<ContentCategory>(currentUser.creatorCategory || 'Music');
  const [privacy, setPrivacy] = useState<'public' | 'private'>('public');

  // Rendering state
  const [isRendering, setIsRendering] = useState(false);
  const [renderPercent, setRenderPercent] = useState(0);
  const [renderStatus, setRenderStatus] = useState('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const renderAbortRef = useRef<AbortController | null>(null);

  const [renderedResult, setRenderedResult] = useState<RenderedPhotoReelResult | null>(null);
  const [renderedPreviewUrl, setRenderedPreviewUrl] = useState<string>('');

  // Upload state
  const [isPublishing, setIsPublishing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<StepUploadProgress | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  // Stop background feed media when creator opens
  useEffect(() => {
    if (isOpen) {
      pauseAllMedia();
    }
  }, [isOpen]);

  // Clean up object URLs on unmount or close
  const photosRef = useRef<UploadedPhotoItem[]>([]);
  photosRef.current = photos;
  const renderedUrlRef = useRef<string>('');
  renderedUrlRef.current = renderedPreviewUrl;

  const stopPreviewPlayback = useCallback(() => {
    setIsPreviewPlaying(false);
    if (previewTimerRef.current !== null) {
      window.clearInterval(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    if (previewAudioRef.current) {
      try {
        previewAudioRef.current.pause();
      } catch {}
    }
  }, []);

  useEffect(() => {
    return () => {
      stopPreviewPlayback();
      renderAbortRef.current?.abort();
      uploadAbortRef.current?.abort();
      photosRef.current.forEach((p) => {
        try {
          URL.revokeObjectURL(p.objectUrl);
        } catch {}
      });
      if (previewAudioObjUrlRef.current) {
        try {
          URL.revokeObjectURL(previewAudioObjUrlRef.current);
        } catch {}
      }
      if (renderedUrlRef.current) {
        try {
          URL.revokeObjectURL(renderedUrlRef.current);
        } catch {}
      }
    };
  }, [stopPreviewPlayback]);

  // Keep preview audio element synced with selectedAudio
  useEffect(() => {
    stopPreviewPlayback();
    if (previewAudioObjUrlRef.current) {
      try {
        URL.revokeObjectURL(previewAudioObjUrlRef.current);
      } catch {}
      previewAudioObjUrlRef.current = '';
    }
    const audio = previewAudioRef.current;
    if (!audio) return;

    if (!selectedAudio || selectedAudio.source.type === 'none') {
      audio.removeAttribute('src');
      audio.load();
      return;
    }
    if (selectedAudio.source.type === 'file') {
      const objUrl = URL.createObjectURL(selectedAudio.source.file);
      previewAudioObjUrlRef.current = objUrl;
      audio.src = objUrl;
    } else {
      audio.src = selectedAudio.source.url;
    }
    audio.volume = audioVolume;
    audio.loop = true;
    audio.load();
  }, [selectedAudio, stopPreviewPlayback]);

  useEffect(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.volume = audioVolume;
    }
  }, [audioVolume]);

  // Draw current frame onto preview canvas whenever inputs change
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawPhotoReelFrame(
      ctx,
      photos.map((p) => p.img),
      previewTimeSec,
      durationSec,
      PREVIEW_W,
      PREVIEW_H,
      transition,
      fitMode
    );
  }, [photos, previewTimeSec, durationSec, transition, fitMode]);

  // Clear previous render whenever editing inputs change
  const clearRenderedOutput = useCallback(() => {
    setRenderedResult(null);
    setRenderError(null);
    if (renderedUrlRef.current) {
      try {
        URL.revokeObjectURL(renderedUrlRef.current);
      } catch {}
      setRenderedPreviewUrl('');
    }
  }, []);

  if (!isOpen) return null;

  const handlePhotoFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;

    setRenderError(null);
    clearRenderedOutput();
    const remainingSlots = Math.max(0, MAX_PHOTOS - photos.length);
    if (remainingSlots === 0) {
      onShowToast?.(`Maximum ${MAX_PHOTOS} photos allowed per reel.`);
      return;
    }

    const toProcess = files.slice(0, remainingSlots);
    const added: UploadedPhotoItem[] = [];
    for (const file of toProcess) {
      const validation = await validateImageFile(file);
      if (!validation.valid) {
        onShowToast?.(validation.error || `Skipped invalid file: ${file.name}`);
        continue;
      }
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await loadImageElement(objectUrl);
        added.push({
          id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          file,
          objectUrl,
          img,
        });
      } catch {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {}
        onShowToast?.(`Could not load photo: ${file.name}`);
      }
    }

    if (added.length > 0) {
      setPhotos((prev) => [...prev, ...added]);
      setPreviewTimeSec(0);
    }
  };

  const handleMovePhoto = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= photos.length) return;
    clearRenderedOutput();
    setPhotos((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleRemovePhoto = (id: string) => {
    clearRenderedOutput();
    setPhotos((prev) => {
      const found = prev.find((p) => p.id === id);
      if (found) {
        try {
          URL.revokeObjectURL(found.objectUrl);
        } catch {}
      }
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleAudioFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setRenderError(null);
    const validation = await validateCustomAudioFile(file);
    if (!validation.valid) {
      setRenderError(validation.error || 'Please pick a valid MP3, WAV, M4A, or OGG file.');
      return;
    }

    clearRenderedOutput();
    const cleanTitle =
      file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'My Original Audio';
    const src: ReelAudioSource = { type: 'file', file, title: cleanTitle };
    const dur = validation.durationSec || (await getAudioDurationFromSource(src));
    const trackId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    setSelectedAudio({
      id: trackId,
      title: cleanTitle,
      artist: 'My Upload (This Session)',
      source: src,
      durationSec: dur,
      isCustomUpload: true,
      licenseLabel: 'Licensed / Original',
    });
    setCustomAudioRightsConfirmed(false);
    setAudioStartSec(0);
    onShowToast?.(`Audio loaded: ${cleanTitle}. Please confirm usage rights.`);
  };

  const handleSelectCatalogTrack = async (track: any) => {
    const rawFile = track?.file instanceof File ? track.file : null;
    const url = String(track?.audioUrl || track?.previewUrl || '').trim();
    if (!rawFile && !url) {
      onShowToast?.('This track has no playable audio URL.');
      return;
    }
    clearRenderedOutput();

    const isCustom = Boolean(track?.isCustomUpload || rawFile);
    const src: ReelAudioSource = rawFile
      ? { type: 'file', file: rawFile, title: track.title || 'My Original Audio' }
      : { type: 'url', url, title: track.title || 'Licensed Audio' };
    const dur =
      Number(track?.durationSec) > 0
        ? Number(track.durationSec)
        : await getAudioDurationFromSource(src);

    setSelectedAudio({
      id: track.id,
      title: track.title || 'Licensed Audio',
      artist: track.artist || 'Jhalak Licensed Audio',
      coverUrl: track.coverUrl,
      remoteUrl: rawFile ? undefined : url,
      source: src,
      durationSec: dur || 30,
      isCustomUpload: isCustom,
      licenseLabel: 'Licensed / Original',
    });
    setCustomAudioRightsConfirmed(isCustom ? Boolean(track?.rightsConfirmed) : true);
    setAudioStartSec(0);
    setShowAudioPicker(false);
    onShowToast?.(`Music added: ${track.title}`);
  };

  const handleTogglePreview = () => {
    if (!photos.length) return;
    if (isPreviewPlaying) {
      stopPreviewPlayback();
      return;
    }

    const startOffset = previewTimeSec >= durationSec - 0.2 ? 0 : previewTimeSec;
    setPreviewTimeSec(startOffset);
    setIsPreviewPlaying(true);

    const audio = previewAudioRef.current;
    if (audio && selectedAudio && selectedAudio.source.type !== 'none') {
      const trackDur = selectedAudio.durationSec || audio.duration || 0;
      const targetAudioTime =
        trackDur > 0 ? (audioStartSec + startOffset) % trackDur : audioStartSec + startOffset;
      try {
        audio.currentTime = Math.max(0, targetAudioTime);
        audio.volume = audioVolume;
        audio.play().catch(() => {});
      } catch {}
    }

    const startedAt = performance.now() - startOffset * 1000;
    previewTimerRef.current = window.setInterval(() => {
      const elapsed = (performance.now() - startedAt) / 1000;
      if (elapsed >= durationSec) {
        stopPreviewPlayback();
        setPreviewTimeSec(0);
        return;
      }
      setPreviewTimeSec(elapsed);
    }, 33);
  };

  const needsRightsConfirmation =
    Boolean(selectedAudio?.isCustomUpload || selectedAudio?.source.type === 'file') &&
    !customAudioRightsConfirmed;

  const handleRenderVideo = async () => {
    if (!photos.length) {
      setRenderError('Please upload at least 1 photo first.');
      setActiveTab('photos');
      return;
    }
    if (needsRightsConfirmation) {
      setRenderError(AUDIO_RIGHTS_CONFIRMATION_TEXT);
      setActiveTab('audio');
      return;
    }
    stopPreviewPlayback();
    clearRenderedOutput();
    setIsRendering(true);
    setRenderPercent(2);
    setRenderStatus('Starting renderer...');

    const abortController = new AbortController();
    renderAbortRef.current = abortController;

    try {
      const result = await renderPhotoReelVideo({
        photos: photos.map((p) => p.img),
        audioSource: selectedAudio?.source || { type: 'none' },
        audioStartSec,
        durationSec,
        width: 720,
        height: 1280,
        fps: 30,
        transition,
        fitMode,
        audioVolume,
        allowSilentFallbackOnCors: true,
        signal: abortController.signal,
        onProgress: (pct, status) => {
          setRenderPercent(pct);
          setRenderStatus(status);
        },
      });

      const outUrl = URL.createObjectURL(result.blob);
      setRenderedResult(result);
      setRenderedPreviewUrl(outUrl);
      if (result.audioWarning) {
        onShowToast?.(result.audioWarning);
      } else {
        onShowToast?.(`Reel video ready (${result.ext.toUpperCase()}, ${formatBytes(result.blob.size)})!`);
      }
    } catch (err: any) {
      const msg = err?.message || 'Failed to render Reel video.';
      setRenderError(msg);
      if (!msg.toLowerCase().includes('cancelled')) {
        onShowToast?.(msg);
      }
    } finally {
      setIsRendering(false);
      renderAbortRef.current = null;
    }
  };

  const handleCancelRender = () => {
    renderAbortRef.current?.abort();
  };

  const handleDownloadRendered = () => {
    if (!renderedResult || !renderedPreviewUrl) return;
    const a = document.createElement('a');
    a.href = renderedPreviewUrl;
    a.download = `jhalak-photo-reel-${Date.now()}.${renderedResult.ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handlePublishReel = async () => {
    if (!renderedResult || isPublishing) return;
    if (needsRightsConfirmation) {
      setRenderError(`Please check: "${AUDIO_RIGHTS_CONFIRMATION_TEXT}" before publishing.`);
      return;
    }
    setIsPublishing(true);
    setRenderError(null);
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    try {
      const postId = `reel-photo-${Date.now()}`;

      // Build real JPEG cover thumbnail from first uploaded photo (no AI image)
      let thumbnailUrl = '';
      if (photos[0]?.img) {
        const thumbBlob = await createCoverThumbnailBlob(photos[0].img, 540, 960, fitMode);
        if (thumbBlob) {
          const thumbRes = await uploadMediaToSupabaseStorage(
            thumbBlob,
            'thumbnails',
            undefined,
            `${postId}-thumb`,
            controller.signal
          );
          if (thumbRes.url) {
            thumbnailUrl = thumbRes.url;
          }
        }
      }

      const finalCaption =
        caption.trim() ||
        (selectedAudio?.title
          ? `${selectedAudio.title} ✨ #JhalakReels`
          : 'Photo Reel ✨ #JhalakReels');

      const hashTags = Array.from(
        new Set(
          (finalCaption.match(/#[a-zA-Z0-9_]+/g) || ['#JhalakReels', '#PhotoReel']).map((t) =>
            t.replace(/^#/, '')
          )
        )
      );

      const newPost: Post = {
        id: postId,
        userId: currentUser.id,
        authorId: currentUser.id,
        creatorId: currentUser.id,
        userEmail: currentUser.email || '',
        username: currentUser.username,
        userAvatar: currentUser.avatar,
        isVerified: currentUser.isVerified,
        privacy,
        isPrivate: privacy === 'private',
        mediaType: 'video',
        mediaUrl: '',
        downloadURL: '',
        thumbnailUrl,
        caption: finalCaption,
        tags: hashTags,
        category,
        likesCount: 0,
        commentsCount: 0,
        isLiked: false,
        isSaved: false,
        comments: [],
        viewsCount: 0,
        audioTitle: selectedAudio?.title || `Original Audio - ${currentUser.username}`,
        audioArtist: selectedAudio?.artist || currentUser.name,
        audioUrl: selectedAudio?.remoteUrl,
        audioCover: selectedAudio?.coverUrl,
        timestamp: 'Just now',
        createdAt: Date.now(),
        createdAtIso: new Date().toISOString(),
        isUserCreated: true,
      };

      const uploadRes = await runStepByStepMediaUpload({
        post: newPost,
        file: renderedResult.blob,
        isVideo: true,
        knownDurationSec: renderedResult.durationSec,
        uploadFolder: 'reels',
        signal: controller.signal,
        onProgress: (p) => setUploadProgress(p),
      });

      if (uploadRes.cancelled) {
        onShowToast?.('Publish cancelled.');
        return;
      }

      if (!uploadRes.success) {
        setRenderError(uploadRes.error || 'Failed to upload Reel to Supabase Storage.');
        onShowToast?.(uploadRes.error || 'Upload failed.');
        return;
      }

      const publishedPost: Post = {
        ...newPost,
        mediaUrl: uploadRes.mediaUrl,
        downloadURL: uploadRes.downloadURL,
      };

      const publishedReel: Reel = {
        id: postId,
        userId: currentUser.id,
        authorId: currentUser.id,
        creatorId: currentUser.id,
        userEmail: currentUser.email || '',
        privacy,
        isPrivate: privacy === 'private',
        username: currentUser.username,
        userAvatar: currentUser.avatar,
        isVerified: currentUser.isVerified,
        videoUrl: uploadRes.mediaUrl,
        downloadURL: uploadRes.downloadURL,
        thumbnailUrl,
        caption: finalCaption,
        category,
        audioTitle: newPost.audioTitle || `Original Audio - ${currentUser.username}`,
        audioArtist: newPost.audioArtist,
        audioUrl: newPost.audioUrl,
        audioCover: newPost.audioCover,
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        isLiked: false,
        isSaved: false,
        comments: [],
        tags: hashTags,
        timestamp: 'Just now',
        viewsCount: 0,
        createdAt: publishedPost.createdAt,
        createdAtIso: publishedPost.createdAtIso,
        isUserCreated: true,
      };

      onPostCreated(publishedPost, publishedReel);
      onShowToast?.('Photo Reel published to Jhalak Reels! 🎉');
      onClose();
    } catch (err: any) {
      const msg = err?.message || 'Failed to publish Reel.';
      setRenderError(msg);
      onShowToast?.(msg);
    } finally {
      setIsPublishing(false);
      setUploadProgress(null);
      uploadAbortRef.current = null;
    }
  };

  const maxTrimStart = selectedAudio?.durationSec
    ? Math.max(0, Math.floor(selectedAudio.durationSec - 1))
    : 0;
  const perPhotoSec = photos.length > 0 ? durationSec / photos.length : durationSec;

  return (
    <div
      id="photo-to-reel-modal"
      className="fixed inset-0 z-[70] bg-black/90 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
    >
      <audio ref={previewAudioRef} className="hidden" />
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handlePhotoFilesSelected}
      />
      <input
        ref={audioInputRef}
        type="file"
        accept=".mp3,.wav,.m4a,.ogg,audio/mpeg,audio/wav,audio/mp4,audio/x-m4a,audio/ogg"
        className="hidden"
        onChange={handleAudioFileSelected}
      />

      {isPublishing && uploadProgress && (
        <StepUploadProgressOverlay
          progress={uploadProgress}
          isVideo={true}
          onCancel={() => uploadAbortRef.current?.abort()}
        />
      )}

      <div className="w-full max-w-5xl max-h-[94dvh] bg-neutral-950 border border-neutral-800 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-white">
        {/* Top Bar */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-neutral-800 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 to-amber-500 flex items-center justify-center shadow-lg">
              <Film className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold leading-tight">
                Photo + Audio to Reel
              </h2>
              <p className="text-[11px] text-neutral-400">
                Upload your photos & music → export real 9:16 video
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopPreviewPlayback();
              renderAbortRef.current?.abort();
              onClose();
            }}
            className="p-2 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Main Content Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          {/* Left: 9:16 Live Preview / Exported Video */}
          <div className="lg:col-span-5 p-4 sm:p-5 bg-neutral-950 flex flex-col items-center justify-center border-b lg:border-b-0 lg:border-r border-neutral-800 gap-3">
            <div className="relative w-full max-w-[270px] sm:max-w-[300px] aspect-[9/16] rounded-2xl overflow-hidden bg-neutral-900 border border-neutral-800 shadow-2xl">
              {renderedPreviewUrl ? (
                <video
                  src={renderedPreviewUrl}
                  controls
                  playsInline
                  className="w-full h-full object-contain bg-black"
                />
              ) : (
                <>
                  <canvas
                    ref={previewCanvasRef}
                    width={PREVIEW_W}
                    height={PREVIEW_H}
                    className="w-full h-full object-cover"
                  />
                  {photos.length === 0 && (
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-neutral-900/90 hover:bg-neutral-900 transition cursor-pointer"
                    >
                      <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
                        <ImagePlus className="w-7 h-7" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-white">Select Photos</p>
                        <p className="text-xs text-neutral-400 mt-1">
                          Pick 1 to {MAX_PHOTOS} images from your device
                        </p>
                      </div>
                    </button>
                  )}

                  {photos.length > 0 && (
                    <>
                      <div className="absolute top-3 left-3 right-3 flex items-center justify-between text-[11px] font-semibold">
                        <span className="px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-sm border border-white/10">
                          {formatTimeMMSS(previewTimeSec)} / {formatTimeMMSS(durationSec)}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-sm border border-white/10">
                          {photos.length} {photos.length === 1 ? 'photo' : 'photos'}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={handleTogglePreview}
                        className="absolute inset-0 flex items-center justify-center group cursor-pointer"
                        aria-label={isPreviewPlaying ? 'Pause preview' : 'Play preview'}
                      >
                        <span
                          className={`w-14 h-14 rounded-full bg-black/60 backdrop-blur-sm border border-white/20 flex items-center justify-center transition ${
                            isPreviewPlaying ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
                          }`}
                        >
                          {isPreviewPlaying ? (
                            <Pause className="w-6 h-6 text-white" />
                          ) : (
                            <Play className="w-6 h-6 text-white ml-0.5" />
                          )}
                        </span>
                      </button>

                      {selectedAudio && (
                        <div className="absolute bottom-3 left-3 right-3 px-2.5 py-1.5 rounded-xl bg-black/65 backdrop-blur-sm border border-white/10 flex items-center gap-2 text-[11px]">
                          <Music className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                          <span className="truncate font-medium">{selectedAudio.title}</span>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </div>

            {renderedResult ? (
              <div className="flex flex-wrap items-center justify-center gap-2 text-[11px]">
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">
                  {renderedResult.ext.toUpperCase()} • {formatBytes(renderedResult.blob.size)} • {renderedResult.durationSec}s
                </span>
                <button
                  type="button"
                  onClick={clearRenderedOutput}
                  className="px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Re-edit</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadRendered}
                  className="px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>Save</span>
                </button>
              </div>
            ) : (
              photos.length > 0 && (
                <div className="w-full max-w-[300px] flex items-center gap-2 text-[11px] text-neutral-400">
                  <button
                    type="button"
                    onClick={handleTogglePreview}
                    className="px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white flex items-center gap-1 cursor-pointer"
                  >
                    {isPreviewPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    <span>{isPreviewPlaying ? 'Pause' : 'Preview'}</span>
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={durationSec}
                    step={0.1}
                    value={previewTimeSec}
                    onChange={(e) => {
                      stopPreviewPlayback();
                      setPreviewTimeSec(Number(e.target.value));
                    }}
                    className="flex-1 accent-rose-500"
                  />
                </div>
              )
            )}
          </div>

          {/* Right: Step Tabs & Controls */}
          <div className="lg:col-span-7 flex flex-col min-h-0">
            <div className="flex border-b border-neutral-800 px-4 pt-3 gap-2 flex-shrink-0">
              {(
                [
                  { id: 'photos', label: `1. Photos (${photos.length})` },
                  { id: 'audio', label: selectedAudio ? '2. Audio ✓' : '2. Audio' },
                  { id: 'publish', label: '3. Export & Publish' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
                    activeTab === tab.id
                      ? 'border-rose-500 text-white'
                      : 'border-transparent text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex-1 p-4 sm:p-5 space-y-4 overflow-y-auto">
              {renderError && (
                <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
                  <span>{renderError}</span>
                </div>
              )}

              {renderedResult?.audioWarning && (
                <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-500/40 text-amber-200 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                  <span>{renderedResult.audioWarning}</span>
                </div>
              )}

              {/* TAB 1: PHOTOS */}
              {activeTab === 'photos' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold">Upload Photos</h3>
                      <p className="text-xs text-neutral-400">
                        {photos.length > 0
                          ? `Each photo plays for ${perPhotoSec.toFixed(1)}s`
                          : 'Select 1 or more images (JPG, PNG, WebP)'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <ImagePlus className="w-4 h-4" />
                      <span>Add Photos</span>
                    </button>
                  </div>

                  {photos.length > 0 && (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                      {photos.map((item, idx) => (
                        <div
                          key={item.id}
                          className="relative aspect-[3/4] rounded-xl overflow-hidden bg-neutral-900 border border-neutral-800 group"
                        >
                          <img
                            src={item.objectUrl}
                            alt={`Slide ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute top-1.5 left-1.5 w-5 h-5 rounded-md bg-black/75 text-[10px] font-bold flex items-center justify-center">
                            {idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(item.id)}
                            className="absolute top-1.5 right-1.5 p-1 rounded-md bg-black/75 hover:bg-rose-600 text-white cursor-pointer"
                            aria-label="Remove photo"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                          <div className="absolute bottom-1.5 inset-x-1.5 flex items-center justify-between gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMovePhoto(idx, -1)}
                              className="p-1 rounded bg-black/75 disabled:opacity-30 hover:bg-black text-white cursor-pointer"
                              aria-label="Move left"
                            >
                              <ChevronLeft className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === photos.length - 1}
                              onClick={() => handleMovePhoto(idx, 1)}
                              className="p-1 rounded bg-black/75 disabled:opacity-30 hover:bg-black text-white cursor-pointer"
                              aria-label="Move right"
                            >
                              <ChevronRight className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-neutral-800">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-neutral-300">Transition</label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['fade', 'zoom', 'slide'] as ReelTransitionType[]).map((tr) => (
                          <button
                            key={tr}
                            type="button"
                            onClick={() => {
                              clearRenderedOutput();
                              setTransition(tr);
                            }}
                            className={`py-2 rounded-lg text-xs font-semibold capitalize border transition cursor-pointer ${
                              transition === tr
                                ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                                : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                            }`}
                          >
                            {tr}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-neutral-300">Frame Fit</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            clearRenderedOutput();
                            setFitMode('contain');
                          }}
                          className={`py-2 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                            fitMode === 'contain'
                              ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                              : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                          }`}
                        >
                          Fit + Blur
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            clearRenderedOutput();
                            setFitMode('cover');
                          }}
                          className={`py-2 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                            fitMode === 'cover'
                              ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                              : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                          }`}
                        >
                          Full Fill
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: AUDIO */}
              {activeTab === 'audio' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => audioInputRef.current?.click()}
                      className="p-3.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 flex items-center gap-3 text-left transition cursor-pointer"
                    >
                      <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center flex-shrink-0">
                        <Upload className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-white">My Audio / Upload File</div>
                        <div className="text-[11px] text-neutral-400">MP3, WAV, M4A, OGG • Max 25 MB</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowAudioPicker((v) => !v)}
                      className="p-3.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 flex items-center gap-3 text-left transition cursor-pointer"
                    >
                      <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center flex-shrink-0">
                        <ShieldCheck className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-white">Verified Audio Library</div>
                        <div className="text-[11px] text-neutral-400">
                          {showAudioPicker ? 'Hide audio picker' : 'Supabase Storage & My Audio'}
                        </div>
                      </div>
                    </button>
                  </div>

                  <p
                    id="photo-reel-audio-policy-note"
                    className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-950/30 border border-amber-500/30 text-[11px] leading-snug text-amber-200"
                  >
                    <AlertCircle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
                    <span>{AUDIO_UPLOAD_POLICY_NOTE}</span>
                  </p>

                  {selectedAudio && (
                    <div className="space-y-2">
                      <div className="p-3 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center flex-shrink-0">
                            <Music className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-xs font-bold truncate max-w-[180px]">{selectedAudio.title}</p>
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px] font-bold">
                                <ShieldCheck className="w-2.5 h-2.5" />
                                Licensed / Original
                              </span>
                            </div>
                            <p className="text-[11px] text-neutral-400 truncate">
                              {selectedAudio.artist}
                              {selectedAudio.durationSec > 0
                                ? ` • ${formatTimeMMSS(selectedAudio.durationSec)}`
                                : ''}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            clearRenderedOutput();
                            setSelectedAudio(null);
                            setCustomAudioRightsConfirmed(false);
                            setAudioStartSec(0);
                          }}
                          className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-rose-400 cursor-pointer"
                          aria-label="Remove audio"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {selectedAudio.isCustomUpload && (
                        <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-950/30 border border-amber-500/40 text-xs text-amber-100 cursor-pointer select-none">
                          <input
                            id="photo-reel-audio-rights-checkbox"
                            type="checkbox"
                            checked={customAudioRightsConfirmed}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setCustomAudioRightsConfirmed(checked);
                              setRenderError(null);
                              if (checked && selectedAudio.source.type === 'file') {
                                const file = selectedAudio.source.file;
                                addSessionAudioTrack({
                                  id: selectedAudio.id || `upload-${Date.now()}`,
                                  title: selectedAudio.title,
                                  artist: 'My Upload (This Session)',
                                  language: 'Original',
                                  category: 'Original',
                                  duration:
                                    selectedAudio.durationSec > 0
                                      ? formatAudioDuration(selectedAudio.durationSec)
                                      : 'Custom',
                                  durationSeconds: selectedAudio.durationSec || 30,
                                  previewUrl: URL.createObjectURL(file),
                                  coverUrl: SAMPLE_COVER_ASSETS.hindiRomantic,
                                  source: 'User Upload',
                                  licenseLabel: 'Licensed / Original',
                                  isRoyaltyFree: true,
                                  isCustomUpload: true,
                                  rightsConfirmed: true,
                                  file,
                                  tags: ['my audio', 'original', 'licensed'],
                                });
                              }
                            }}
                            className="mt-0.5 w-4 h-4 accent-emerald-500 rounded flex-shrink-0 cursor-pointer"
                          />
                          <span className="leading-snug font-medium">
                            {AUDIO_RIGHTS_CONFIRMATION_TEXT}
                          </span>
                        </label>
                      )}
                    </div>
                  )}

                  {showAudioPicker && (
                    <div className="max-h-[340px] overflow-y-auto rounded-2xl">
                      <ReelsAudioSelector
                        isInline
                        selectedTrackId={selectedAudio?.id || null}
                        currentTrackTitle={selectedAudio?.title}
                        onSelectTrack={handleSelectCatalogTrack}
                      />
                    </div>
                  )}

                  {/* Duration & Trim Controls */}
                  <div className="space-y-3 pt-2 border-t border-neutral-800">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-neutral-300">Reel Duration</label>
                      <div className="grid grid-cols-5 gap-1.5">
                        {DURATION_PRESETS.map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => {
                              clearRenderedOutput();
                              setDurationSec(sec);
                              setPreviewTimeSec(0);
                            }}
                            className={`py-2 rounded-lg text-xs font-bold border transition cursor-pointer ${
                              durationSec === sec
                                ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                                : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
                            }`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    </div>

                    {selectedAudio && (
                      <>
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-neutral-300 flex items-center gap-1.5">
                              <Scissors className="w-3.5 h-3.5 text-amber-400" />
                              Music Start Time
                            </span>
                            <span className="font-mono text-amber-300">
                              {formatTimeMMSS(audioStartSec)}
                              {selectedAudio.durationSec > 0
                                ? ` / ${formatTimeMMSS(selectedAudio.durationSec)}`
                                : ''}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={maxTrimStart || 60}
                            step={0.5}
                            value={audioStartSec}
                            onChange={(e) => {
                              clearRenderedOutput();
                              setAudioStartSec(Number(e.target.value));
                            }}
                            className="w-full accent-amber-500"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-neutral-300 flex items-center gap-1.5">
                              <Volume2 className="w-3.5 h-3.5 text-sky-400" />
                              Music Volume
                            </span>
                            <span className="font-mono text-sky-300">
                              {Math.round(audioVolume * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={audioVolume}
                            onChange={(e) => {
                              clearRenderedOutput();
                              setAudioVolume(Number(e.target.value));
                            }}
                            className="w-full accent-sky-500"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: EXPORT & PUBLISH */}
              {activeTab === 'publish' && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-neutral-300">Caption</label>
                    <textarea
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                      rows={3}
                      placeholder="Write a caption & #hashtags for your Reel..."
                      className="w-full rounded-xl bg-neutral-900 border border-neutral-800 focus:border-rose-500 focus:outline-hidden px-3 py-2.5 text-xs text-white placeholder:text-neutral-500 resize-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-neutral-300">Category</label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as ContentCategory)}
                        className="w-full rounded-xl bg-neutral-900 border border-neutral-800 px-3 py-2 text-xs text-white focus:border-rose-500 focus:outline-hidden"
                      >
                        {CREATOR_NICHES.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-neutral-300">Visibility</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPrivacy('public')}
                          className={`py-2 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer ${
                            privacy === 'public'
                              ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300'
                              : 'bg-neutral-900 border-neutral-800 text-neutral-400'
                          }`}
                        >
                          <Globe className="w-3.5 h-3.5" />
                          <span>Public</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrivacy('private')}
                          className={`py-2 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer ${
                            privacy === 'private'
                              ? 'bg-amber-500/15 border-amber-500 text-amber-300'
                              : 'bg-neutral-900 border-neutral-800 text-neutral-400'
                          }`}
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>Private</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Render Summary */}
                  <div className="p-3 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-neutral-300 space-y-1">
                    <div className="flex justify-between">
                      <span className="text-neutral-400">Photos</span>
                      <span className="font-semibold">{photos.length} ({perPhotoSec.toFixed(1)}s each)</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-400">Music</span>
                      <span className="font-semibold truncate max-w-[200px]">
                        {selectedAudio ? `${selectedAudio.title} (from ${formatTimeMMSS(audioStartSec)})` : 'Silent'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-400">Output</span>
                      <span className="font-semibold">720×1280 (9:16) • {durationSec}s • {transition}</span>
                    </div>
                  </div>

                  {/* Render Progress Bar */}
                  {isRendering && (
                    <div className="p-3.5 rounded-xl bg-neutral-900 border border-rose-500/40 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 font-semibold text-white">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-400" />
                          {renderStatus}
                        </span>
                        <span className="font-mono font-bold text-rose-300">{renderPercent}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-neutral-800 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-rose-500 to-amber-500 transition-all duration-150"
                          style={{ width: `${renderPercent}%` }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleCancelRender}
                        className="text-[11px] text-neutral-400 hover:text-rose-400 cursor-pointer"
                      >
                        Cancel rendering
                      </button>
                    </div>
                  )}

                  {selectedAudio?.isCustomUpload && !customAudioRightsConfirmed && (
                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-950/35 border border-amber-500/50 text-xs text-amber-100 cursor-pointer select-none">
                      <input
                        id="photo-reel-publish-rights-checkbox"
                        type="checkbox"
                        checked={customAudioRightsConfirmed}
                        onChange={(e) => {
                          setCustomAudioRightsConfirmed(e.target.checked);
                          setRenderError(null);
                        }}
                        className="mt-0.5 w-4 h-4 accent-emerald-500 rounded flex-shrink-0 cursor-pointer"
                      />
                      <span className="leading-snug font-medium">
                        {AUDIO_RIGHTS_CONFIRMATION_TEXT}
                      </span>
                    </label>
                  )}

                  {/* Action Buttons */}
                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    {!renderedResult ? (
                      <button
                        type="button"
                        onClick={handleRenderVideo}
                        disabled={isRendering || photos.length === 0 || needsRightsConfirmation}
                        className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-500 hover:to-amber-500 disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition cursor-pointer"
                      >
                        {isRendering ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Rendering Video ({renderPercent}%)...</span>
                          </>
                        ) : (
                          <>
                            <Film className="w-4 h-4" />
                            <span>Render Video ({durationSec}s)</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={handlePublishReel}
                          disabled={isPublishing || needsRightsConfirmation}
                          className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition cursor-pointer"
                        >
                          <Send className="w-4 h-4" />
                          <span>Publish to Jhalak Reels</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadRendered}
                          className="py-3 px-4 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-white font-semibold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                          <span>Download</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
