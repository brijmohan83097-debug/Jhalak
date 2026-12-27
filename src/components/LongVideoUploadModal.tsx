import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Upload,
  Film,
  Image as ImageIcon,
  AlertCircle,
  RotateCcw,
  CheckCircle2,
  Loader2,
  Ban,
  Clock,
} from 'lucide-react';
import { ContentCategory, Post, User } from '../types';
import {
  MAX_LONG_VIDEO_UPLOAD_SIZE_BYTES,
  MAX_LONG_VIDEO_UPLOAD_SIZE_MB,
  formatBytes,
  formatVideoDurationBadge,
} from '../utils/videoCompressor';
import {
  runStepByStepMediaUpload,
  StepUploadProgress,
  isSupportedVideoFile,
  isSupportedImageFile,
} from '../utils/mediaUploadHelper';
import { uploadMediaToSupabaseStorage } from '../services/supabaseService';
import { pauseAllMedia } from '../utils/mediaCoordinator';

interface LongVideoUploadModalProps {
  isOpen: boolean;
  currentUser: User;
  onClose: () => void;
  onPostCreated: (newPost: Post) => void;
  onShowToast?: (message: string) => void;
}

type LongVideoCategoryOption = {
  id: 'Hindi' | 'Bhojpuri' | 'Vlog' | 'Music';
  label: string;
  contentCategory: ContentCategory;
  language: string;
};

const LONG_VIDEO_CATEGORIES: LongVideoCategoryOption[] = [
  { id: 'Hindi', label: 'Hindi', contentCategory: 'Lifestyle', language: 'Hindi' },
  { id: 'Bhojpuri', label: 'Bhojpuri', contentCategory: 'Dance', language: 'Bhojpuri' },
  { id: 'Vlog', label: 'Vlog', contentCategory: 'Vlogging', language: 'Hindi' },
  { id: 'Music', label: 'Music', contentCategory: 'Music', language: 'Hindi' },
];

export const LongVideoUploadModal: React.FC<LongVideoUploadModalProps> = ({
  isOpen,
  currentUser,
  onClose,
  onPostCreated,
  onShowToast,
}) => {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [durationSeconds, setDurationSeconds] = useState<number>(0);
  const [thumbnailFile, setThumbnailFile] = useState<File | Blob | null>(null);
  const [thumbnailPreviewUrl, setThumbnailPreviewUrl] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<LongVideoCategoryOption['id']>('Hindi');
  const [premiereEnabled, setPremiereEnabled] = useState(false);
  const [premiereDateTime, setPremiereDateTime] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<StepUploadProgress | null>(null);
  const [uploadFailed, setUploadFailed] = useState(false);

  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const thumbInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (isOpen) {
      pauseAllMedia();
    } else {
      abortControllerRef.current?.abort();
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
      if (thumbnailPreviewUrl && thumbnailPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(thumbnailPreviewUrl);
      }
    };
  }, [videoPreviewUrl, thumbnailPreviewUrl]);

  if (!isOpen) return null;

  const extractAutoPosterAndDuration = (file: File, previewUrl: string) => {
    const tempVideo = document.createElement('video');
    tempVideo.preload = 'metadata';
    tempVideo.muted = true;
    tempVideo.playsInline = true;
    tempVideo.src = previewUrl;

    tempVideo.onloadedmetadata = () => {
      if (Number.isFinite(tempVideo.duration) && tempVideo.duration > 0) {
        setDurationSeconds(Math.round(tempVideo.duration));
      }
      // Seek slightly in for a crisp non-black poster frame
      try {
        tempVideo.currentTime = Math.min(1.5, (tempVideo.duration || 2) * 0.15);
      } catch {}
    };

    tempVideo.onseeked = () => {
      if (thumbnailFile) return; // Don't overwrite custom poster
      try {
        const w = tempVideo.videoWidth || 1280;
        const h = tempVideo.videoHeight || 720;
        const scale = Math.min(1, 960 / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(2, Math.round(w * scale));
        canvas.height = Math.max(2, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(tempVideo, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(
            (blob) => {
              if (blob) {
                setThumbnailFile((prev) => prev || blob);
                setThumbnailPreviewUrl((prev) => prev || URL.createObjectURL(blob));
              }
            },
            'image/jpeg',
            0.84
          );
        }
      } catch {}
    };
  };

  const handleVideoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);
    setUploadFailed(false);

    if (!isSupportedVideoFile(file)) {
      setErrorMessage('Invalid format. Please choose an MP4, MOV, or WebM video file.');
      return;
    }

    if (file.size > MAX_LONG_VIDEO_UPLOAD_SIZE_BYTES) {
      setErrorMessage(
        `File size (${formatBytes(file.size)}) exceeds the ${MAX_LONG_VIDEO_UPLOAD_SIZE_MB} MB limit. Please compress or choose a smaller video.`
      );
      return;
    }

    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    if (thumbnailPreviewUrl && thumbnailPreviewUrl.startsWith('blob:') && !thumbnailFile) {
      URL.revokeObjectURL(thumbnailPreviewUrl);
    }

    const nextUrl = URL.createObjectURL(file);
    setVideoFile(file);
    setVideoPreviewUrl(nextUrl);
    setDurationSeconds(0);
    setThumbnailFile(null);
    setThumbnailPreviewUrl(null);

    if (!title.trim()) {
      const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (cleanName) setTitle(cleanName.slice(0, 100));
    }

    extractAutoPosterAndDuration(file, nextUrl);
  };

  const handleThumbnailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isSupportedImageFile(file)) {
      setErrorMessage('Invalid thumbnail image. Please upload a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMessage('Thumbnail image must be smaller than 10 MB.');
      return;
    }
    setErrorMessage(null);
    if (thumbnailPreviewUrl && thumbnailPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(thumbnailPreviewUrl);
    }
    setThumbnailFile(file);
    setThumbnailPreviewUrl(URL.createObjectURL(file));
  };

  const handleCancelUpload = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsUploading(false);
    setUploadFailed(true);
    setErrorMessage('Upload cancelled. You can tap Retry to upload again.');
  };

  const startUpload = async () => {
    if (!videoFile) {
      setErrorMessage('Please select a video file (MP4, MOV, or WebM).');
      return;
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErrorMessage('Please enter a video title.');
      return;
    }
    if (videoFile.size > MAX_LONG_VIDEO_UPLOAD_SIZE_BYTES) {
      setErrorMessage(
        `File size (${formatBytes(videoFile.size)}) exceeds the ${MAX_LONG_VIDEO_UPLOAD_SIZE_MB} MB limit.`
      );
      return;
    }

    setErrorMessage(null);
    setUploadFailed(false);
    setIsUploading(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const now = Date.now();
    const postId = `post-long-${now}`;
    const catOption =
      LONG_VIDEO_CATEGORIES.find((c) => c.id === selectedCategory) || LONG_VIDEO_CATEGORIES[0];

    try {
      // 1. Upload poster thumbnail first (optional / auto-generated)
      let uploadedThumbUrl = '';
      if (thumbnailFile) {
        setUploadProgress({
          step: 'processing',
          percent: 4,
          statusText: 'Uploading thumbnail poster...',
          subText: 'Preparing 16:9 cover image',
          elapsedSec: 0,
          remainingSec: null,
        });
        const thumbRes = await uploadMediaToSupabaseStorage(
          thumbnailFile,
          'thumbnails',
          undefined,
          `thumb-${postId}`,
          controller.signal
        );
        if (controller.signal.aborted) {
          setIsUploading(false);
          setUploadFailed(true);
          setErrorMessage('Upload cancelled.');
          return;
        }
        if (thumbRes.url) {
          uploadedThumbUrl = thumbRes.url;
        }
      }

      const cleanDesc = description.trim();
      const draftPost: Post = {
        id: postId,
        userId: currentUser.id,
        authorId: currentUser.id,
        creatorId: currentUser.id,
        userEmail: currentUser.email || '',
        username: currentUser.username,
        userAvatar: currentUser.avatar,
        isVerified: currentUser.isVerified,
        mediaType: 'video',
        mediaUrl: '',
        downloadURL: '',
        thumbnailUrl: uploadedThumbUrl,
        caption: cleanDesc ? `${cleanTitle}\n\n${cleanDesc}` : cleanTitle,
        title: cleanTitle,
        description: cleanDesc || undefined,
        durationSeconds: durationSeconds > 0 ? durationSeconds : undefined,
        videoType: 'long',
        premiereAt: (() => {
          if (!premiereEnabled || !premiereDateTime) return undefined;
          const ms = new Date(premiereDateTime).getTime();
          return Number.isFinite(ms) && ms > Date.now() ? ms : undefined;
        })(),
        tags: [selectedCategory.toLowerCase()],
        category: catOption.contentCategory,
        language: catOption.language,
        likesCount: 0,
        isLiked: false,
        isSaved: false,
        comments: [],
        commentsCount: 0,
        viewsCount: 0,
        timestamp: 'Just now',
        createdAt: now,
        createdAtIso: new Date(now).toISOString(),
        isUserCreated: true,
      };

      // 2. Upload full-length video with NO 60s cap & real 0–100% XHR progress
      const result = await runStepByStepMediaUpload({
        post: draftPost,
        file: videoFile,
        isVideo: true,
        videoType: 'long',
        uploadFolder: 'videos',
        maxFileSizeBytes: MAX_LONG_VIDEO_UPLOAD_SIZE_BYTES,
        knownDurationSec: durationSeconds > 0 ? durationSeconds : undefined,
        onProgress: (p) => setUploadProgress(p),
        signal: controller.signal,
      });

      if (result.cancelled) {
        setIsUploading(false);
        setUploadFailed(true);
        setErrorMessage('Upload cancelled. Tap Retry to resume.');
        return;
      }

      if (!result.success) {
        setIsUploading(false);
        setUploadFailed(true);
        setErrorMessage(result.error || 'Video upload failed. Please try again.');
        return;
      }

      const finalPost: Post = {
        ...draftPost,
        mediaUrl: result.mediaUrl,
        downloadURL: result.downloadURL || result.mediaUrl,
        thumbnailUrl: uploadedThumbUrl,
      };

      setIsUploading(false);
      onPostCreated(finalPost);
      onShowToast?.('Long video uploaded successfully!');
      handleResetAndClose();
    } catch (err: any) {
      setIsUploading(false);
      setUploadFailed(true);
      setErrorMessage(err?.message || 'Unexpected error during upload. Please retry.');
    } finally {
      abortControllerRef.current = null;
    }
  };

  const handleResetAndClose = () => {
    if (isUploading) {
      handleCancelUpload();
      return;
    }
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    if (thumbnailPreviewUrl && thumbnailPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(thumbnailPreviewUrl);
    }
    setVideoFile(null);
    setVideoPreviewUrl(null);
    setDurationSeconds(0);
    setThumbnailFile(null);
    setThumbnailPreviewUrl(null);
    setTitle('');
    setDescription('');
    setErrorMessage(null);
    setUploadProgress(null);
    setUploadFailed(false);
    onClose();
  };

  return (
    <div
      id="long-video-upload-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-150"
    >
      <div className="w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-xl bg-white dark:bg-neutral-950 sm:rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-sky-600 via-indigo-600 to-blue-500 text-white flex items-center justify-center shadow-sm">
              <Film className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-neutral-900 dark:text-white leading-tight">
                Upload Long Video
              </h2>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                MP4, MOV, WebM • Full length • Max {MAX_LONG_VIDEO_UPLOAD_SIZE_MB} MB
              </p>
            </div>
          </div>
          <button
            id="long-video-upload-close-btn"
            type="button"
            onClick={handleResetAndClose}
            aria-label="Close long video uploader"
            className="p-1.5 rounded-full text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Hidden Inputs */}
          <input
            ref={videoInputRef}
            id="long-video-file-input"
            type="file"
            accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
            className="hidden"
            onChange={handleVideoFileChange}
            disabled={isUploading}
          />
          <input
            ref={thumbInputRef}
            id="long-video-thumb-input"
            type="file"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            className="hidden"
            onChange={handleThumbnailChange}
            disabled={isUploading}
          />

          {/* Video File Picker / Preview */}
          {!videoFile ? (
            <button
              id="long-video-select-btn"
              type="button"
              onClick={() => videoInputRef.current?.click()}
              className="w-full aspect-video rounded-2xl border-2 border-dashed border-neutral-300 dark:border-neutral-700 hover:border-sky-500 dark:hover:border-sky-500 bg-neutral-50 dark:bg-neutral-900/70 flex flex-col items-center justify-center gap-2.5 p-6 text-center transition cursor-pointer group"
            >
              <div className="w-14 h-14 rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center group-hover:scale-105 transition">
                <Upload className="w-7 h-7" />
              </div>
              <div>
                <p className="text-sm font-bold text-neutral-900 dark:text-white">
                  Select Video File
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  MP4, MOV, or WebM • No short-duration cap • Up to {MAX_LONG_VIDEO_UPLOAD_SIZE_MB} MB
                </p>
              </div>
            </button>
          ) : (
            <div className="space-y-2">
              <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-black border border-neutral-200 dark:border-neutral-800">
                {thumbnailPreviewUrl ? (
                  <img
                    src={thumbnailPreviewUrl}
                    alt="Video poster preview"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <video
                    src={videoPreviewUrl || undefined}
                    preload="metadata"
                    muted
                    className="w-full h-full object-cover"
                  />
                )}
                {durationSeconds > 0 && (
                  <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/80 text-white text-[11px] font-bold font-mono tracking-tight">
                    {formatVideoDurationBadge(durationSeconds)}
                  </span>
                )}
                {!isUploading && (
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-black/70 hover:bg-black/90 text-white text-[11px] font-semibold border border-white/20 cursor-pointer transition"
                  >
                    Change Video
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400 px-0.5">
                <span className="truncate max-w-[68%] font-medium">{videoFile.name}</span>
                <span className="font-mono shrink-0">{formatBytes(videoFile.size)}</span>
              </div>
            </div>
          )}

          {/* Custom Thumbnail / Poster Upload */}
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-16 h-10 rounded-lg bg-neutral-200 dark:bg-neutral-800 overflow-hidden flex items-center justify-center shrink-0">
                {thumbnailPreviewUrl ? (
                  <img
                    src={thumbnailPreviewUrl}
                    alt="Thumbnail"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <ImageIcon className="w-4 h-4 text-neutral-500" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                  Thumbnail / Poster
                </p>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                  {thumbnailPreviewUrl ? 'Custom / auto-captured 16:9 poster' : 'Optional JPG, PNG, or WebP'}
                </p>
              </div>
            </div>
            <button
              id="long-video-upload-thumb-btn"
              type="button"
              disabled={isUploading}
              onClick={() => thumbInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-[11px] font-bold hover:opacity-90 disabled:opacity-50 transition shrink-0 cursor-pointer"
            >
              {thumbnailPreviewUrl ? 'Replace' : 'Upload'}
            </button>
          </div>

          {/* Title */}
          <div>
            <label
              htmlFor="long-video-title-input"
              className="block text-xs font-bold text-neutral-800 dark:text-neutral-200 mb-1.5"
            >
              Title <span className="text-rose-500">*</span>
            </label>
            <input
              id="long-video-title-input"
              type="text"
              maxLength={120}
              disabled={isUploading}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Write a clear, catchy video title..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-sm text-neutral-900 dark:text-white placeholder-neutral-400 focus:outline-hidden focus:border-sky-500 disabled:opacity-60"
            />
          </div>

          {/* Description */}
          <div>
            <label
              htmlFor="long-video-desc-input"
              className="block text-xs font-bold text-neutral-800 dark:text-neutral-200 mb-1.5"
            >
              Description
            </label>
            <textarea
              id="long-video-desc-input"
              rows={3}
              maxLength={2000}
              disabled={isUploading}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Tell viewers about your video..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-sm text-neutral-900 dark:text-white placeholder-neutral-400 focus:outline-hidden focus:border-sky-500 resize-none disabled:opacity-60"
            />
          </div>

          {/* Category Selector: Hindi / Bhojpuri / Vlog / Music */}
          <div>
            <span className="block text-xs font-bold text-neutral-800 dark:text-neutral-200 mb-1.5">
              Category
            </span>
            <div className="grid grid-cols-4 gap-2">
              {LONG_VIDEO_CATEGORIES.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    id={`long-video-cat-${cat.id.toLowerCase()}`}
                    type="button"
                    disabled={isUploading}
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`py-2 px-2 rounded-xl text-xs font-bold border transition cursor-pointer disabled:opacity-60 ${
                      active
                        ? 'bg-sky-600 text-white border-sky-500 shadow-sm'
                        : 'bg-neutral-50 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Premiere / Countdown Scheduling */}
          <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                    Premiere / Countdown
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                    Optional release badge on Long Video card
                  </p>
                </div>
              </div>
              <button
                id="long-video-premiere-toggle"
                type="button"
                disabled={isUploading}
                onClick={() => {
                  setPremiereEnabled((prev) => {
                    const next = !prev;
                    if (next && !premiereDateTime) {
                      const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
                      const pad = (n: number) => String(n).padStart(2, '0');
                      setPremiereDateTime(
                        `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
                          d.getHours()
                        )}:${pad(d.getMinutes())}`
                      );
                    }
                    return next;
                  });
                }}
                aria-pressed={premiereEnabled}
                className={`w-11 h-6 rounded-full transition p-0.5 cursor-pointer shrink-0 ${
                  premiereEnabled ? 'bg-amber-500' : 'bg-neutral-300 dark:bg-neutral-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    premiereEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
            {premiereEnabled && (
              <input
                id="long-video-premiere-datetime"
                type="datetime-local"
                disabled={isUploading}
                value={premiereDateTime}
                onChange={(e) => setPremiereDateTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 text-xs text-neutral-900 dark:text-white focus:outline-hidden focus:border-amber-500"
              />
            )}
          </div>

          {/* 0–100% Live Upload Progress Bar */}
          {isUploading && uploadProgress && (
            <div
              id="long-video-upload-progress"
              className="p-3.5 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60 space-y-2"
            >
              <div className="flex items-center justify-between text-xs font-bold text-sky-900 dark:text-sky-200">
                <span className="flex items-center gap-2 min-w-0">
                  {uploadProgress.percent >= 100 ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <Loader2 className="w-4 h-4 animate-spin text-sky-500 shrink-0" />
                  )}
                  <span className="truncate">{uploadProgress.statusText}</span>
                </span>
                <span className="font-mono shrink-0">{uploadProgress.percent}%</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-sky-200/70 dark:bg-sky-900/60 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-sky-500 to-indigo-500 transition-all duration-200 rounded-full"
                  style={{ width: `${Math.max(0, Math.min(100, uploadProgress.percent))}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-sky-700/80 dark:text-sky-300/80">
                <span className="truncate">{uploadProgress.subText}</span>
                {uploadProgress.remainingSec !== null && uploadProgress.percent < 100 && (
                  <span className="font-mono shrink-0">~{uploadProgress.remainingSec}s left</span>
                )}
              </div>
            </div>
          )}

          {/* Error / File-Size Limit Notice */}
          {errorMessage && (
            <div
              id="long-video-upload-error"
              className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMessage}</span>
            </div>
          )}
        </div>

        {/* Footer Actions: Cancel / Retry / Publish */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 flex items-center justify-end gap-2.5 pb-safe pb-4">
          {isUploading ? (
            <button
              id="long-video-cancel-upload-btn"
              type="button"
              onClick={handleCancelUpload}
              className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Ban className="w-4 h-4" />
              <span>Cancel Upload</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleResetAndClose}
                className="px-4 py-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                id="long-video-publish-btn"
                type="button"
                disabled={!videoFile || !title.trim()}
                onClick={startUpload}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:opacity-95 text-white text-xs font-bold shadow-md disabled:opacity-45 flex items-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
              >
                {uploadFailed ? (
                  <>
                    <RotateCcw className="w-4 h-4" />
                    <span>Retry Upload</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    <span>Publish Video</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
