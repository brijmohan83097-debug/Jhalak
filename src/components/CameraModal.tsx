import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  RefreshCw,
  Mic,
  MicOff,
  Sparkles,
  Check,
  RotateCcw,
  Play,
  Pause,
  Upload,
  AlertCircle,
  Grid,
  Music,
  Timer,
  Zap,
  ZapOff,
  Radio,
  Image as ImageIcon,
  Volume2,
  VolumeX,
  Share2,
  Send,
  Video,
  Camera,
  Activity,
  Wifi,
  Type,
  Smile,
  Scissors,
  Sliders,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Hash,
  Layers,
  ArrowRight,
  Maximize2,
  Scan,
  Sparkle,
  Gauge,
  Film,
  Tag,
  CheckCircle2,
  LayoutGrid,
  ChevronDown,
  Headphones,
  ShieldCheck,
  Bookmark,
  Search,
  FlipHorizontal,
  ZoomIn,
  Copy,
  Aperture,
  Ban,
} from 'lucide-react';
import { User, Post, Reel, ContentCategory } from '../types';
import {
  BHOJPURI_MUSIC_LIBRARY,
  BhojpuriTrack,
} from '../data/bhojpuriMusic';
import { HINDI_BHOJPURI_SAMPLE_TRACKS } from '../data/sampleAudioTracks';
import { CURATED_ROYALTY_FREE_TRACKS } from '../services/audioApiService';
import { ReelsAudioSelector } from './ReelsAudioSelector';
import { pauseAllMedia } from '../utils/mediaCoordinator';
import { saveBlobToIndexedDB, registerActiveMediaBlob } from '../utils/persistentMediaStore';
import { createPhotoFallbackDataUrl, generateVideoThumbnail } from '../utils/imageCompressor';
import { uploadMediaToStorage, savePost as savePostToFirestore } from '../services/supabaseService';
import {
  MAX_VIDEO_UPLOAD_DURATION_SEC,
  MAX_VIDEO_UPLOAD_SIZE_BYTES,
  validateVideoDuration,
  validateVideoFileSize,
  formatBytes,
  formatDurationLabel,
} from '../utils/videoCompressor';
import {
  StepUploadProgress,
  runStepByStepMediaUpload,
  isSupportedVideoFile,
  isSupportedImageFile,
  validateImageFile,
} from '../utils/mediaUploadHelper';
import { StepUploadProgressOverlay } from './StepUploadProgressOverlay';

export type CameraMode = 'POST' | 'STORY' | 'REEL' | 'LIVE';

export type FilterId =
  | 'normal'
  | 'cinematic_warm'
  | 'cyberpunk_neon'
  | 'retro_vhs_tape'
  | 'golden_hour'
  | 'bw_high_contrast'
  | 'party_sparkle'
  | 'vignette_moody'
  | 'mirror_flip'
  | 'clone_split'
  | 'fisheye_lens'
  | 'zoom_punch'
  | 'vivid_hdr'
  | 'smooth_beauty_glow'
  | 'soft_dreamy_blur'
  | 'rosy_blush'
  | 'sun_kissed_bronze'
  | 'pearl_radiance';

export type EffectMode = 'filter' | 'mirror' | 'clone' | 'fisheye' | 'zoom';
export type EffectCategory = 'trending' | 'reels' | 'appearance';

export interface FilterPreset {
  id: FilterId;
  name: string;
  category: EffectCategory;
  tag: string;
  cssClass: string;
  canvasFilter: string;
  bubbleClass: string;
  effectMode?: EffectMode;
  previewScale?: number;
}

const SAVED_EFFECTS_STORAGE_KEY = 'jhalak_saved_effects';

export const FILTER_PRESETS: FilterPreset[] = [
  // Trending Category Filters
  {
    id: 'normal',
    name: 'No Effect',
    category: 'trending',
    tag: 'Original',
    cssClass: '',
    canvasFilter: 'none',
    bubbleClass: 'bg-neutral-800/90 border border-white/30',
    effectMode: 'filter',
  },
  {
    id: 'cinematic_warm',
    name: 'Cinematic Warm',
    category: 'trending',
    tag: '35mm Film',
    cssClass: 'sepia-[0.38] saturate-[1.4] contrast-[1.12] brightness-[1.02] hue-rotate-[-4deg]',
    canvasFilter: 'sepia(0.38) saturate(1.4) contrast(1.12) brightness(1.02) hue-rotate(-4deg)',
    bubbleClass: 'bg-gradient-to-tr from-amber-700 via-orange-500 to-yellow-400',
    effectMode: 'filter',
  },
  {
    id: 'cyberpunk_neon',
    name: 'Cyberpunk Neon',
    category: 'trending',
    tag: 'Neon Glow',
    cssClass: 'saturate-[1.85] contrast-[1.28] hue-rotate-[315deg] brightness-[1.12]',
    canvasFilter: 'saturate(1.85) contrast(1.28) hue-rotate(315deg) brightness(1.12)',
    bubbleClass: 'bg-gradient-to-tr from-fuchsia-600 via-purple-600 to-cyan-400',
    effectMode: 'filter',
  },
  {
    id: 'retro_vhs_tape',
    name: 'Retro VHS Tape',
    category: 'trending',
    tag: '90s Cassette',
    cssClass: 'contrast-[1.25] saturate-[0.85] sepia-[0.25] brightness-[0.98]',
    canvasFilter: 'contrast(1.25) saturate(0.85) sepia(0.25) brightness(0.98)',
    bubbleClass: 'bg-gradient-to-tr from-cyan-700 via-stone-600 to-amber-600',
    effectMode: 'filter',
  },
  {
    id: 'golden_hour',
    name: 'Golden Hour',
    category: 'trending',
    tag: 'Warm Sunset',
    cssClass: 'sepia-[0.45] saturate-[1.5] contrast-[1.1] brightness-[1.06] hue-rotate-[8deg]',
    canvasFilter: 'sepia(0.45) saturate(1.5) contrast(1.1) brightness(1.06) hue-rotate(8deg)',
    bubbleClass: 'bg-gradient-to-tr from-amber-500 via-yellow-400 to-orange-400',
    effectMode: 'filter',
  },
  {
    id: 'bw_high_contrast',
    name: 'B&W Contrast',
    category: 'trending',
    tag: 'Noir Drama',
    cssClass: 'grayscale contrast-[1.55] brightness-[0.92]',
    canvasFilter: 'grayscale(1) contrast(1.55) brightness(0.92)',
    bubbleClass: 'bg-gradient-to-tr from-black via-neutral-700 to-white',
    effectMode: 'filter',
  },
  {
    id: 'party_sparkle',
    name: 'Party Sparkle',
    category: 'trending',
    tag: 'Pop Vibe',
    cssClass: 'brightness-[1.15] contrast-[1.2] saturate-[1.4] hue-rotate-[15deg]',
    canvasFilter: 'brightness(1.15) contrast(1.2) saturate(1.4) hue-rotate(15deg)',
    bubbleClass: 'bg-gradient-to-tr from-yellow-300 via-rose-500 to-indigo-500',
    effectMode: 'filter',
  },
  {
    id: 'vignette_moody',
    name: 'Vignette Moody',
    category: 'trending',
    tag: 'Cinematic Shade',
    cssClass: 'contrast-[1.3] brightness-[0.88] saturate-[0.9] sepia-[0.15]',
    canvasFilter: 'contrast(1.3) brightness(0.88) saturate(0.9) sepia(0.15)',
    bubbleClass: 'bg-gradient-to-tr from-neutral-950 via-stone-800 to-amber-900',
    effectMode: 'filter',
  },
  // Reels Special & Lens Effects Category
  {
    id: 'mirror_flip',
    name: 'Mirror',
    category: 'reels',
    tag: 'Symmetry',
    cssClass: '',
    canvasFilter: 'none',
    bubbleClass: 'bg-gradient-to-tr from-sky-500 via-indigo-500 to-purple-500',
    effectMode: 'mirror',
  },
  {
    id: 'clone_split',
    name: 'Clone 2x',
    category: 'reels',
    tag: 'Split Frame',
    cssClass: '',
    canvasFilter: 'none',
    bubbleClass: 'bg-gradient-to-tr from-rose-500 via-fuchsia-500 to-violet-600',
    effectMode: 'clone',
  },
  {
    id: 'fisheye_lens',
    name: 'Fisheye',
    category: 'reels',
    tag: 'Wide Lens',
    cssClass: 'contrast-[1.12] saturate-[1.18]',
    canvasFilter: 'contrast(1.12) saturate(1.18)',
    bubbleClass: 'bg-gradient-to-tr from-teal-500 via-cyan-500 to-blue-600',
    effectMode: 'fisheye',
    previewScale: 1.18,
  },
  {
    id: 'zoom_punch',
    name: 'Zoom',
    category: 'reels',
    tag: '1.32x Punch',
    cssClass: 'contrast-[1.06] saturate-[1.12]',
    canvasFilter: 'contrast(1.06) saturate(1.12)',
    bubbleClass: 'bg-gradient-to-tr from-orange-500 via-amber-500 to-rose-500',
    effectMode: 'zoom',
    previewScale: 1.32,
  },
  {
    id: 'vivid_hdr',
    name: 'Vivid HDR',
    category: 'reels',
    tag: 'HDR Pop',
    cssClass: 'contrast-[1.22] saturate-[1.52] brightness-[1.06]',
    canvasFilter: 'contrast(1.22) saturate(1.52) brightness(1.06)',
    bubbleClass: 'bg-gradient-to-tr from-emerald-400 via-amber-400 to-rose-500',
    effectMode: 'filter',
  },
  // Appearance / Face & Glow Category
  {
    id: 'smooth_beauty_glow',
    name: 'Smooth Beauty Glow',
    category: 'appearance',
    tag: 'Flawless Face',
    cssClass: 'brightness-[1.08] contrast-[1.03] saturate-[1.18]',
    canvasFilter: 'brightness(1.08) contrast(1.03) saturate(1.18)',
    bubbleClass: 'bg-gradient-to-tr from-pink-400 via-rose-300 to-amber-200',
    effectMode: 'filter',
  },
  {
    id: 'soft_dreamy_blur',
    name: 'Soft Dreamy Blur',
    category: 'appearance',
    tag: 'Velvet Glow',
    cssClass: 'brightness-[1.12] contrast-[0.96] saturate-[1.22]',
    canvasFilter: 'brightness(1.12) contrast(0.96) saturate(1.22)',
    bubbleClass: 'bg-gradient-to-tr from-purple-300 via-pink-300 to-sky-200',
    effectMode: 'filter',
  },
  {
    id: 'rosy_blush',
    name: 'Rosy Blush',
    category: 'appearance',
    tag: 'Cheek Pink',
    cssClass: 'saturate-[1.32] brightness-[1.06] contrast-[1.04] hue-rotate-[-6deg]',
    canvasFilter: 'saturate(1.32) brightness(1.06) contrast(1.04) hue-rotate(-6deg)',
    bubbleClass: 'bg-gradient-to-tr from-rose-500 via-pink-400 to-red-300',
    effectMode: 'filter',
  },
  {
    id: 'sun_kissed_bronze',
    name: 'Sun-Kissed Bronze',
    category: 'appearance',
    tag: 'Golden Tan',
    cssClass: 'sepia-[0.28] saturate-[1.38] brightness-[1.05] contrast-[1.08]',
    canvasFilter: 'sepia(0.28) saturate(1.38) brightness(1.05) contrast(1.08)',
    bubbleClass: 'bg-gradient-to-tr from-amber-600 via-orange-400 to-yellow-300',
    effectMode: 'filter',
  },
  {
    id: 'pearl_radiance',
    name: 'Pearl Radiance',
    category: 'appearance',
    tag: 'Pure Bright',
    cssClass: 'brightness-[1.14] contrast-[1.06] saturate-[1.08]',
    canvasFilter: 'brightness(1.14) contrast(1.06) saturate(1.08)',
    bubbleClass: 'bg-gradient-to-tr from-sky-200 via-white to-pink-200',
    effectMode: 'filter',
  },
];

function renderPresetIcon(preset: FilterPreset, className: string) {
  if (preset.id === 'normal') return <Ban className={className} />;
  if (preset.effectMode === 'mirror') return <FlipHorizontal className={className} />;
  if (preset.effectMode === 'clone') return <Copy className={className} />;
  if (preset.effectMode === 'fisheye') return <Aperture className={className} />;
  if (preset.effectMode === 'zoom') return <ZoomIn className={className} />;
  return <Sparkles className={className} />;
}

/**
 * Safely draws a video frame onto a 2D canvas with the active effect preset.
 * Falls back cleanly to a normal frame if ctx.filter or a transform fails on a device.
 */
function renderPresetFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  vid: HTMLVideoElement,
  targetWidth: number,
  targetHeight: number,
  isFrontCamera: boolean,
  preset: FilterPreset
): boolean {
  const curW = vid.videoWidth;
  const curH = vid.videoHeight;
  if (!curW || !curH || targetWidth <= 0 || targetHeight <= 0) return false;

  const targetRatio = targetWidth / targetHeight;
  const videoRatio = curW / curH;
  let sWidth = curW;
  let sHeight = curH;
  let sx = 0;
  let sy = 0;
  if (videoRatio > targetRatio) {
    sHeight = curH;
    sWidth = curH * targetRatio;
    sx = (curW - sWidth) / 2;
  } else {
    sWidth = curW;
    sHeight = curW / targetRatio;
    sy = (curH - sHeight) / 2;
  }

  let filterApplied = true;
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (preset.canvasFilter && preset.canvasFilter !== 'none') {
      try {
        ctx.filter = preset.canvasFilter;
        if (ctx.filter === 'none') {
          filterApplied = false;
        }
      } catch {
        ctx.filter = 'none';
        filterApplied = false;
      }
    } else {
      ctx.filter = 'none';
    }

    const mode: EffectMode = preset.effectMode || 'filter';

    if (mode === 'mirror') {
      const halfDstW = targetWidth / 2;
      const halfSrcW = sWidth / 2;
      const srcStartX = isFrontCamera ? sx + halfSrcW : sx;
      // Left half
      ctx.save();
      if (isFrontCamera) {
        ctx.translate(halfDstW, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(vid, srcStartX, sy, halfSrcW, sHeight, 0, 0, halfDstW, targetHeight);
      ctx.restore();
      // Right half (mirrored copy of left half)
      ctx.save();
      ctx.translate(targetWidth, 0);
      ctx.scale(-1, 1);
      if (isFrontCamera) {
        ctx.translate(halfDstW, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(vid, srcStartX, sy, halfSrcW, sHeight, 0, 0, halfDstW, targetHeight);
      ctx.restore();
    } else if (mode === 'clone') {
      const halfDstW = targetWidth / 2;
      for (let i = 0; i < 2; i++) {
        ctx.save();
        const destX = i * halfDstW;
        ctx.beginPath();
        ctx.rect(destX, 0, halfDstW, targetHeight);
        ctx.clip();
        if (isFrontCamera) {
          ctx.translate(destX + halfDstW, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(vid, sx, sy, sWidth, sHeight, 0, 0, halfDstW, targetHeight);
        } else {
          ctx.drawImage(vid, sx, sy, sWidth, sHeight, destX, 0, halfDstW, targetHeight);
        }
        ctx.restore();
      }
      // Subtle center divider line
      ctx.filter = 'none';
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(halfDstW - 1, 0, 2, targetHeight);
    } else if (mode === 'zoom' || mode === 'fisheye') {
      const zoomFactor = preset.previewScale || (mode === 'fisheye' ? 1.18 : 1.32);
      const zW = sWidth / zoomFactor;
      const zH = sHeight / zoomFactor;
      const zX = sx + (sWidth - zW) / 2;
      const zY = sy + (sHeight - zH) / 2;
      if (isFrontCamera) {
        ctx.translate(targetWidth, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(vid, zX, zY, zW, zH, 0, 0, targetWidth, targetHeight);

      if (mode === 'fisheye') {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.filter = 'none';
        const cx = targetWidth / 2;
        const cy = targetHeight / 2;
        const maxR = Math.hypot(cx, cy);
        const vig = ctx.createRadialGradient(cx, cy, maxR * 0.42, cx, cy, maxR);
        vig.addColorStop(0, 'rgba(0,0,0,0)');
        vig.addColorStop(0.75, 'rgba(0,0,0,0.22)');
        vig.addColorStop(1, 'rgba(0,0,0,0.72)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, targetWidth, targetHeight);
      }
    } else {
      if (isFrontCamera) {
        ctx.translate(targetWidth, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(vid, sx, sy, sWidth, sHeight, 0, 0, targetWidth, targetHeight);
    }
  } catch {
    filterApplied = false;
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.filter = 'none';
      if (isFrontCamera) {
        ctx.translate(targetWidth, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(vid, sx, sy, sWidth, sHeight, 0, 0, targetWidth, targetHeight);
    } catch {}
  } finally {
    ctx.restore();
  }
  return filterApplied;
}

export interface TextOverlay {
  id: string;
  text: string;
  font: 'modern' | 'classic' | 'neon' | 'bhojpuri' | 'handwriting' | 'typewriter';
  color: string;
  bgMode: 'none' | 'solid' | 'glass';
  x: number; // percentage 0 - 100
  y: number; // percentage 0 - 100
}

export interface StickerOverlay {
  id: string;
  content: string;
  isBadge: boolean;
  x: number;
  y: number;
}

export type CameraSizeOption = 'free' | '9:16' | '1:1' | '4:5' | '16:9';

export interface CameraSizeConfig {
  id: CameraSizeOption;
  label: string;
  shortLabel: string;
  ratioLabel: string;
  description: string;
  aspectRatioValue: number | null;
}

export const CAMERA_SIZE_OPTIONS: CameraSizeConfig[] = [
  {
    id: 'free',
    label: 'Free Size (Full Sensor)',
    shortLabel: 'Free',
    ratioLabel: 'Full Sensor',
    description: 'Natural uncropped camera view fitting any screen or orientation',
    aspectRatioValue: null,
  },
  {
    id: '9:16',
    label: '9:16 (Full Portrait)',
    shortLabel: '9:16',
    ratioLabel: 'Reel / Story',
    description: 'Standard full vertical format',
    aspectRatioValue: 9 / 16,
  },
  {
    id: '1:1',
    label: '1:1 (Square)',
    shortLabel: '1:1',
    ratioLabel: 'Square Post',
    description: 'Standard square feed post',
    aspectRatioValue: 1,
  },
  {
    id: '4:5',
    label: '4:5 (Feed Portrait)',
    shortLabel: '4:5',
    ratioLabel: 'Feed Portrait',
    description: 'Classic vertical feed frame',
    aspectRatioValue: 4 / 5,
  },
  {
    id: '16:9',
    label: '16:9 (Cinematic)',
    shortLabel: '16:9',
    ratioLabel: 'Landscape',
    description: 'Widescreen landscape format',
    aspectRatioValue: 16 / 9,
  },
];

export interface CameraModalProps {
  initialMode?: CameraMode;
  initialAudio?:
    | string
    | { title: string; artist?: string; audioUrl?: string; coverUrl?: string };
  initialCameraSize?: CameraSizeOption;
  currentUser?: User;
  onPostCreated?: (post: Post, reel?: Reel) => void;
  onAddStory?: (mediaUrl: string, mediaType: 'image' | 'video', caption: string) => void;
  onCaptureVideo?: (
    videoBlob: Blob,
    videoUrl: string,
    thumbnail?: string,
    audioTitle?: string
  ) => void;
  onCapturePhoto?: (
    photoBlob: Blob,
    photoUrl: string,
    thumbnail?: string
  ) => void;
  onClose: () => void;
  onShowToast?: (msg: string) => void;
}

interface RecordingTimerAndRingProps {
  isRecording: boolean;
  maxRecordingSeconds: number;
  onMaxDurationReached: () => void;
}

/**
 * Isolated recording timer & progress ring so 1s ticks never re-render CameraModal
 * or the live <video> / MediaRecorder pipeline during capture.
 */
const RecordingTimerAndRing: React.FC<RecordingTimerAndRingProps> = React.memo(
  ({ isRecording, maxRecordingSeconds, onMaxDurationReached }) => {
    const [seconds, setSeconds] = useState(0);
    const onMaxRef = useRef(onMaxDurationReached);
    onMaxRef.current = onMaxDurationReached;

    useEffect(() => {
      if (!isRecording) {
        setSeconds(0);
        return;
      }

      setSeconds(0);
      const id = window.setInterval(() => {
        setSeconds((prev) => (prev < maxRecordingSeconds ? prev + 1 : prev));
      }, 1000);

      return () => {
        window.clearInterval(id);
      };
    }, [isRecording, maxRecordingSeconds]);

    useEffect(() => {
      if (isRecording && seconds >= maxRecordingSeconds) {
        onMaxRef.current();
      }
    }, [isRecording, seconds, maxRecordingSeconds]);

    if (!isRecording) return null;

    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    const formatted = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    const dashOffset = 270 - (270 * seconds) / Math.max(1, maxRecordingSeconds);

    return (
      <>
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1 rounded-full bg-black/75 border border-red-500/40 text-white pointer-events-none">
          <span className="w-2 h-2 rounded-full bg-red-500" />
          <span className="font-mono text-xs font-bold tracking-wider">{formatted}</span>
        </div>

        <svg className="absolute w-[96px] h-[96px] -rotate-90 pointer-events-none">
          <circle
            cx="48"
            cy="48"
            r="43"
            className="stroke-red-600/30"
            strokeWidth="5"
            fill="transparent"
          />
          <circle
            cx="48"
            cy="48"
            r="43"
            className="stroke-red-500"
            strokeWidth="5"
            strokeDasharray={270}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            fill="transparent"
          />
        </svg>
      </>
    );
  }
);

export const CameraModal: React.FC<CameraModalProps> = ({
  initialMode = 'REEL',
  initialAudio,
  initialCameraSize = 'free',
  currentUser,
  onPostCreated,
  onAddStory,
  onCaptureVideo,
  onCapturePhoto,
  onClose,
  onShowToast,
}) => {
  // Modes: POST, REEL, LIVE, STORY
  const [mode, setMode] = useState<CameraMode>(initialMode);
  const modes: CameraMode[] = initialMode === 'STORY' ? ['STORY', 'REEL', 'POST'] : ['POST', 'REEL', 'LIVE'];

  // Camera Frame Size (Free Size, 9:16, 1:1, 4:5, 16:9)
  const [cameraSize, setCameraSize] = useState<CameraSizeOption>(initialCameraSize);
  const [showSizeMenu, setShowSizeMenu] = useState(false);

  // Camera stream and devices
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraLoading, setCameraLoading] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isFrontCamera, setIsFrontCamera] = useState(false);
  const [isFlipping, setIsFlipping] = useState(false);
  const [isFlashOn, setIsFlashOn] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [countdownTimer, setCountdownTimer] = useState<number>(0);
  const [activeCountdown, setActiveCountdown] = useState<number | null>(null);

  // Filter effect selection & Instagram Effects Drawer
  const [selectedFilter, setSelectedFilter] = useState<FilterId>('normal');
  const [isEffectsDrawerOpen, setIsEffectsDrawerOpen] = useState(false);
  const [effectsTab, setEffectsTab] = useState<'trending' | 'reels' | 'appearance' | 'saved'>('trending');
  const [effectsSearchQuery, setEffectsSearchQuery] = useState('');
  const [savedEffectIds, setSavedEffectIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(SAVED_EFFECTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((id) => typeof id === 'string');
      }
    } catch {}
    return [];
  });
  const [effectFallbackNotice, setEffectFallbackNotice] = useState<string | null>(null);
  const [bakedFilterId, setBakedFilterId] = useState<FilterId>('normal');
  const liveEffectCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeFilterPreset = useMemo(
    () => FILTER_PRESETS.find((f) => f.id === selectedFilter) || FILTER_PRESETS[0],
    [selectedFilter]
  );
  const shouldApplyEditorOverlay = selectedFilter !== bakedFilterId;

  const toggleSaveEffect = useCallback((effectId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSavedEffectIds((prev) => {
      const exists = prev.includes(effectId);
      const next = exists ? prev.filter((id) => id !== effectId) : [...prev, effectId];
      try {
        localStorage.setItem(SAVED_EFFECTS_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const displayedEffects = useMemo(() => {
    const q = effectsSearchQuery.trim().toLowerCase();
    if (q) {
      return FILTER_PRESETS.filter(
        (f) =>
          f.name.toLowerCase().includes(q) ||
          f.tag.toLowerCase().includes(q) ||
          f.category.toLowerCase().includes(q)
      );
    }
    if (effectsTab === 'saved') {
      return FILTER_PRESETS.filter((f) => savedEffectIds.includes(f.id));
    }
    return FILTER_PRESETS.filter((f) => f.category === effectsTab);
  }, [effectsSearchQuery, effectsTab, savedEffectIds]);

  // Audio state
  const resolveTrackFromInitialAudio = useCallback(
    (
      input?:
        | string
        | { title: string; artist?: string; audioUrl?: string; coverUrl?: string }
    ): BhojpuriTrack | null => {
      if (!input) return null;
      const rawTitle = typeof input === 'string' ? input : input.title;
      const rawArtist = typeof input === 'string' ? undefined : input.artist;
      const rawUrl = typeof input === 'string' ? undefined : input.audioUrl;
      const rawCover = typeof input === 'string' ? undefined : input.coverUrl;
      const cleanTitle = (rawTitle || '').split('•')[0].split('—')[0].trim();
      if (!cleanTitle) return null;

      const sampleMatch = HINDI_BHOJPURI_SAMPLE_TRACKS.find(
        (t) =>
          t.title.toLowerCase().includes(cleanTitle.toLowerCase()) ||
          cleanTitle.toLowerCase().includes(t.title.toLowerCase()) ||
          t.id.toLowerCase() === cleanTitle.toLowerCase()
      );
      if (sampleMatch) {
        return {
          id: sampleMatch.id,
          title: sampleMatch.title,
          artist: sampleMatch.artist,
          language: sampleMatch.language,
          category: sampleMatch.language,
          duration: sampleMatch.duration,
          tags: sampleMatch.tags,
          notes: sampleMatch.notes,
          tempo: sampleMatch.tempo,
          audioUrl: rawUrl || sampleMatch.audioUrl,
          coverUrl: rawCover || sampleMatch.coverUrl,
          isRoyaltyFree: true,
        };
      }

      const bhojpuriMatch = BHOJPURI_MUSIC_LIBRARY.find(
        (t) =>
          t.title.toLowerCase().includes(cleanTitle.toLowerCase()) ||
          t.id.toLowerCase() === cleanTitle.toLowerCase()
      );
      if (bhojpuriMatch) {
        return {
          ...bhojpuriMatch,
          audioUrl: rawUrl || bhojpuriMatch.audioUrl,
          coverUrl: rawCover || bhojpuriMatch.coverUrl,
        };
      }

      const curatedMatch = CURATED_ROYALTY_FREE_TRACKS.find((t) =>
        t.title.toLowerCase().includes(cleanTitle.toLowerCase())
      );
      if (curatedMatch) {
        return {
          id: curatedMatch.id,
          title: curatedMatch.title,
          artist: curatedMatch.artist,
          language: curatedMatch.language,
          category: 'Royalty-Free',
          duration: curatedMatch.duration,
          tags: curatedMatch.tags,
          notes: curatedMatch.notes || [392, 440, 523, 587, 523, 440],
          tempo: curatedMatch.tempo || 120,
          audioUrl: rawUrl || curatedMatch.previewUrl,
          coverUrl: rawCover || curatedMatch.coverUrl,
          isRoyaltyFree: true,
        };
      }

      return {
        id: `reel-audio-${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        title: cleanTitle,
        artist: rawArtist || 'Original Audio',
        category: 'Trending',
        duration: '0:30',
        tags: ['reels', 'audio'],
        notes: [392, 440, 523, 587, 523, 440, 392, 330],
        tempo: 120,
        audioUrl: rawUrl,
        coverUrl: rawCover,
        isRoyaltyFree: true,
      };
    },
    []
  );

  const [isAudioDrawerOpen, setIsAudioDrawerOpen] = useState(false);
  const [selectedAudio, setSelectedAudio] = useState<BhojpuriTrack | null>(() =>
    resolveTrackFromInitialAudio(initialAudio)
  );
  // Mix Camera activates only when a song/audio track is selected (e.g. via a track's "Mix" button)
  const isMixCamera = Boolean(selectedAudio);

  useEffect(() => {
    if (initialAudio) {
      const resolved = resolveTrackFromInitialAudio(initialAudio);
      setSelectedAudio(resolved);
      if (resolved) {
        setIsMicMuted(true);
      }
    }
  }, [initialAudio, resolveTrackFromInitialAudio]);

  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [maxRecordingSeconds, setMaxRecordingSeconds] = useState(30);
  const [isShutterPressed, setIsShutterPressed] = useState(false);
  // Safe default: Mix camera starts with Mic OFF for clean lip-sync; normal camera keeps natural mic ON
  const [isMicMuted, setIsMicMuted] = useState<boolean>(() => {
    const resolved = resolveTrackFromInitialAudio(initialAudio);
    return Boolean(resolved);
  });
  const [isBackingAudioBlocked, setIsBackingAudioBlocked] = useState(false);
  const [isBackingAudioPlaying, setIsBackingAudioPlaying] = useState(false);
  const [backingAudioCorsMode, setBackingAudioCorsMode] = useState<'anonymous' | 'none'>('anonymous');
  const [backingAudioError, setBackingAudioError] = useState<string | null>(null);
  const [recordingSpeed, setRecordingSpeed] = useState<'0.3x' | '0.5x' | '1x' | '2x' | '3x'>('1x');
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);

  // Left side Instagram vertical toolstrip: Aa, Boomerang (∞), Layout grid, Down arrow
  const [isBoomerang, setIsBoomerang] = useState(false);
  const [isLayoutMode, setIsLayoutMode] = useState(false);
  const [showExtraLeftTools, setShowExtraLeftTools] = useState(false);

  // Live session state
  const [isLiveActive, setIsLiveActive] = useState(false);
  const [liveDurationSeconds, setLiveDurationSeconds] = useState(0);

  // Flash burst animation
  const [showFlashBurst, setShowFlashBurst] = useState(false);

  // Media capture results
  const [capturedPhotoBlob, setCapturedPhotoBlob] = useState<Blob | null>(null);
  const [capturedPhotoUrl, setCapturedPhotoUrl] = useState<string | null>(null);
  const [recordedVideoBlob, setRecordedVideoBlob] = useState<Blob | null>(null);
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string | null>(null);
  const [videoThumbnail, setVideoThumbnail] = useState<string | null>(null);
  const [liveVideoDimensions, setLiveVideoDimensions] = useState<{ width: number; height: number } | null>(null);
  const isEditing = !!(capturedPhotoUrl || recordedVideoUrl);

  // ==========================================
  // POST-RECORDING VIDEO EDITOR SCREEN STATES
  // ==========================================
  const [editorView, setEditorView] = useState<'edit' | 'publish'>('edit');
  const [editorPlaying, setEditorPlaying] = useState(true);
  const [editorMuted, setEditorMuted] = useState(false);
  const [editorSpeed, setEditorSpeed] = useState<number>(1.0);
  const [videoDuration, setVideoDuration] = useState<number>(15);
  const [videoCurrentTime, setVideoCurrentTime] = useState<number>(0);
  const [trimStart, setTrimStart] = useState<number>(0);
  const [trimEnd, setTrimEnd] = useState<number>(15);
  const [editorVideoVolume, setEditorVideoVolume] = useState<number>(1.0);
  const [editorMusicVolume, setEditorMusicVolume] = useState<number>(0.85);
  const [activeEditorDrawer, setActiveEditorDrawer] = useState<
    'none' | 'filters' | 'trim' | 'speed' | 'audio' | 'text' | 'stickers'
  >('none');

  // Text Overlays
  const [textOverlays, setTextOverlays] = useState<TextOverlay[]>([]);
  const [newTextString, setNewTextString] = useState('');
  const [newTextFont, setNewTextFont] = useState<TextOverlay['font']>('modern');
  const [newTextColor, setNewTextColor] = useState('#FFFFFF');
  const [newTextBgMode, setNewTextBgMode] = useState<TextOverlay['bgMode']>('solid');

  // Stickers / Emojis Overlays
  const [stickerOverlays, setStickerOverlays] = useState<StickerOverlay[]>([]);
  const [activeStickerTab, setActiveStickerTab] = useState<'badges' | 'emojis'>('badges');

  // Publishing / Metadata states
  const [postCaption, setPostCaption] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ContentCategory>(() => {
    return (
      (localStorage.getItem('jhalak_creator_niche') as ContentCategory) ||
      currentUser?.creatorCategory ||
      'Vlogging'
    );
  });
  const [alsoShareToFeed, setAlsoShareToFeed] = useState(true);
  const [isSharing, setIsSharing] = useState(false);
  const [isValidatingMedia, setIsValidatingMedia] = useState(false);
  const [mediaValidationError, setMediaValidationError] = useState<{
    title: string;
    message: string;
    details?: string;
  } | null>(null);
  const [uploadStepProgress, setUploadStepProgress] = useState<StepUploadProgress | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  // Rights confirmation state for video reel publishing
  const [publishRightsConfirmed, setPublishRightsConfirmed] = useState(false);
  const publishPreviewVideoRef = useRef<HTMLVideoElement | null>(null);

  // Dragging overlay support
  const [draggingOverlayId, setDraggingOverlayId] = useState<string | null>(null);
  const editorViewportRef = useRef<HTMLDivElement | null>(null);

  // DOM Refs
  const videoLiveRef = useRef<HTMLVideoElement | null>(null);
  const videoEditorPreviewRef = useRef<HTMLVideoElement | null>(null);
  const fileFallbackInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const liveTimerRef = useRef<number | null>(null);
  const pressHoldTimerRef = useRef<number | null>(null);
  const countdownIntervalRef = useRef<number | null>(null);
  const modesScrollRef = useRef<HTMLDivElement | null>(null);
  const pendingHardwareRequestRef = useRef<Promise<void> | null>(null);
  const liveVideoListenersCleanupRef = useRef<(() => void) | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const canvasRecordingStreamRef = useRef<MediaStream | null>(null);
  const canvasRecordingAnimIdRef = useRef<number | null>(null);
  const canvasRecordingRvfcIdRef = useRef<number | null>(null);
  const isCanvasRecordingRef = useRef<boolean>(false);
  const isRecordingRef = useRef<boolean>(false);
  const justStoppedOnDownRef = useRef<boolean>(false);
  const recordingStartTimeRef = useRef<number>(0);
  const actualRecordedDurationRef = useRef<number>(15);
  const cameraSizeRef = useRef<CameraSizeOption>(cameraSize);
  cameraSizeRef.current = cameraSize;
  const cameraInitSeqRef = useRef<number>(0);
  const editorPlayingRef = useRef<boolean>(editorPlaying);
  editorPlayingRef.current = editorPlaying;

  // Backing audio & Web Audio API mixer refs (kept alive across front/back camera flips)
  const backingAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mixDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const backingSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const backingSourceElRef = useRef<HTMLAudioElement | null>(null);
  const backingGainRef = useRef<GainNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const micGainRef = useRef<GainNode | null>(null);
  const isMicTogglingRef = useRef<boolean>(false);
  const isMicMutedRef = useRef<boolean>(isMicMuted);
  isMicMutedRef.current = isMicMuted;
  const backingAudioCorsModeRef = useRef<'anonymous' | 'none'>(backingAudioCorsMode);
  backingAudioCorsModeRef.current = backingAudioCorsMode;
  const selectedAudioRef = useRef<BhojpuriTrack | null>(selectedAudio);
  selectedAudioRef.current = selectedAudio;
  const isEditingRef = useRef<boolean>(isEditing);
  isEditingRef.current = isEditing;

  const backingAudioBufferRef = useRef<AudioBuffer | null>(null);
  const backingAudioBufferUrlRef = useRef<string | null>(null);
  const backingBufferSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const backingSynthIntervalRef = useRef<number | null>(null);
  const backingDecodeSeqRef = useRef<number>(0);

  const resetPublishRights = useCallback(() => {
    setPublishRightsConfirmed(false);
  }, []);

  const stopBackingBufferAndSynth = useCallback(() => {
    if (backingSynthIntervalRef.current !== null) {
      clearInterval(backingSynthIntervalRef.current);
      backingSynthIntervalRef.current = null;
    }
    if (backingBufferSourceRef.current) {
      try {
        backingBufferSourceRef.current.onended = null;
        backingBufferSourceRef.current.stop();
        backingBufferSourceRef.current.disconnect();
      } catch {}
      backingBufferSourceRef.current = null;
    }
  }, []);

  const stopMicStream = useCallback(() => {
    if (micSourceRef.current) {
      try {
        micSourceRef.current.disconnect();
      } catch {}
      micSourceRef.current = null;
    }
    if (micGainRef.current && audioCtxRef.current) {
      try {
        micGainRef.current.gain.setValueAtTime(0, audioCtxRef.current.currentTime);
      } catch {}
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      micStreamRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((t) => {
        try {
          t.stop();
          streamRef.current?.removeTrack(t);
        } catch {}
      });
    }
  }, []);

  const ensureAudioMixerContext = useCallback(() => {
    if (typeof window === 'undefined') return null;
    const AudioCtxCtor =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return null;

    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      const ctx = new AudioCtxCtor();
      audioCtxRef.current = ctx;
      mixDestRef.current = ctx.createMediaStreamDestination();
      backingSourceRef.current = null;
      backingSourceElRef.current = null;
      backingGainRef.current = null;
      micSourceRef.current = null;
      micGainRef.current = null;
    }
    if (!mixDestRef.current) {
      mixDestRef.current = audioCtxRef.current.createMediaStreamDestination();
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  const ensureBackingGainNode = useCallback((ctx: AudioContext): GainNode | null => {
    if (!mixDestRef.current) {
      mixDestRef.current = ctx.createMediaStreamDestination();
    }
    if (!backingGainRef.current) {
      const gainNode = ctx.createGain();
      gainNode.gain.setValueAtTime(isMicMutedRef.current ? 1.0 : 0.78, ctx.currentTime);
      // Route backing music to BOTH recording stream AND user speakers/headphones
      gainNode.connect(mixDestRef.current);
      gainNode.connect(ctx.destination);
      backingGainRef.current = gainNode;
    } else {
      try {
        backingGainRef.current.gain.setValueAtTime(
          isMicMutedRef.current ? 1.0 : 0.78,
          ctx.currentTime
        );
      } catch {}
    }
    return backingGainRef.current;
  }, []);

  const startDecodedBackingPlayback = useCallback(
    (ctx: AudioContext, buffer: AudioBuffer, offsetSec = 0): boolean => {
      const gainNode = ensureBackingGainNode(ctx);
      if (!gainNode) return false;
      stopBackingBufferAndSynth();
      if (backingAudioRef.current) {
        try {
          backingAudioRef.current.pause();
        } catch {}
      }
      try {
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        src.connect(gainNode);
        const safeOffset = buffer.duration > 0 ? Math.max(0, offsetSec % buffer.duration) : 0;
        src.start(0, safeOffset);
        backingBufferSourceRef.current = src;
        setIsBackingAudioPlaying(true);
        setIsBackingAudioBlocked(false);
        setBackingAudioError(null);
        return true;
      } catch (err) {
        console.warn('AudioBufferSourceNode start failed:', err);
        return false;
      }
    },
    [ensureBackingGainNode, stopBackingBufferAndSynth]
  );

  const startSynthBackingLoop = useCallback(
    (ctx: AudioContext, notes: number[], tempo = 120): boolean => {
      if (!Array.isArray(notes) || notes.length === 0) return false;
      const gainNode = ensureBackingGainNode(ctx);
      if (!gainNode) return false;
      stopBackingBufferAndSynth();
      const stepMs = Math.max(180, Math.round((60 / Math.max(60, tempo)) * 500));
      let idx = 0;

      const playNote = () => {
        if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') return;
        const activeCtx = audioCtxRef.current;
        const freq = notes[idx % notes.length];
        idx += 1;
        if (!freq || freq <= 0) return;
        try {
          const osc = activeCtx.createOscillator();
          const noteEnv = activeCtx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, activeCtx.currentTime);
          noteEnv.gain.setValueAtTime(0.001, activeCtx.currentTime);
          noteEnv.gain.exponentialRampToValueAtTime(0.32, activeCtx.currentTime + 0.03);
          noteEnv.gain.exponentialRampToValueAtTime(
            0.001,
            activeCtx.currentTime + Math.max(0.14, (stepMs / 1000) * 0.9)
          );
          osc.connect(noteEnv);
          noteEnv.connect(gainNode);
          osc.start();
          osc.stop(activeCtx.currentTime + stepMs / 1000);
        } catch {}
      };

      playNote();
      backingSynthIntervalRef.current = window.setInterval(playNote, stepMs);
      setIsBackingAudioPlaying(true);
      setIsBackingAudioBlocked(false);
      setBackingAudioError(null);
      return true;
    },
    [ensureBackingGainNode, stopBackingBufferAndSynth]
  );

  const connectBackingToMixer = useCallback(
    (audioEl: HTMLAudioElement): boolean => {
      if (backingAudioCorsModeRef.current !== 'anonymous') return false;
      const ctx = ensureAudioMixerContext();
      if (!ctx || !mixDestRef.current) return false;

      try {
        if (backingSourceElRef.current !== audioEl) {
          if (backingSourceRef.current) {
            try {
              backingSourceRef.current.disconnect();
            } catch {}
          }
          const srcNode = ctx.createMediaElementSource(audioEl);
          const gainNode = ensureBackingGainNode(ctx);
          if (!gainNode) return false;
          srcNode.connect(gainNode);
          backingSourceRef.current = srcNode;
          backingSourceElRef.current = audioEl;
        } else if (backingGainRef.current) {
          backingGainRef.current.gain.setValueAtTime(
            isMicMutedRef.current ? 1.0 : 0.78,
            ctx.currentTime
          );
        }
        return true;
      } catch (err) {
        console.warn('Web Audio backing track connect failed, falling back to direct speaker playback:', err);
        return false;
      }
    },
    [ensureAudioMixerContext, ensureBackingGainNode]
  );

  const connectMicToMixer = useCallback(
    (micMediaStream: MediaStream): boolean => {
      const audioTracks = micMediaStream.getAudioTracks();
      if (audioTracks.length === 0) return false;
      const ctx = ensureAudioMixerContext();
      if (!ctx || !mixDestRef.current) return false;

      try {
        if (micSourceRef.current) {
          try {
            micSourceRef.current.disconnect();
          } catch {}
        }
        const micSrc = ctx.createMediaStreamSource(new MediaStream([audioTracks[0]]));
        const micGain = micGainRef.current || ctx.createGain();
        micGain.gain.setValueAtTime(isMicMutedRef.current ? 0 : 0.95, ctx.currentTime);
        micSrc.connect(micGain);
        // Never route mic back to ctx.destination to prevent howling/echo feedback!
        micGain.disconnect();
        micGain.connect(mixDestRef.current);
        micSourceRef.current = micSrc;
        micGainRef.current = micGain;
        return true;
      } catch (err) {
        console.warn('Web Audio mic connect failed:', err);
        return false;
      }
    },
    [ensureAudioMixerContext]
  );

  // Toggle Mic ON / OFF cleanly without interrupting or restarting the live camera video feed
  const handleToggleMic = useCallback(async () => {
    if (isMicTogglingRef.current) return;
    const nextMuted = !isMicMutedRef.current;

    if (nextMuted) {
      stopMicStream();
      setIsMicMuted(true);
      if (backingGainRef.current && audioCtxRef.current) {
        try {
          backingGainRef.current.gain.setValueAtTime(1.0, audioCtxRef.current.currentTime);
        } catch {}
      }
      if (onShowToast) {
        onShowToast(
          selectedAudioRef.current?.audioUrl
            ? 'Mic OFF — sirf selected music record hoga'
            : 'Mic OFF (silent video)'
        );
      }
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (onShowToast) onShowToast('Mic capture is not supported in this browser.');
      return;
    }

    isMicTogglingRef.current = true;
    try {
      let acquiredMic: MediaStream;
      try {
        acquiredMic = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: { ideal: 1 },
          },
        });
      } catch {
        acquiredMic = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: true,
        });
      }

      stopMicStream();
      micStreamRef.current = acquiredMic;
      setIsMicMuted(false);
      isMicMutedRef.current = false;

      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        connectMicToMixer(acquiredMic);
        if (backingGainRef.current) {
          try {
            backingGainRef.current.gain.setValueAtTime(0.78, audioCtxRef.current.currentTime);
          } catch {}
        }
      }

      if (onShowToast) {
        onShowToast(
          selectedAudioRef.current?.audioUrl
            ? 'Mic ON — Music + Mic mix honge. Echo kam karne ke liye headphones lagayein.'
            : 'Mic ON — voice recording enabled'
        );
      }
    } catch {
      setIsMicMuted(true);
      if (onShowToast) {
        onShowToast('Mic permission blocked — sirf music track record hoga.');
      }
    } finally {
      isMicTogglingRef.current = false;
    }
  }, [stopMicStream, connectMicToMixer, onShowToast]);

  const handlePlayBackingAudioManually = useCallback(() => {
    const activeTrack = selectedAudioRef.current;
    if (!activeTrack) return;
    setIsBackingAudioBlocked(false);
    setBackingAudioError(null);
    const ctx = ensureAudioMixerContext();

    if (
      ctx &&
      activeTrack.audioUrl &&
      backingAudioBufferRef.current &&
      backingAudioBufferUrlRef.current === activeTrack.audioUrl
    ) {
      startDecodedBackingPlayback(ctx, backingAudioBufferRef.current, 0);
      return;
    }

    const audioEl = backingAudioRef.current;
    if (audioEl && activeTrack.audioUrl) {
      audioEl.muted = false;
      audioEl.volume = 1.0;
      audioEl
        .play()
        .then(() => {
          setIsBackingAudioPlaying(true);
          setIsBackingAudioBlocked(false);
        })
        .catch(() => {
          setIsBackingAudioBlocked(true);
        });
      return;
    }

    if (ctx && activeTrack.notes?.length) {
      startSynthBackingLoop(ctx, activeTrack.notes, activeTrack.tempo || 120);
    }
  }, [ensureAudioMixerContext, startDecodedBackingPlayback, startSynthBackingLoop]);

  const handleExitMixMode = useCallback(() => {
    if (isRecordingRef.current) return;
    stopBackingBufferAndSynth();
    backingAudioBufferRef.current = null;
    backingAudioBufferUrlRef.current = null;
    if (backingAudioRef.current) {
      try {
        backingAudioRef.current.pause();
        backingAudioRef.current.currentTime = 0;
      } catch {}
    }
    setIsBackingAudioPlaying(false);
    setIsBackingAudioBlocked(false);
    setBackingAudioError(null);
    setSelectedAudio(null);
    setIsMicMuted(false);
    isMicMutedRef.current = false;
    // Ensure normal camera still records microphone audio naturally after exiting Mix mode
    if (
      navigator.mediaDevices?.getUserMedia &&
      !(streamRef.current?.getAudioTracks().some((t) => t.readyState === 'live')) &&
      !(micStreamRef.current?.getAudioTracks().some((t) => t.readyState === 'live'))
    ) {
      navigator.mediaDevices
        .getUserMedia({ video: false, audio: true })
        .then((micStream) => {
          if (selectedAudioRef.current) {
            micStream.getTracks().forEach((t) => t.stop());
            return;
          }
          micStreamRef.current = micStream;
        })
        .catch(() => {});
    }
    if (onShowToast) {
      onShowToast('Mix mode off — normal camera ready');
    }
  }, [stopBackingBufferAndSynth, onShowToast]);

  // Bind MediaStream to <video> and trigger play() reliably on loadedmetadata / canplay
  const attachAndPlayLiveVideo = useCallback(
    (videoEl: HTMLVideoElement | null, mediaStream: MediaStream | null) => {
      if (liveVideoListenersCleanupRef.current) {
        liveVideoListenersCleanupRef.current();
        liveVideoListenersCleanupRef.current = null;
      }

      if (!videoEl || !mediaStream) return;

      videoEl.muted = true;
      videoEl.defaultMuted = true;
      videoEl.playsInline = true;
      videoEl.autoplay = true;
      videoEl.setAttribute('playsinline', 'true');
      videoEl.setAttribute('webkit-playsinline', 'true');

      mediaStream.getVideoTracks().forEach((track) => {
        if (!track.enabled) track.enabled = true;
      });

      const syncVideoDimensions = () => {
        if (videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
          setLiveVideoDimensions((prev) =>
            prev && prev.width === videoEl.videoWidth && prev.height === videoEl.videoHeight
              ? prev
              : { width: videoEl.videoWidth, height: videoEl.videoHeight }
          );
        }
      };

      const attemptPlay = () => {
        if (videoEl.srcObject !== mediaStream) return;
        syncVideoDimensions();
        const playPromise = videoEl.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            // Retry once on next animation frame if browser is still decoding first frame
            requestAnimationFrame(() => {
              if (videoEl.srcObject === mediaStream && videoEl.paused) {
                videoEl.play().catch(() => {});
              }
            });
          });
        }
      };

      const onLoadedMetadata = () => attemptPlay();
      const onCanPlay = () => attemptPlay();
      const onResize = () => syncVideoDimensions();

      videoEl.addEventListener('loadedmetadata', onLoadedMetadata);
      videoEl.addEventListener('canplay', onCanPlay);
      videoEl.addEventListener('resize', onResize);

      liveVideoListenersCleanupRef.current = () => {
        videoEl.removeEventListener('loadedmetadata', onLoadedMetadata);
        videoEl.removeEventListener('canplay', onCanPlay);
        videoEl.removeEventListener('resize', onResize);
      };

      if (videoEl.srcObject !== mediaStream) {
        videoEl.srcObject = mediaStream;
      }

      attemptPlay();
    },
    []
  );

  // Pause any background feed/reels audio once when CameraModal mounts (never mid-recording)
  useEffect(() => {
    pauseAllMedia();
  }, []);

  // Set default max recording length by mode
  useEffect(() => {
    if (mode === 'REEL') setMaxRecordingSeconds(60);
    else if (mode === 'STORY') setMaxRecordingSeconds(15);
    else setMaxRecordingSeconds(30);
  }, [mode]);

  // Clean hardware resources
  const cleanupHardwareResources = useCallback(() => {
    cameraInitSeqRef.current += 1;
    isRecordingRef.current = false;
    isCanvasRecordingRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.onerror = null;
        mediaRecorderRef.current.stop();
      } catch {}
      mediaRecorderRef.current = null;
    }
    if (countdownIntervalRef.current !== null) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    if (canvasRecordingAnimIdRef.current !== null) {
      cancelAnimationFrame(canvasRecordingAnimIdRef.current);
      canvasRecordingAnimIdRef.current = null;
    }
    if (
      canvasRecordingRvfcIdRef.current !== null &&
      videoLiveRef.current &&
      typeof (videoLiveRef.current as any).cancelVideoFrameCallback === 'function'
    ) {
      try {
        (videoLiveRef.current as any).cancelVideoFrameCallback(canvasRecordingRvfcIdRef.current);
      } catch {}
      canvasRecordingRvfcIdRef.current = null;
    }
    if (canvasRecordingStreamRef.current) {
      canvasRecordingStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      canvasRecordingStreamRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }

    if (liveVideoListenersCleanupRef.current) {
      liveVideoListenersCleanupRef.current();
      liveVideoListenersCleanupRef.current = null;
    }

    if (videoLiveRef.current) {
      try {
        videoLiveRef.current.pause();
        videoLiveRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }

    if (videoEditorPreviewRef.current) {
      try {
        videoEditorPreviewRef.current.pause();
        videoEditorPreviewRef.current.removeAttribute('src');
        videoEditorPreviewRef.current.load();
      } catch {
        // ignore
      }
    }
  }, []);

  // Full audio & mixer teardown strictly on modal unmount (so front/back camera flips keep music playing)
  useEffect(() => {
    return () => {
      stopBackingBufferAndSynth();
      if (backingAudioRef.current) {
        try {
          backingAudioRef.current.pause();
          backingAudioRef.current.removeAttribute('src');
        } catch {}
      }
      stopMicStream();
      if (backingSourceRef.current) {
        try {
          backingSourceRef.current.disconnect();
        } catch {}
        backingSourceRef.current = null;
      }
      if (backingGainRef.current) {
        try {
          backingGainRef.current.disconnect();
        } catch {}
        backingGainRef.current = null;
      }
      if (micGainRef.current) {
        try {
          micGainRef.current.disconnect();
        } catch {}
        micGainRef.current = null;
      }
      backingSourceElRef.current = null;
      backingAudioBufferRef.current = null;
      backingAudioBufferUrlRef.current = null;
      mixDestRef.current = null;
      if (audioCtxRef.current) {
        try {
          audioCtxRef.current.close().catch(() => {});
        } catch {}
        audioCtxRef.current = null;
      }
    };
  }, [stopBackingBufferAndSynth, stopMicStream]);

  // Pre-fetch & decode backing track into PCM AudioBuffer so recording muxes it cleanly with zero CORS tainting
  useEffect(() => {
    setBackingAudioCorsMode('anonymous');
    setBackingAudioError(null);
    setIsBackingAudioBlocked(false);
    setIsBackingAudioPlaying(false);
    stopBackingBufferAndSynth();
    if (backingSourceElRef.current && backingSourceElRef.current !== backingAudioRef.current) {
      try {
        backingSourceRef.current?.disconnect();
      } catch {}
      backingSourceRef.current = null;
      backingSourceElRef.current = null;
    }

    const trackUrl = selectedAudio?.audioUrl;
    if (!trackUrl) {
      backingAudioBufferRef.current = null;
      backingAudioBufferUrlRef.current = null;
      return;
    }

    const myDecodeSeq = ++backingDecodeSeqRef.current;
    let cancelled = false;

    fetch(trackUrl, { mode: 'cors' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then(async (arrBuf) => {
        if (cancelled || myDecodeSeq !== backingDecodeSeqRef.current) return;
        const ctx = ensureAudioMixerContext();
        if (!ctx) return;
        const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
        if (cancelled || myDecodeSeq !== backingDecodeSeqRef.current) return;
        backingAudioBufferRef.current = decoded;
        backingAudioBufferUrlRef.current = trackUrl;

        // If user is already live in Mix camera and AudioContext is active, switch to crisp buffer playback
        if (!isEditingRef.current && ctx.state === 'running' && backingAudioRef.current?.paused !== false) {
          startDecodedBackingPlayback(ctx, decoded, 0);
        }
      })
      .catch(() => {
        // Fallback: native <audio> element will handle playback (or synth notes if available)
        if (!cancelled && myDecodeSeq === backingDecodeSeqRef.current) {
          backingAudioBufferRef.current = null;
          backingAudioBufferUrlRef.current = null;
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedAudio?.audioUrl, ensureAudioMixerContext, startDecodedBackingPlayback, stopBackingBufferAndSynth]);

  // Auto-play selected backing track while Mix camera is active so the creator hears it while preparing/recording
  useEffect(() => {
    const audioEl = backingAudioRef.current;
    const trackUrl = selectedAudio?.audioUrl;

    if (isEditing || !selectedAudio) {
      stopBackingBufferAndSynth();
      if (audioEl) {
        try {
          audioEl.pause();
        } catch {}
      }
      setIsBackingAudioPlaying(false);
      return;
    }

    // If decoded PCM buffer is ready and AudioContext is already unlocked, play via AudioBufferSourceNode
    if (
      trackUrl &&
      backingAudioBufferRef.current &&
      backingAudioBufferUrlRef.current === trackUrl &&
      audioCtxRef.current &&
      audioCtxRef.current.state === 'running'
    ) {
      startDecodedBackingPlayback(audioCtxRef.current, backingAudioBufferRef.current, 0);
      return;
    }

    if (!trackUrl) {
      // Synth-only fallback track (no MP3 URL)
      if (audioCtxRef.current && audioCtxRef.current.state === 'running' && selectedAudio.notes?.length) {
        startSynthBackingLoop(audioCtxRef.current, selectedAudio.notes, selectedAudio.tempo || 120);
      } else {
        setIsBackingAudioBlocked(true);
      }
      return;
    }

    if (!audioEl) return;

    if (
      audioEl.getAttribute('data-loaded-url') !== trackUrl ||
      audioEl.getAttribute('data-cors-mode') !== backingAudioCorsMode
    ) {
      audioEl.setAttribute('data-loaded-url', trackUrl);
      audioEl.setAttribute('data-cors-mode', backingAudioCorsMode);
      audioEl.src = trackUrl;
      audioEl.loop = true;
      audioEl.preload = 'auto';
      audioEl.muted = false;
      audioEl.volume = 1.0;
      audioEl.load();
    } else {
      audioEl.muted = false;
      audioEl.volume = 1.0;
    }

    const playPromise = audioEl.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          setIsBackingAudioPlaying(true);
          setIsBackingAudioBlocked(false);
          setBackingAudioError(null);
        })
        .catch(() => {
          setIsBackingAudioPlaying(false);
          setIsBackingAudioBlocked(true);
        });
    }
  }, [
    selectedAudio,
    isEditing,
    backingAudioCorsMode,
    startDecodedBackingPlayback,
    startSynthBackingLoop,
    stopBackingBufferAndSynth,
  ]);

  // Initialize Camera Stream (serialized safely across StrictMode remounts & flips)
  const startCamera = useCallback(async (forcedSize?: CameraSizeOption) => {
    cleanupHardwareResources();
    const activeSize = forcedSize || cameraSizeRef.current;
    const mySeq = ++cameraInitSeqRef.current;

    setCameraLoading(true);
    setCameraError(null);

    // Wait for any in-flight getUserMedia call (e.g. StrictMode first mount) to finish & release hardware
    if (pendingHardwareRequestRef.current) {
      await pendingHardwareRequestRef.current.catch(() => {});
      if (mySeq !== cameraInitSeqRef.current) return;
    }

    let resolvePendingRequest: (() => void) | null = null;
    const requestLock = new Promise<void>((resolve) => {
      resolvePendingRequest = resolve;
    });
    pendingHardwareRequestRef.current = requestLock;

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Camera is not supported in this browser environment.');
      }

      let newStream: MediaStream | null = null;

      // Tier 1: Wide-angle native constraints for both front & back cameras in free/9:16 modes
      try {
        const videoConstraints: MediaTrackConstraints = {
          facingMode: isFrontCamera ? 'user' : 'environment',
          frameRate: { ideal: 30, max: 30 },
        };

        if (activeSize === 'free' || activeSize === '9:16') {
          // Avoid forced narrow aspectRatio or 720x1280 sensor crop so back & front cameras stay normal wide-angle
          videoConstraints.width = { max: 1280 };
          videoConstraints.height = { max: 1280 };
        } else if (activeSize === '1:1') {
          videoConstraints.aspectRatio = { ideal: 1 };
          videoConstraints.width = { ideal: 720 };
          videoConstraints.height = { ideal: 720 };
        } else if (activeSize === '4:5') {
          videoConstraints.aspectRatio = { ideal: 4 / 5 };
          videoConstraints.width = { ideal: 720 };
          videoConstraints.height = { ideal: 900 };
        } else if (activeSize === '16:9') {
          videoConstraints.aspectRatio = { ideal: 16 / 9 };
          videoConstraints.width = { ideal: 1280 };
          videoConstraints.height = { ideal: 720 };
        }

        // When Mic OFF (safe default with music), explicitly request video-only (audio: false).
        // Also skip duplicating mic capture if a dedicated micStreamRef is already live.
        const shouldRequestMicInCamera =
          !isMicMutedRef.current &&
          !(micStreamRef.current && micStreamRef.current.getAudioTracks().some((t) => t.readyState === 'live'));

        newStream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: shouldRequestMicInCamera
            ? {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                channelCount: { ideal: 1 },
              }
            : false,
        });
      } catch (err1) {
        console.warn('Tier 1 constraint failed, trying flexible fallback...', err1);
        try {
          const shouldRequestMicInCamera =
            !isMicMutedRef.current &&
            !(micStreamRef.current && micStreamRef.current.getAudioTracks().some((t) => t.readyState === 'live'));
          // Tier 2: Flexible wide-angle camera fallback without forcing sensor crop
          newStream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: isFrontCamera ? 'user' : 'environment',
              frameRate: { ideal: 30, max: 30 },
            },
            audio: shouldRequestMicInCamera ? true : false,
          });
        } catch (err2) {
          console.warn('Tier 2 failed, trying basic video...', err2);
          try {
            newStream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: isFrontCamera ? 'user' : 'environment',
                frameRate: { ideal: 30, max: 30 },
              },
              audio: false,
            });
          } catch (err3) {
            newStream = await navigator.mediaDevices.getUserMedia({
              video: {
                frameRate: { ideal: 30, max: 30 },
              },
              audio: false,
            });
          }
        }
      }

      if (newStream) {
        // Discard stale stream if component unmounted, switched to editor, or newer camera init started
        if (mySeq !== cameraInitSeqRef.current) {
          newStream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {}
          });
          return;
        }

        // Hint video track for smooth motion encoding & reset zoom (zoom: 1 or capabilities.zoom.min if supported)
        const vTrack = newStream.getVideoTracks()[0];
        if (vTrack && 'contentHint' in vTrack) {
          try {
            (vTrack as any).contentHint = 'motion';
          } catch {}
        }

        if (vTrack) {
          try {
            const caps = typeof (vTrack as any).getCapabilities === 'function'
              ? ((vTrack as any).getCapabilities() as any)
              : null;
            if (caps && caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number') {
              const resetZoom =
                1 >= caps.zoom.min && 1 <= caps.zoom.max ? 1 : caps.zoom.min;
              if (typeof (vTrack as any).applyConstraints === 'function') {
                try {
                  await (vTrack as any).applyConstraints({ advanced: [{ zoom: resetZoom }] });
                } catch {
                  try {
                    await (vTrack as any).applyConstraints({ zoom: resetZoom });
                  } catch {}
                }
              }
            }
          } catch {}
        }

        streamRef.current = newStream;
        setStream(newStream);
        attachAndPlayLiveVideo(videoLiveRef.current, newStream);
      }
    } catch (err: any) {
      if (mySeq !== cameraInitSeqRef.current) return;
      console.error('Camera Hardware Initialization Failed:', err);
      let errorMsg = 'Unable to access camera. Check device permissions or select a photo/video.';
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        errorMsg =
          'Camera access was blocked. Please allow camera permissions in browser settings, or select a photo/video from your gallery.';
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        errorMsg = 'No camera sensor was detected. You can select a photo or video from your device library.';
      } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
        errorMsg =
          'Camera sensor is currently occupied by another app. Please close other camera apps and tap "Retry Camera".';
      }
      setCameraError(errorMsg);
    } finally {
      if (pendingHardwareRequestRef.current === requestLock) {
        pendingHardwareRequestRef.current = null;
      }
      if (resolvePendingRequest) {
        resolvePendingRequest();
      }
      if (mySeq === cameraInitSeqRef.current) {
        setCameraLoading(false);
      }
    }
  }, [isFrontCamera, cleanupHardwareResources, attachAndPlayLiveVideo]);

  // Handle changing camera framing size
  const handleSelectCameraSize = (newSize: CameraSizeOption) => {
    setCameraSize(newSize);
    setShowSizeMenu(false);
    const cfg = CAMERA_SIZE_OPTIONS.find((c) => c.id === newSize);
    if (onShowToast) {
      onShowToast(`Camera size: ${cfg?.label || newSize} 📐`);
    }

    if (stream) {
      const track = stream.getVideoTracks()[0];
      if (track && typeof (track as any).applyConstraints === 'function') {
        const constraints: MediaTrackConstraints = {
          frameRate: { ideal: 30, max: 30 },
        };
        if (newSize === 'free' || newSize === '9:16') {
          constraints.width = { max: 1280 };
          constraints.height = { max: 1280 };
        } else if (newSize === '1:1') {
          constraints.aspectRatio = { ideal: 1 };
        } else if (newSize === '4:5') {
          constraints.aspectRatio = { ideal: 4 / 5 };
        } else if (newSize === '16:9') {
          constraints.aspectRatio = { ideal: 16 / 9 };
          constraints.width = { ideal: 1280 };
          constraints.height = { ideal: 720 };
        }
        (track as any).applyConstraints(constraints).catch(() => {});
      }
    }
  };

  const cycleCameraSize = () => {
    const currentIndex = CAMERA_SIZE_OPTIONS.findIndex((s) => s.id === cameraSize);
    const nextIndex = (currentIndex + 1) % CAMERA_SIZE_OPTIONS.length;
    handleSelectCameraSize(CAMERA_SIZE_OPTIONS[nextIndex].id);
  };

  useEffect(() => {
    // Only run live camera when not editing
    if (!capturedPhotoUrl && !recordedVideoUrl) {
      startCamera();
    }
    return () => {
      cleanupHardwareResources();
      if (timerRef.current) clearInterval(timerRef.current);
      if (liveTimerRef.current) clearInterval(liveTimerRef.current);
      if (pressHoldTimerRef.current) clearTimeout(pressHoldTimerRef.current);
    };
  }, [startCamera, cleanupHardwareResources, capturedPhotoUrl, recordedVideoUrl]);

  // Ensure live <video> binds srcObject & plays on loadedmetadata/canplay whenever mounted or stream updates
  useEffect(() => {
    if (!isEditing && stream && videoLiveRef.current) {
      attachAndPlayLiveVideo(videoLiveRef.current, stream);
    }
    return () => {
      if (liveVideoListenersCleanupRef.current) {
        liveVideoListenersCleanupRef.current();
        liveVideoListenersCleanupRef.current = null;
      }
    };
  }, [stream, isEditing, cameraSize, attachAndPlayLiveVideo]);

  // Live session timer tracking
  useEffect(() => {
    if (isLiveActive) {
      setLiveDurationSeconds(0);
      liveTimerRef.current = window.setInterval(() => {
        setLiveDurationSeconds((s) => s + 1);
      }, 1000);
    } else {
      if (liveTimerRef.current) {
        clearInterval(liveTimerRef.current);
        liveTimerRef.current = null;
      }
    }
    return () => {
      if (liveTimerRef.current) clearInterval(liveTimerRef.current);
    };
  }, [isLiveActive]);

  // Instantly start playback on loop when entering editor with recorded video (unmuted first so user hears baked-in song)
  useEffect(() => {
    if (recordedVideoUrl && videoEditorPreviewRef.current) {
      const vid = videoEditorPreviewRef.current;
      vid.currentTime = 0.001;
      vid.muted = false;
      vid.volume = 1.0;
      setEditorMuted(false);
      const playPromise = vid.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => setEditorPlaying(true))
          .catch(() => {
            vid.muted = true;
            setEditorMuted(true);
            vid.play().then(() => setEditorPlaying(true)).catch(() => {});
          });
      }
    }
  }, [recordedVideoUrl]);

  // Pause live webcam tracks during editor mode to prevent hardware decoder locks
  useEffect(() => {
    if (isEditing && streamRef.current) {
      streamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = false;
      });
    } else if (!isEditing && streamRef.current) {
      streamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = true;
      });
    }
  }, [isEditing]);

  // Format seconds to mm:ss
  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Smooth front/back camera flip
  const handleFlipCamera = () => {
    if (isRecording) return;
    setIsFlipping(true);
    setIsFrontCamera((prev) => !prev);
    setTimeout(() => {
      setIsFlipping(false);
    }, 350);
  };

  // Flash torch toggle
  const toggleFlash = async () => {
    const nextFlash = !isFlashOn;
    setIsFlashOn(nextFlash);
    if (stream) {
      const track = stream.getVideoTracks()[0];
      if (track && typeof (track as any).applyConstraints === 'function') {
        try {
          await (track as any).applyConstraints({
            advanced: [{ torch: nextFlash }],
          });
        } catch {
          // not supported on device
        }
      }
    }
  };

  // Center active mode in bottom swipeable bar
  useEffect(() => {
    if (modesScrollRef.current) {
      const activeBtn = modesScrollRef.current.querySelector(
        `[data-mode="${mode}"]`
      ) as HTMLElement | null;
      if (activeBtn) {
        const container = modesScrollRef.current;
        const scrollLeft =
          activeBtn.offsetLeft - container.clientWidth / 2 + activeBtn.clientWidth / 2;
        container.scrollTo({ left: scrollLeft, behavior: 'smooth' });
      }
    }
  }, [mode]);

  // Touch swipe gesture handlers to switch modes smoothly
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || isRecording) return;
    const touchEndX = e.changedTouches[0].clientX;
    const deltaX = touchEndX - touchStartXRef.current;
    const threshold = 50;

    if (Math.abs(deltaX) > threshold) {
      const currentIndex = modes.indexOf(mode);
      if (currentIndex !== -1) {
        if (deltaX < 0 && currentIndex < modes.length - 1) {
          setMode(modes[currentIndex + 1]);
        } else if (deltaX > 0 && currentIndex > 0) {
          setMode(modes[currentIndex - 1]);
        }
      }
    }
    touchStartXRef.current = null;
  };

  // Capture High-Res Photo using Offscreen Canvas with active filter baked in
  const captureHighResPhoto = () => {
    // Visual shutter flash burst
    setShowFlashBurst(true);
    setTimeout(() => setShowFlashBurst(false), 200);

    try {
      const vid = videoLiveRef.current;
      const vWidth = (vid && vid.videoWidth > 0) ? vid.videoWidth : 1080;
      const vHeight = (vid && vid.videoHeight > 0) ? vid.videoHeight : 1080;

      let targetWidth = vWidth;
      let targetHeight = vHeight;

      if (cameraSize === 'free') {
        const scale = Math.min(1, 1080 / Math.max(vWidth, vHeight));
        targetWidth = Math.max(2, Math.round(vWidth * scale));
        targetHeight = Math.max(2, Math.round(vHeight * scale));
      } else if (cameraSize === '1:1' || (mode === 'POST' && cameraSize === '9:16')) {
        targetWidth = 800;
        targetHeight = 800;
      } else if (cameraSize === '4:5') {
        targetWidth = 720;
        targetHeight = 900;
      } else if (cameraSize === '16:9') {
        targetWidth = 960;
        targetHeight = 540;
      } else {
        // 9:16
        targetWidth = 648;
        targetHeight = 1152;
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        // Fill dark background first so photo is never transparent or black
        ctx.fillStyle = '#171717';
        ctx.fillRect(0, 0, targetWidth, targetHeight);

        if (vid && vid.videoWidth > 0 && vid.videoHeight > 0) {
          const ok = renderPresetFrameToCanvas(
            ctx,
            vid,
            targetWidth,
            targetHeight,
            isFrontCamera,
            activeFilterPreset
          );
          if (!ok && activeFilterPreset.canvasFilter !== 'none') {
            setEffectFallbackNotice('Device filter fallback active — photo safely saved.');
          }
        } else {
          // Dynamic camera backdrop fallback if camera hardware frame not yet available
          const grad = ctx.createLinearGradient(0, 0, targetWidth, targetHeight);
          grad.addColorStop(0, '#f43f5e');
          grad.addColorStop(0.5, '#a855f7');
          grad.addColorStop(1, '#06b6d4');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, targetWidth, targetHeight);

          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 32px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('📸 Jhalak Shot', targetWidth / 2, targetHeight / 2);
        }

        // Convert captured photo to a persistent Base64 Data URL so image previews stay visible permanently and never turn black on reload
        const persistentDataUrl = canvas.toDataURL('image/jpeg', 0.88);
        setCapturedPhotoUrl(persistentDataUrl);

        // Also generate blob for server upload
        canvas.toBlob(
          (blob) => {
            if (blob) {
              setCapturedPhotoBlob(blob);
            }
          },
          'image/jpeg',
          0.88
        );

        setBakedFilterId(vid && vid.videoWidth > 0 && vid.videoHeight > 0 ? selectedFilter : 'normal');
        setEditorView('edit');
      }
    } catch (err) {
      console.error('Photo capture error:', err);
      // Safe fallback data URL
      const fallback = createPhotoFallbackDataUrl('Jhalak Photo 📸');
      setCapturedPhotoUrl(fallback);
      setEditorView('edit');
    }
  };

  // Select Cross-Browser Best Video MimeType (prioritize hardware-friendly vp8/h264 over heavy vp9)
  const getSupportedMimeType = (): string => {
    const types = [
      'video/webm;codecs=vp8,opus',
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/webm;codecs=h264,opus',
      'video/webm;codecs=vp8',
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4',
      'video/webm',
      'video/webm;codecs=vp9,opus',
    ];
    for (const t of types) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) {
        return t;
      }
    }
    return '';
  };

  // Stop Video Recording cleanly without blocking MediaRecorder flush
  const stopRecording = useCallback(() => {
    if (!isRecordingRef.current && (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive')) {
      return;
    }
    isRecordingRef.current = false;
    isCanvasRecordingRef.current = false;

    if (canvasRecordingAnimIdRef.current !== null) {
      cancelAnimationFrame(canvasRecordingAnimIdRef.current);
      canvasRecordingAnimIdRef.current = null;
    }
    if (
      canvasRecordingRvfcIdRef.current !== null &&
      videoLiveRef.current &&
      typeof (videoLiveRef.current as any).cancelVideoFrameCallback === 'function'
    ) {
      try {
        (videoLiveRef.current as any).cancelVideoFrameCallback(canvasRecordingRvfcIdRef.current);
      } catch {}
      canvasRecordingRvfcIdRef.current = null;
    }

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }

    // Stop backing audio/buffer/synth as soon as recording stops so it doesn't overlap the editor preview
    stopBackingBufferAndSynth();
    if (backingAudioRef.current) {
      try {
        backingAudioRef.current.pause();
      } catch {}
    }
    setIsBackingAudioPlaying(false);

    setIsRecording(false);
  }, [stopBackingBufferAndSynth]);

  // Start Video Recording with safe 720p resolution, balanced bitrate, and guaranteed music+mic muxing
  const startRecording = () => {
    if (isRecordingRef.current || isRecording || !stream) return;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') return;

    recordedChunksRef.current = [];
    setIsEffectsDrawerOpen(false);
    setShowSizeMenu(false);
    setShowSpeedMenu(false);

    // Prepare mixed audio track(s) inside user gesture:
    // Priority 1: Decoded PCM AudioBuffer -> AudioBufferSourceNode (zero CORS tainting, sample-accurate speaker + video mux!).
    // Priority 2: CORS-anonymous <audio> -> MediaElementAudioSourceNode.
    // Priority 3: Synth melody loop (if track has notes without MP3 or CDN blocked CORS).
    // If Mic ON in Mix Camera, mix backingTrack + micAudio via AudioContext destination (mic NOT routed to speakers).
    let audioTracksToRecord: MediaStreamTrack[] = [];
    const activeTrack = selectedAudioRef.current;
    const activeTrackUrl = activeTrack?.audioUrl;
    const backingEl = backingAudioRef.current;

    if (activeTrack) {
      const ctx = ensureAudioMixerContext();
      const hasLiveMicTrack = Boolean(
        !isMicMutedRef.current &&
          ((micStreamRef.current && micStreamRef.current.getAudioTracks().some((t) => t.readyState === 'live')) ||
            stream.getAudioTracks().some((t) => t.readyState === 'live'))
      );

      let backingWiredToMixer = false;

      if (
        ctx &&
        activeTrackUrl &&
        backingAudioBufferRef.current &&
        backingAudioBufferUrlRef.current === activeTrackUrl
      ) {
        backingWiredToMixer = startDecodedBackingPlayback(ctx, backingAudioBufferRef.current, 0);
      } else if (activeTrackUrl && backingEl) {
        backingEl.muted = false;
        backingEl.volume = 1.0;
        try {
          backingEl.currentTime = 0;
        } catch {}

        backingWiredToMixer = connectBackingToMixer(backingEl);

        backingEl
          .play()
          .then(() => {
            setIsBackingAudioPlaying(true);
            setIsBackingAudioBlocked(false);
          })
          .catch(() => {
            if (ctx && activeTrack.notes?.length) {
              startSynthBackingLoop(ctx, activeTrack.notes, activeTrack.tempo || 120);
            } else {
              setIsBackingAudioBlocked(true);
            }
          });

        if (!backingWiredToMixer && ctx && activeTrack.notes?.length) {
          backingWiredToMixer = startSynthBackingLoop(ctx, activeTrack.notes, activeTrack.tempo || 120);
        }
      } else if (ctx && activeTrack.notes?.length) {
        backingWiredToMixer = startSynthBackingLoop(ctx, activeTrack.notes, activeTrack.tempo || 120);
      }

      let micConnected = false;
      if (hasLiveMicTrack) {
        const micSourceStream =
          micStreamRef.current && micStreamRef.current.getAudioTracks().some((t) => t.readyState === 'live')
            ? micStreamRef.current
            : stream;
        if (backingWiredToMixer) {
          micConnected = connectMicToMixer(micSourceStream);
        } else {
          audioTracksToRecord = micSourceStream.getAudioTracks().filter((t) => t.readyState === 'live');
        }
      } else if (micGainRef.current && audioCtxRef.current) {
        try {
          micGainRef.current.gain.setValueAtTime(0, audioCtxRef.current.currentTime);
        } catch {}
      }

      if (backingWiredToMixer && mixDestRef.current) {
        if (backingGainRef.current && audioCtxRef.current) {
          try {
            backingGainRef.current.gain.setValueAtTime(
              hasLiveMicTrack && micConnected ? 0.78 : 1.0,
              audioCtxRef.current.currentTime
            );
          } catch {}
        }
        audioTracksToRecord = mixDestRef.current.stream.getAudioTracks().map((t) => {
          t.enabled = true;
          return t;
        });
      }
    } else if (!isMicMutedRef.current) {
      const micTracks =
        micStreamRef.current && micStreamRef.current.getAudioTracks().some((t) => t.readyState === 'live')
          ? micStreamRef.current.getAudioTracks().filter((t) => t.readyState === 'live')
          : stream.getAudioTracks().filter((t) => t.readyState === 'live');
      audioTracksToRecord = micTracks;
    }

    const mimeType = getSupportedMimeType();
    const vid = videoLiveRef.current;
    const hasFilter = Boolean(activeFilterPreset && activeFilterPreset.id !== 'normal');
    const needsCustomAspectCrop =
      cameraSize === '1:1' || cameraSize === '4:5' || cameraSize === '16:9';

    let recordingStream: MediaStream =
      audioTracksToRecord.length > 0 || stream.getAudioTracks().length > 0
        ? new MediaStream([...stream.getVideoTracks(), ...audioTracksToRecord])
        : stream;
    let usingCanvasPipeline = false;

    // Bypass 2D canvas re-encoding unless an active visual filter or custom crop (1:1, 4:5, 16:9) is needed.
    // Recording directly from the camera MediaStream uses native hardware encoding at steady 30 FPS.
    if (
      vid &&
      (hasFilter || needsCustomAspectCrop) &&
      typeof HTMLCanvasElement !== 'undefined' &&
      'captureStream' in HTMLCanvasElement.prototype
    ) {
      try {
        const offCanvas = document.createElement('canvas');
        const vWidth = vid.videoWidth || 720;
        const vHeight = vid.videoHeight || 1280;

        // Lightweight 540p canvas resolution keeps per-frame draw under 3ms on mobile GPUs
        let targetWidth = 540;
        let targetHeight = 960;

        if (cameraSize === '1:1') {
          targetWidth = 540;
          targetHeight = 540;
        } else if (cameraSize === '4:5') {
          targetWidth = 540;
          targetHeight = 675;
        } else if (cameraSize === '16:9') {
          targetWidth = 960;
          targetHeight = 540;
        } else if (cameraSize === 'free' && vWidth && vHeight) {
          const maxEdge = 720;
          const scale = Math.min(1, maxEdge / Math.max(vWidth, vHeight));
          targetWidth = Math.max(2, Math.round((vWidth * scale) / 2) * 2);
          targetHeight = Math.max(2, Math.round((vHeight * scale) / 2) * 2);
        }

        offCanvas.width = targetWidth;
        offCanvas.height = targetHeight;

        const ctx = offCanvas.getContext('2d', {
          alpha: false,
          desynchronized: true,
          willReadFrequently: false,
        });

        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'low';

          // Use manual captureStream(0) + requestFrame() when supported for 1:1 lockstep frame timing
          let canvasStream: MediaStream = (offCanvas as any).captureStream(0);
          let vTrack = canvasStream?.getVideoTracks()?.[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
          const useManualRequestFrame = Boolean(vTrack && typeof vTrack.requestFrame === 'function');
          if (!useManualRequestFrame) {
            if (canvasStream) {
              canvasStream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
            }
            canvasStream = (offCanvas as any).captureStream(30);
            vTrack = canvasStream?.getVideoTracks()?.[0];
          }

          if (canvasStream && vTrack) {
            if ('contentHint' in vTrack) {
              try {
                (vTrack as any).contentHint = 'motion';
              } catch {}
            }

            const combinedTracks: MediaStreamTrack[] = [vTrack];
            if (audioTracksToRecord.length > 0) {
              audioTracksToRecord.forEach((at) => combinedTracks.push(at));
            }
            canvasRecordingStreamRef.current = canvasStream;
            recordingStream = new MediaStream(combinedTracks);
            usingCanvasPipeline = true;

            isCanvasRecordingRef.current = true;
            let lastDrawTime = 0;
            const MIN_FRAME_INTERVAL_MS = 22;
            let fallbackWarned = false;

            const drawCanvasFrame = () => {
              if (!isCanvasRecordingRef.current || !vid) return;
              try {
                const ok = renderPresetFrameToCanvas(
                  ctx,
                  vid,
                  targetWidth,
                  targetHeight,
                  isFrontCamera,
                  activeFilterPreset
                );
                if (!ok && !fallbackWarned && activeFilterPreset.canvasFilter !== 'none') {
                  fallbackWarned = true;
                  setEffectFallbackNotice('Device safe fallback active for selected filter.');
                }
                if (useManualRequestFrame && vTrack?.requestFrame) {
                  vTrack.requestFrame();
                }
              } catch {}
            };

            // Draw initial frame immediately so first frame is never blank
            drawCanvasFrame();

            if (typeof (vid as any).requestVideoFrameCallback === 'function') {
              const onVideoFrame = (nowTime: DOMHighResTimeStamp) => {
                if (!isCanvasRecordingRef.current) return;
                if (nowTime - lastDrawTime >= MIN_FRAME_INTERVAL_MS) {
                  drawCanvasFrame();
                  lastDrawTime = nowTime;
                }
                canvasRecordingRvfcIdRef.current = (vid as any).requestVideoFrameCallback(onVideoFrame);
              };
              canvasRecordingRvfcIdRef.current = (vid as any).requestVideoFrameCallback(onVideoFrame);
            } else {
              const onRaf = (nowTime: number) => {
                if (!isCanvasRecordingRef.current) return;
                if (nowTime - lastDrawTime >= MIN_FRAME_INTERVAL_MS) {
                  drawCanvasFrame();
                  lastDrawTime = nowTime;
                }
                canvasRecordingAnimIdRef.current = requestAnimationFrame(onRaf);
              };
              canvasRecordingAnimIdRef.current = requestAnimationFrame(onRaf);
            }
          }
        }
      } catch (err) {
        console.warn('Canvas stream setup fallback to direct camera stream:', err);
        recordingStream =
          audioTracksToRecord.length > 0 || stream.getAudioTracks().length > 0
            ? new MediaStream([...stream.getVideoTracks(), ...audioTracksToRecord])
            : stream;
        usingCanvasPipeline = false;
      }
    }

    try {
      const vTrack = recordingStream.getVideoTracks()[0];
      if (vTrack && 'contentHint' in vTrack) {
        try {
          (vTrack as any).contentHint = 'motion';
        } catch {}
      }

      // Balanced bitrate: 1.5 Mbps for 720p native stream, 1.2 Mbps for 540p canvas stream
      const targetVideoBps = usingCanvasPipeline ? 1200000 : 1500000;
      const options: MediaRecorderOptions = {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: targetVideoBps,
        audioBitsPerSecond: 128000,
      };

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(recordingStream, options);
      } catch (errOptions) {
        console.warn('MediaRecorder with bitRate failed, fallback to default options:', errOptions);
        recorder = new MediaRecorder(recordingStream, mimeType ? { mimeType } : undefined);
      }

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      recorder.onerror = (ev) => {
        console.error('MediaRecorder runtime error:', ev);
        isRecordingRef.current = false;
        isCanvasRecordingRef.current = false;
        setIsRecording(false);
        if (onShowToast) {
          onShowToast('Recording interrupted. Please try again.');
        }
      };

      recorder.onstop = () => {
        isRecordingRef.current = false;
        isCanvasRecordingRef.current = false;

        // Capture thumbnail after MediaRecorder has stopped flushing so stop isn't delayed
        captureThumbnailRef.current();

        if (canvasRecordingStreamRef.current) {
          canvasRecordingStreamRef.current.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {}
          });
          canvasRecordingStreamRef.current = null;
        }

        const chunks = recordedChunksRef.current;
        recordedChunksRef.current = [];
        mediaRecorderRef.current = null;

        const finalType = mimeType || recorder.mimeType || 'video/webm';
        const blob = new Blob(chunks, { type: finalType });

        if (blob.size === 0) {
          setIsRecording(false);
          if (onShowToast) {
            onShowToast('Recording was too short. Hold or record a moment longer.');
          }
          return;
        }

        const elapsedSec = recordingStartTimeRef.current
          ? Math.max(1, (Date.now() - recordingStartTimeRef.current) / 1000)
          : 15;
        actualRecordedDurationRef.current = elapsedSec;

        const videoUrl = URL.createObjectURL(blob);
        resetPublishRights();
        setBakedFilterId(usingCanvasPipeline ? selectedFilter : 'normal');
        setRecordedVideoBlob(blob);
        setRecordedVideoUrl(videoUrl);
        setEditorView('edit');
        setEditorPlaying(true);
      };

      // Start without small timeslice so MediaRecorder muxes continuously in its native background thread
      // without periodic cluster-cut / JS IPC stutters, then flushes cleanly on stop().
      recorder.start();

      mediaRecorderRef.current = recorder;
      recordingStartTimeRef.current = Date.now();
      isRecordingRef.current = true;
      setIsRecording(true);
    } catch (err) {
      console.error('Failed to start MediaRecorder:', err);
      isRecordingRef.current = false;
      setIsRecording(false);
    }
  };

  // Capture canvas thumbnail from video stream
  const captureThumbnail = () => {
    const vid = videoLiveRef.current;
    if (!vid) return;
    try {
      const canvas = document.createElement('canvas');
      const vWidth = vid.videoWidth || 720;
      const vHeight = vid.videoHeight || 1280;

      let tWidth = 540;
      let tHeight = 960;

      if (cameraSize === 'free') {
        tWidth = 540;
        tHeight = Math.round(540 * (vHeight / vWidth)) || 540;
      } else if (cameraSize === '1:1') {
        tWidth = 540;
        tHeight = 540;
      } else if (cameraSize === '4:5') {
        tWidth = 540;
        tHeight = 675;
      } else if (cameraSize === '16:9') {
        tWidth = 640;
        tHeight = 360;
      }

      canvas.width = tWidth;
      canvas.height = tHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        renderPresetFrameToCanvas(
          ctx,
          vid,
          canvas.width,
          canvas.height,
          isFrontCamera,
          activeFilterPreset
        );
        const thumb = canvas.toDataURL('image/jpeg', 0.85);
        setVideoThumbnail(thumb);
      }
    } catch {
      // ignore
    }
  };

  // Real-time lightweight canvas preview overlay for Mirror & Clone spatial effects
  useEffect(() => {
    const mode = activeFilterPreset.effectMode || 'filter';
    if (isEditing || (mode !== 'mirror' && mode !== 'clone')) {
      return;
    }
    let rafId = 0;
    let active = true;
    const drawLiveOverlay = () => {
      if (!active) return;
      const vid = videoLiveRef.current;
      const cvs = liveEffectCanvasRef.current;
      if (vid && cvs && vid.videoWidth > 0 && vid.videoHeight > 0) {
        const rect = cvs.getBoundingClientRect();
        const w = Math.max(240, Math.min(540, Math.round(rect.width || 360)));
        const h = Math.max(240, Math.min(960, Math.round(rect.height || 640)));
        if (cvs.width !== w || cvs.height !== h) {
          cvs.width = w;
          cvs.height = h;
        }
        const ctx = cvs.getContext('2d');
        if (ctx) {
          try {
            renderPresetFrameToCanvas(ctx, vid, w, h, isFrontCamera, activeFilterPreset);
          } catch {
            setEffectFallbackNotice('Live preview fallback active — effect will still apply safely.');
            active = false;
            return;
          }
        }
      }
      rafId = requestAnimationFrame(drawLiveOverlay);
    };
    rafId = requestAnimationFrame(drawLiveOverlay);
    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [activeFilterPreset, isEditing, isFrontCamera]);

  // Keep editor video & backing audio volumes in sync
  useEffect(() => {
    if (videoEditorPreviewRef.current) {
      try {
        videoEditorPreviewRef.current.volume = Math.max(0, Math.min(1, editorVideoVolume));
      } catch {}
    }
  }, [editorVideoVolume, recordedVideoUrl, editorView]);

  useEffect(() => {
    if (backingAudioRef.current) {
      try {
        backingAudioRef.current.volume = Math.max(0, Math.min(1, editorMusicVolume));
      } catch {}
    }
  }, [editorMusicVolume]);

  const captureThumbnailRef = useRef(captureThumbnail);
  captureThumbnailRef.current = captureThumbnail;

  // Shutter pointer handlers
  const handleShutterPointerDown = () => {
    setIsShutterPressed(true);

    if (mode === 'POST' || mode === 'STORY') {
      if (countdownTimer > 0) {
        if (countdownIntervalRef.current !== null) {
          clearInterval(countdownIntervalRef.current);
          countdownIntervalRef.current = null;
        }
        setActiveCountdown(countdownTimer);
        let currentSec = countdownTimer;
        countdownIntervalRef.current = window.setInterval(() => {
          currentSec -= 1;
          if (currentSec <= 0) {
            if (countdownIntervalRef.current !== null) {
              clearInterval(countdownIntervalRef.current);
              countdownIntervalRef.current = null;
            }
            setActiveCountdown(null);
            captureHighResPhoto();
          } else {
            setActiveCountdown(currentSec);
          }
        }, 1000);
      } else {
        captureHighResPhoto();
      }
    } else if (mode === 'REEL') {
      if (isRecordingRef.current || isRecording) {
        justStoppedOnDownRef.current = true;
        stopRecording();
      } else {
        // Unlock AudioContext synchronously inside user gesture so speakers & mux never stay suspended/muted!
        if (selectedAudioRef.current) {
          ensureAudioMixerContext();
          if (backingAudioRef.current && selectedAudioRef.current.audioUrl) {
            backingAudioRef.current.muted = false;
            backingAudioRef.current.volume = 1.0;
          }
        }
        justStoppedOnDownRef.current = false;
        pressHoldTimerRef.current = window.setTimeout(() => {
          startRecording();
        }, 220);
      }
    }
  };

  const handleShutterPointerUp = () => {
    setIsShutterPressed(false);
    if (mode === 'REEL') {
      if (pressHoldTimerRef.current) {
        clearTimeout(pressHoldTimerRef.current);
        pressHoldTimerRef.current = null;
      }
      if (justStoppedOnDownRef.current) {
        justStoppedOnDownRef.current = false;
        return;
      }
      if (!isRecordingRef.current) {
        startRecording();
      }
    }
  };

  // Discard & Retake media
  const handleRetake = () => {
    if (recordedVideoUrl) {
      URL.revokeObjectURL(recordedVideoUrl);
    }
    if (capturedPhotoUrl) {
      URL.revokeObjectURL(capturedPhotoUrl);
    }
    setRecordedVideoUrl(null);
    setRecordedVideoBlob(null);
    setCapturedPhotoUrl(null);
    setCapturedPhotoBlob(null);
    setVideoThumbnail(null);
    setBakedFilterId('normal');
    setEffectFallbackNotice(null);
    setTextOverlays([]);
    setStickerOverlays([]);
    setActiveEditorDrawer('none');
    setEditorView('edit');
    setPostCaption('');
    setTrimStart(0);
    setTrimEnd(15);
    setEditorSpeed(1.0);
    resetPublishRights();
  };

  // Editor Video Loaded Metadata - Ensure instant playback without black frame
  const handleEditorVideoLoadedMetadata = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const vid = e.currentTarget;
    if (vid) {
      const dur =
        vid.duration && isFinite(vid.duration) && vid.duration > 0
          ? vid.duration
          : actualRecordedDurationRef.current || 15;
      setVideoDuration(dur);
      setTrimEnd(dur);
      vid.playbackRate = editorSpeed;
      const playPromise = vid.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => setEditorPlaying(true))
          .catch(() => {
            vid.muted = true;
            setEditorMuted(true);
            vid.play().then(() => setEditorPlaying(true)).catch(() => {});
          });
      }
    }
  };

  // Video Time Update (Enforce Trim looping only when trimmed)
  const handleEditorVideoTimeUpdate = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const vid = e.currentTarget;
    if (!vid) return;
    setVideoCurrentTime(vid.currentTime);
    const isTrimmed = trimStart > 0.05 || trimEnd < videoDuration - 0.15;
    if (isTrimmed) {
      if (vid.currentTime >= trimEnd || vid.ended) {
        vid.currentTime = trimStart;
        const playPromise = vid.play();
        if (playPromise !== undefined) {
          playPromise.catch(() => {});
        }
      } else if (vid.currentTime < trimStart) {
        vid.currentTime = trimStart;
      }
    }
  };

  // Toggle Video Play / Pause in Editor
  const toggleEditorPlayPause = () => {
    const vid = videoEditorPreviewRef.current;
    if (vid) {
      if (vid.paused) {
        vid.play().then(() => setEditorPlaying(true)).catch(() => {});
      } else {
        vid.pause();
        setEditorPlaying(false);
      }
    }
  };

  // Speed Adjustment in Editor
  const handleSetEditorSpeed = (spd: number) => {
    setEditorSpeed(spd);
    if (videoEditorPreviewRef.current) {
      videoEditorPreviewRef.current.playbackRate = spd;
    }
  };

  // Add Text Overlay
  const handleAddTextOverlay = () => {
    if (!newTextString.trim()) return;
    const newOverlay: TextOverlay = {
      id: `text-${Date.now()}`,
      text: newTextString.trim(),
      font: newTextFont,
      color: newTextColor,
      bgMode: newTextBgMode,
      x: 50,
      y: 40 + (textOverlays.length * 8) % 30,
    };
    setTextOverlays((prev) => [...prev, newOverlay]);
    setNewTextString('');
    setActiveEditorDrawer('none');
  };

  // Add Sticker Overlay
  const handleAddSticker = (content: string, isBadge: boolean) => {
    const newSticker: StickerOverlay = {
      id: `sticker-${Date.now()}`,
      content,
      isBadge,
      x: 50,
      y: 50 + (stickerOverlays.length * 6) % 25,
    };
    setStickerOverlays((prev) => [...prev, newSticker]);
    setActiveEditorDrawer('none');
  };

  // Dragging support for overlays
  const handleOverlayPointerDown = (id: string, e: React.PointerEvent) => {
    e.stopPropagation();
    setDraggingOverlayId(id);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleOverlayPointerMove = (id: string, e: React.PointerEvent) => {
    if (draggingOverlayId !== id || !editorViewportRef.current) return;
    const rect = editorViewportRef.current.getBoundingClientRect();
    const newX = Math.max(10, Math.min(90, ((e.clientX - rect.left) / rect.width) * 100));
    const newY = Math.max(10, Math.min(90, ((e.clientY - rect.top) / rect.height) * 100));

    setTextOverlays((prev) =>
      prev.map((item) => (item.id === id ? { ...item, x: newX, y: newY } : item))
    );
    setStickerOverlays((prev) =>
      prev.map((item) => (item.id === id ? { ...item, x: newX, y: newY } : item))
    );
  };

  const handleOverlayPointerUp = (e: React.PointerEvent) => {
    setDraggingOverlayId(null);
  };

  // Remove Overlay
  const handleRemoveTextOverlay = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setTextOverlays((prev) => prev.filter((item) => item.id !== id));
  };

  const handleRemoveStickerOverlay = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setStickerOverlays((prev) => prev.filter((item) => item.id !== id));
  };

  // Final Publish Handler (Step-by-step upload & processing; never shows immediate "done")
  const handleFinalPublish = async () => {
    if (isSharing) return;

    const now = Date.now();
    const isVideo = !!recordedVideoUrl;

    // Enforce 60s max duration safeguard before starting upload
    if (isVideo) {
      const effectiveDur = Math.max(
        0,
        trimEnd > trimStart ? trimEnd - trimStart : actualRecordedDurationRef.current || videoDuration || 0
      );
      if (effectiveDur > MAX_VIDEO_UPLOAD_DURATION_SEC + 0.1) {
        setMediaValidationError({
          title: 'Video 60 Second Se Zyada Hai',
          message: `Selected video (${formatDurationLabel(effectiveDur)}) 60 seconds limit se zyada hai.`,
          details: 'Jhalak Reels par maximum 60 seconds tak ka video hi upload ho sakta hai. Kripya video ko 60s ke andar trim karein.',
        });
        return;
      }
      if (!recordedVideoBlob && !recordedVideoUrl) {
        setMediaValidationError({
          title: 'Invalid Video File',
          message: 'Video file missing or unreadable hai. Kripya dobara valid video select karein.',
        });
        return;
      }
      if (!publishRightsConfirmed) {
        setMediaValidationError({
          title: 'Rights Confirmation Zaroori Hai',
          message: 'Publish karne se pehle Rights / Copyright Confirmation checkbox ko tick karein.',
        });
        return;
      }
    }

    setIsSharing(true);

    const newPostId = `post-cam-${now}`;
    const isPhotoCapture = !isVideo;
    const ext = isPhotoCapture ? 'jpg' : (recordedVideoBlob?.type?.includes('webm') ? 'webm' : 'mp4');
    const finalFilename = `${newPostId}.${ext}`;
    const serverStreamUrl = `/api/media/${finalFilename}`;

    const initialPermanentUrl = isVideo
      ? serverStreamUrl
      : capturedPhotoUrl && !capturedPhotoUrl.startsWith('blob:')
      ? capturedPhotoUrl
      : serverStreamUrl;

    const previewMediaUrl = isVideo
      ? recordedVideoUrl || serverStreamUrl
      : capturedPhotoUrl || createPhotoFallbackDataUrl(postCaption || 'Jhalak Post 📸');

    const author = currentUser || {
      id: 'current_user',
      username: 'bhojpuri_creator',
      name: 'Bhojpuri Creator',
      avatar: 'https://api.dicebear.com/7.x/initials/svg?seed=Creator',
      bio: '',
      postsCount: 0,
      followersCount: 0,
      followingCount: 0,
    };

    // If STORY mode: upload media first so story slides never persist ephemeral blob: URLs
    if (mode === 'STORY' && onAddStory) {
      const uploadBlob = isVideo ? recordedVideoBlob : capturedPhotoBlob;
      const storyShell: Post = {
        id: newPostId,
        userId: author.id,
        authorId: author.id,
        creatorId: author.id,
        userEmail: (author as any).email || '',
        username: author.username,
        userAvatar: author.avatar,
        mediaUrl: initialPermanentUrl,
        downloadURL: serverStreamUrl,
        thumbnailUrl: '',
        mediaType: isVideo ? 'video' : 'image',
        caption: postCaption.trim() || 'Story moment 🌟',
        tags: [],
        likesCount: 0,
        isLiked: false,
        isSaved: false,
        comments: [],
        timestamp: 'Just now',
        createdAt: now,
      };
      const abortCtrl = new AbortController();
      uploadAbortRef.current = abortCtrl;
      const storyUpload = await runStepByStepMediaUpload({
        post: storyShell,
        file: uploadBlob,
        isVideo,
        knownDurationSec: isVideo
          ? actualRecordedDurationRef.current || videoDuration || undefined
          : undefined,
        skipFirestoreSave: true,
        uploadFolder: 'stories',
        onProgress: (prog) => setUploadStepProgress(prog),
        signal: abortCtrl.signal,
      });
      uploadAbortRef.current = null;
      setUploadStepProgress(null);

      if (storyUpload.cancelled) {
        setIsSharing(false);
        return;
      }
      if (!storyUpload.success) {
        setIsSharing(false);
        const errMsg = storyUpload.error || 'Story upload complete nahi ho saka.';
        setMediaValidationError({
          title: 'Story Upload Failed',
          message: errMsg,
          details: storyUpload.errorCode
            ? `Error code: ${storyUpload.errorCode} • Supabase Storage policies aur network check karein.`
            : undefined,
        });
        if (onShowToast) onShowToast(errMsg);
        return;
      }

      onAddStory(storyUpload.mediaUrl || serverStreamUrl, isVideo ? 'video' : 'image', postCaption || 'Story moment 🌟');
      if (onShowToast) onShowToast('Story added successfully! 🌟');
      setIsSharing(false);
      onClose();
      return;
    }

    const effectiveAudio = selectedAudio
      ? `${selectedAudio.title} • ${selectedAudio.artist || 'Bhojpuri'}`
      : 'Original Audio';

    const effectiveThumbnail =
      videoThumbnail && !videoThumbnail.startsWith('blob:')
        ? videoThumbnail
        : !isVideo && initialPermanentUrl && !initialPermanentUrl.startsWith('blob:')
        ? initialPermanentUrl
        : '';

    const newPost: Post = {
      id: newPostId,
      userId: author.id,
      authorId: author.id,
      creatorId: author.id,
      userEmail: (author as any).email || '',
      username: author.username,
      userAvatar: author.avatar,
      isVerified: author.isVerified || false,
      mediaUrl: initialPermanentUrl,
      downloadURL: serverStreamUrl,
      mediaType: isVideo ? 'video' : 'image',
      thumbnailUrl: effectiveThumbnail,
      caption:
        postCaption.trim() ||
        (isVideo
          ? 'New Bhojpuri Reel! 🔥 #Jhalak #Bhojpuri'
          : 'Captured on Jhalak 📸 #Bhojpuri'),
      tags: ['Bhojpuri', 'Jhalak', selectedCategory.toLowerCase()],
      category: selectedCategory,
      likesCount: 0,
      isLiked: false,
      isSaved: false,
      comments: [],
      timestamp: 'Just now',
      filter: activeFilterPreset.name,
      audioTitle: isVideo ? effectiveAudio : undefined,
      audioArtist: isVideo ? selectedAudio?.artist || author.username : undefined,
      audioUrl: selectedAudio?.audioUrl,
      audioCover: isVideo ? selectedAudio?.coverUrl : undefined,
      createdAt: now,
      createdAtIso: new Date(now).toISOString(),
      isUserCreated: true,
    };

    let newReel: Reel | undefined = undefined;
    if (isVideo || mode === 'REEL') {
      newReel = {
        id: newPostId,
        userId: author.id,
        authorId: author.id,
        creatorId: author.id,
        userEmail: (author as any).email || '',
        username: author.username,
        userAvatar: author.avatar,
        isVerified: author.isVerified || false,
        videoUrl: initialPermanentUrl,
        downloadURL: serverStreamUrl,
        thumbnailUrl: effectiveThumbnail,
        caption: newPost.caption,
        category: selectedCategory,
        audioTitle: effectiveAudio,
        audioArtist: selectedAudio?.artist || author.username,
        audioUrl: selectedAudio?.audioUrl,
        audioCover: selectedAudio?.coverUrl,
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        isLiked: false,
        isSaved: false,
        comments: [],
        tags: newPost.tags,
        timestamp: 'Just now',
        createdAt: now,
        createdAtIso: new Date(now).toISOString(),
        isUserCreated: true,
      };
    }

    // If CameraModal is acting as a capture modal inside CreatePostModal / CreateStoryModal,
    // hand the captured media directly back so the parent runs the single step-by-step upload.
    if (!onPostCreated && ((isVideo && onCaptureVideo && recordedVideoBlob) || (!isVideo && onCapturePhoto && capturedPhotoBlob))) {
      const effectiveAudioLabel = selectedAudio
        ? `${selectedAudio.title} • ${selectedAudio.artist || 'Bhojpuri'}`
        : 'Original Audio';
      if (isVideo && onCaptureVideo && recordedVideoBlob) {
        onCaptureVideo(
          recordedVideoBlob,
          recordedVideoUrl || previewMediaUrl,
          videoThumbnail || undefined,
          effectiveAudioLabel
        );
      } else if (!isVideo && onCapturePhoto && capturedPhotoBlob) {
        onCapturePhoto(capturedPhotoBlob, capturedPhotoUrl || previewMediaUrl, capturedPhotoUrl || previewMediaUrl);
      }
      setIsSharing(false);
      onClose();
      return;
    }

    const abortController = new AbortController();
    uploadAbortRef.current = abortController;
    const uploadBlob = isVideo ? recordedVideoBlob : capturedPhotoBlob;

    setUploadStepProgress({
      step: 'validating',
      percent: 5,
      statusText: isVideo ? 'Preparing video upload...' : 'Preparing photo upload...',
      subText: 'Starting step-by-step verification',
      elapsedSec: 0,
      remainingSec: null,
      loadedBytes: 0,
      totalBytes: uploadBlob?.size || 0,
    });

    const uploadResult = await runStepByStepMediaUpload({
      post: newPost,
      file: uploadBlob,
      isVideo,
      knownDurationSec: isVideo
        ? actualRecordedDurationRef.current || videoDuration || undefined
        : undefined,
      onProgress: (prog) => setUploadStepProgress(prog),
      signal: abortController.signal,
    });

    uploadAbortRef.current = null;

    if (uploadResult.cancelled) {
      setIsSharing(false);
      setUploadStepProgress(null);
      if (onShowToast) onShowToast('Upload cancelled.');
      return;
    }

    if (!uploadResult.success) {
      setIsSharing(false);
      setUploadStepProgress(null);
      const errMsg =
        uploadResult.error || 'Video upload complete nahi ho saka. Kripya valid video (<= 60s) select karein.';
      setMediaValidationError({
        title: uploadResult.errorCode ? 'Upload Failed' : 'Video Upload Blocked',
        message: errMsg,
        details: uploadResult.errorCode
          ? `Error code: ${uploadResult.errorCode} • Check Supabase Storage policies/CORS or retry.`
          : 'Max duration: 60 seconds • Supported formats: MP4, MOV, WebM (max 100 MB).',
      });
      if (onShowToast) {
        onShowToast(errMsg);
      }
      return;
    }

    newPost.mediaUrl = uploadResult.mediaUrl;
    newPost.downloadURL = uploadResult.downloadURL;
    if (newReel) {
      newReel.videoUrl = uploadResult.mediaUrl;
      newReel.downloadURL = uploadResult.downloadURL;
    }

    setUploadStepProgress(null);
    setIsSharing(false);

    if (onPostCreated) {
      onPostCreated(newPost, newReel);
      if (onShowToast) {
        onShowToast(
          isVideo
            ? 'Reel uploaded to feed & reels! 🚀'
            : 'Post shared successfully! 📸'
        );
      }
    } else if (isVideo && onCaptureVideo && recordedVideoBlob) {
      onCaptureVideo(
        recordedVideoBlob,
        uploadResult.mediaUrl,
        videoThumbnail || undefined,
        effectiveAudio
      );
    } else if (!isVideo && onCapturePhoto && capturedPhotoBlob) {
      onCapturePhoto(capturedPhotoBlob, uploadResult.mediaUrl, uploadResult.mediaUrl);
    }

    onClose();
  };

  // Gallery fallback picker with strict 60s duration & file validity checks
  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size <= 0) {
      setMediaValidationError({
        title: 'Invalid File Selected',
        message: 'Selected file khali ya invalid hai. Kripya ek valid video (<= 60s) ya photo chunein.',
      });
      if (onShowToast) onShowToast('⚠️ Invalid or empty file selected.');
      return;
    }

    const isVideo = isSupportedVideoFile(file);
    const isImage = !isVideo && isSupportedImageFile(file);

    if (!isVideo && !isImage) {
      setMediaValidationError({
        title: 'Unsupported / Invalid File',
        message: 'Yeh file format supported nahi hai. Sirf valid video (MP4, MOV, WebM) ya photo (JPG, PNG, WebP) select karein.',
        details: 'Documents, audio-only files, ya corrupted files upload nahi kiye ja sakte.',
      });
      if (onShowToast) onShowToast('⚠️ Invalid file format. Please choose a valid video or photo.');
      return;
    }

    if (isVideo) {
      const sizeCheck = validateVideoFileSize(file, MAX_VIDEO_UPLOAD_SIZE_BYTES);
      if (!sizeCheck.valid) {
        setMediaValidationError({
          title: 'Video Size Limit Exceeded (Max 100 MB)',
          message: sizeCheck.error || `Selected video (${sizeCheck.sizeMB} MB) 100 MB limit se bada hai.`,
          details: 'Kripya 100 MB se chhota aur 60 seconds tak ka video select karein.',
        });
        if (onShowToast) onShowToast(`⚠️ Video (${sizeCheck.sizeMB} MB) exceeds 100 MB limit.`);
        return;
      }

      setIsValidatingMedia(true);
      const durationCheck = await validateVideoDuration(file, MAX_VIDEO_UPLOAD_DURATION_SEC);
      setIsValidatingMedia(false);

      if (!durationCheck.valid) {
        const isTooLong = durationCheck.reason === 'too_long';
        const durLabel = durationCheck.duration > 0 ? formatDurationLabel(durationCheck.duration) : '';
        setMediaValidationError({
          title: isTooLong ? 'Video 60 Second Se Zyada Lamba Hai' : 'Invalid / Corrupted Video File',
          message: isTooLong
            ? `Aapka video ${durLabel} ka hai. Reels upload karne ke liye maximum 60 seconds ka video allowed hai.`
            : durationCheck.error || 'Selected video file invalid ya corrupted hai aur play nahi ho sakti.',
          details: isTooLong
            ? 'Kripya 60 seconds ya usse kam length ka video select karein.'
            : 'Kripya ek valid MP4, MOV, ya WebM video file chunein.',
        });
        if (onShowToast) {
          onShowToast(
            isTooLong
              ? `⚠️ Video ${durLabel} ka hai — max 60s allowed!`
              : '⚠️ Invalid ya corrupted video file!'
          );
        }
        return;
      }

      const validDur = durationCheck.duration > 0 ? durationCheck.duration : 15;
      actualRecordedDurationRef.current = validDur;
      setVideoDuration(validDur);
      setTrimStart(0);
      setTrimEnd(Math.min(MAX_VIDEO_UPLOAD_DURATION_SEC, validDur));

      const url = URL.createObjectURL(file);
      resetPublishRights();
      setRecordedVideoBlob(file);
      setRecordedVideoUrl(url);
      setEditorView('edit');

      generateVideoThumbnail(file, 640, 1140, 0.82)
        .then((thumb) => {
          if (thumb && !thumb.startsWith('data:image/svg')) {
            setVideoThumbnail(thumb);
          }
        })
        .catch(() => {});

      if (onShowToast) {
        onShowToast(`🎬 Video ready (${formatDurationLabel(validDur)} • ${formatBytes(file.size)})`);
      }
      return;
    }

    // Image validation
    setIsValidatingMedia(true);
    const imgCheck = await validateImageFile(file);
    setIsValidatingMedia(false);

    if (!imgCheck.valid) {
      setMediaValidationError({
        title: 'Invalid / Corrupted Image File',
        message: imgCheck.error || 'Yeh photo file invalid hai. Kripya doosri valid photo select karein.',
      });
      if (onShowToast) onShowToast('⚠️ Invalid image file.');
      return;
    }

    setCapturedPhotoBlob(file);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = (reader.result as string) || URL.createObjectURL(file);
      setCapturedPhotoUrl(dataUrl);
      setEditorView('edit');
    };
    reader.onerror = () => {
      setCapturedPhotoUrl(URL.createObjectURL(file));
      setEditorView('edit');
    };
    reader.readAsDataURL(file);
  };

  const trendingHashtags = [
    '#Bhojpuri',
    '#Jhalak',
    '#BhojpuriReel',
    '#Bawaal',
    '#PawanSingh',
    '#KhesariLal',
    '#DesiVibes',
    '#Purvanchal',
    '#Superhit',
    '#Chhapra',
  ];

  const bhojpuriBadges = [
    '🔥 बवाल रील',
    '💃 कमरिया करे लपालप',
    '🪕 भोजपुरी स्टार',
    '⚡ सुपरहिट धमाका',
    '👑 राजा जी',
    '✨ जलवा बा',
    '🌟 Jhalak Vibes',
    '🎉 रंगदार भोजपुरिया',
    '🕶️ Desi Swag',
    '🚆 Chhapra to Patna',
  ];

  const popularEmojis = [
    '🔥',
    '❤️',
    '🤩',
    '💃',
    '🕺',
    '🎉',
    '👏',
    '🎬',
    '💯',
    '✨',
    '🇮🇳',
    '🎵',
    '💥',
    '😎',
    '🥳',
    '🙌',
    '⭐',
    '💣',
  ];

  const fontOptions: { id: TextOverlay['font']; name: string; styleClass: string }[] = [
    { id: 'modern', name: 'Modern', styleClass: 'font-sans font-black' },
    { id: 'classic', name: 'Classic', styleClass: 'font-serif font-bold italic' },
    {
      id: 'neon',
      name: 'Neon',
      styleClass:
        'font-mono font-black drop-shadow-[0_0_10px_rgba(236,72,153,0.9)] text-pink-300',
    },
    {
      id: 'bhojpuri',
      name: 'Bhojpuri Bold',
      styleClass:
        'font-black tracking-wider uppercase drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]',
    },
    { id: 'handwriting', name: 'Cursive', styleClass: 'font-serif italic font-extrabold' },
    { id: 'typewriter', name: 'Typewriter', styleClass: 'font-mono tracking-widest' },
  ];

  const colorOptions = [
    '#FFFFFF',
    '#FACC15',
    '#EF4444',
    '#EC4899',
    '#38BDF8',
    '#4ADE80',
    '#A855F7',
    '#F97316',
    '#000000',
  ];

  // Helper font class for overlays
  const getFontClass = (f: TextOverlay['font']) => {
    switch (f) {
      case 'modern':
        return 'font-sans font-black tracking-tight';
      case 'classic':
        return 'font-serif font-bold italic';
      case 'neon':
        return 'font-mono font-black drop-shadow-[0_0_12px_rgba(236,72,153,0.9)] text-pink-200';
      case 'bhojpuri':
        return 'font-black tracking-widest uppercase drop-shadow-[0_3px_6px_rgba(0,0,0,0.9)]';
      case 'handwriting':
        return 'font-serif italic font-extrabold';
      case 'typewriter':
        return 'font-mono tracking-widest';
      default:
        return 'font-sans font-bold';
    }
  };

  const modalContent = (
    <div
      id="instagram-camera-modal"
      className="fixed inset-0 z-50 w-full h-full overflow-hidden bg-black select-none touch-none"
      onTouchStart={isEditing ? undefined : handleTouchStart}
      onTouchEnd={isEditing ? undefined : handleTouchEnd}
    >
      {/* Hidden file input for gallery fallback */}
      <input
        type="file"
        ref={fileFallbackInputRef}
        accept="image/*,video/*"
        className="hidden"
        onChange={handleFilePicked}
      />

      {/* Hidden CORS-enabled backing audio track for playback & Web Audio mixing during recording */}
      <audio
        key={`backing-audio-${backingAudioCorsMode}`}
        ref={backingAudioRef}
        crossOrigin={backingAudioCorsMode === 'anonymous' ? 'anonymous' : undefined}
        preload="auto"
        loop
        playsInline
        className="hidden"
        onPlay={() => {
          setIsBackingAudioPlaying(true);
          setIsBackingAudioBlocked(false);
        }}
        onPause={() => setIsBackingAudioPlaying(false)}
        onError={() => {
          if (!selectedAudio?.audioUrl) return;
          if (backingAudioCorsMode === 'anonymous') {
            // Retry without crossOrigin so speaker playback still works even if a third-party server omits CORS headers
            setBackingAudioCorsMode('none');
            return;
          }
          setIsBackingAudioPlaying(false);
          setBackingAudioError('Audio load nahi ho saka. Internet ya track check karein.');
        }}
      />

      {/* Screen Shutter Flash Burst Animation */}
      {showFlashBurst && (
        <div className="absolute inset-0 bg-white z-50 pointer-events-none transition-opacity duration-200 opacity-90 animate-out fade-out" />
      )}

      {/* Countdown overlay (3... 2... 1...) */}
      {activeCountdown !== null && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/40 pointer-events-none">
          <span className="text-8xl font-black text-white drop-shadow-2xl animate-ping">
            {activeCountdown}
          </span>
        </div>
      )}

      {/* ======================================================== */}
      {/* SECTION 1: TRUE FULLSCREEN LIVE CAMERA STREAM (inset-0)  */}
      {/* ======================================================== */}
      {!isEditing && (
        <>
          {/* Live Camera Video Viewport (fixed inset-0 w-full h-full; prevent front camera over-zoom/crop) */}
          <div className="fixed inset-0 w-full h-full overflow-hidden bg-black z-0 pointer-events-none">
            {cameraSize === 'free' || cameraSize === '9:16' ? (() => {
              let previewObjectFit: 'cover' | 'contain' = isFrontCamera ? 'contain' : 'cover';
              const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
              const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
              if (liveVideoDimensions && liveVideoDimensions.width > 0 && liveVideoDimensions.height > 0 && vw > 0 && vh > 0) {
                const streamAspect = liveVideoDimensions.width / liveVideoDimensions.height;
                const viewportAspect = vw / vh;
                const cropFactor = Math.max(streamAspect / viewportAspect, viewportAspect / streamAspect);
                previewObjectFit = cropFactor > 1.28 ? 'contain' : 'cover';
              }
              const frontObjectFit = previewObjectFit;
              return (
                <video
                  ref={videoLiveRef}
                  playsInline
                  webkit-playsinline="true"
                  controlsList="nodownload"
                  autoPlay
                  muted
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    objectFit: frontObjectFit,
                    transform: `${isFrontCamera ? 'scaleX(-1) ' : ''}scale(${activeFilterPreset.previewScale || 1}) translateZ(0)`,
                    willChange: isRecording ? 'transform' : 'auto',
                  }}
                  className={`w-full h-full ${frontObjectFit === 'contain' ? 'object-contain' : 'object-cover'} ${
                    isFlipping ? 'opacity-50' : 'opacity-100'
                  } ${activeFilterPreset.cssClass}`}
                />
              );
            })() : (
              <div className="w-full h-full flex items-center justify-center">
                <div
                  className={`relative overflow-hidden ${
                    cameraSize === '1:1'
                      ? 'w-full max-w-[min(100vw,100vh)] aspect-square shadow-2xl'
                      : cameraSize === '4:5'
                      ? 'h-full max-h-full aspect-[4/5] shadow-2xl'
                      : 'w-full max-w-full aspect-video shadow-2xl'
                  }`}
                >
                  <video
                    ref={videoLiveRef}
                    playsInline
                    webkit-playsinline="true"
                    controlsList="nodownload"
                    autoPlay
                    muted
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      transform: `${isFrontCamera ? 'scaleX(-1) ' : ''}scale(${activeFilterPreset.previewScale || 1}) translateZ(0)`,
                      willChange: isRecording ? 'transform' : 'auto',
                    }}
                    className={`w-full h-full object-cover ${
                      isFlipping ? 'opacity-50' : 'opacity-100'
                    } ${activeFilterPreset.cssClass}`}
                  />
                  {/* Framing Border & Out-of-bounds Mask for fixed aspect ratios (1:1, 4:5, 16:9) */}
                  <div className="absolute inset-0 border-2 border-white/35 pointer-events-none shadow-[0_0_0_9999px_rgba(0,0,0,0.65)]" />
                </div>
              </div>
            )}

            {/* Live spatial effect overlay for Mirror / Clone 2x */}
            {(activeFilterPreset.effectMode === 'mirror' || activeFilterPreset.effectMode === 'clone') && (
              <canvas
                ref={liveEffectCanvasRef}
                className="fixed inset-0 w-full h-full object-cover pointer-events-none z-[5]"
              />
            )}

            {/* Fisheye lens radial vignette overlay */}
            {activeFilterPreset.effectMode === 'fisheye' && (
              <div
                className="fixed inset-0 pointer-events-none z-[6]"
                style={{
                  background:
                    'radial-gradient(circle at center, rgba(0,0,0,0) 44%, rgba(0,0,0,0.28) 76%, rgba(0,0,0,0.78) 100%)',
                }}
              />
            )}
          </div>

          {/* 3x3 Grid Overlay */}
          {showGrid && (
            <div className="fixed inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none z-10">
              <div className="border-r border-b border-white/20" />
              <div className="border-r border-b border-white/20" />
              <div className="border-b border-white/20" />
              <div className="border-r border-b border-white/20" />
              <div className="border-r border-b border-white/20" />
              <div className="border-b border-white/20" />
              <div className="border-r border-b border-white/20" />
              <div className="border-r border-b border-white/20" />
              <div />
            </div>
          )}

          {/* Error or Fallback View */}
          {cameraError && (
            <div className="fixed inset-0 z-40 bg-neutral-900/95 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center text-white">
              <div className="w-16 h-16 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center mb-4">
                <AlertCircle className="w-8 h-8" />
              </div>
              <h3 className="font-bold text-lg mb-2">Camera Access Notice</h3>
              <p className="text-xs text-neutral-300 max-w-sm mb-6 leading-relaxed">
                {cameraError}
              </p>
              <div className="flex flex-col sm:flex-row gap-3 w-full max-w-xs">
                <button
                  type="button"
                  onClick={() => startCamera()}
                  disabled={cameraLoading}
                  className="flex-1 py-3 px-4 rounded-xl bg-white text-black font-semibold text-xs flex items-center justify-center gap-2 hover:bg-neutral-200 transition active:scale-95 cursor-pointer shadow-lg"
                >
                  <RefreshCw className={`w-4 h-4 ${cameraLoading ? 'animate-spin' : ''}`} />
                  <span>{cameraLoading ? 'Connecting...' : 'Retry Camera'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileFallbackInputRef.current?.click()}
                  className="flex-1 py-3 px-4 rounded-xl bg-neutral-800 text-white font-semibold text-xs flex items-center justify-center gap-2 hover:bg-neutral-700 transition active:scale-95 border border-white/20 cursor-pointer shadow-lg"
                >
                  <Upload className="w-4 h-4" />
                  <span>Select Media</span>
                </button>
              </div>
            </div>
          )}

          {/* LIVE MODE: Real Active Camera Preview */}
          {mode === 'LIVE' && (
            <div className="fixed top-20 inset-x-4 z-20 flex flex-col items-center pointer-events-none">
              <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-black/60 border border-white/25 backdrop-blur-md text-white shadow-xl">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    isLiveActive ? 'bg-red-500 animate-ping' : 'bg-emerald-400'
                  }`}
                />
                <span className="font-bold text-xs tracking-wider">
                  {isLiveActive ? 'LIVE ON AIR' : 'LIVE READY • ACTIVE SENSOR'}
                </span>
              </div>

              {isLiveActive && (
                <div className="mt-3 flex items-center gap-3 px-3 py-1.5 rounded-full bg-black/70 text-white text-xs font-semibold backdrop-blur-md border border-white/20 shadow-lg">
                  <span className="font-mono text-red-400 font-bold">
                    {formatTimer(liveDurationSeconds)}
                  </span>
                  <span className="text-white/40">•</span>
                  <div className="flex items-center gap-1 text-emerald-400">
                    <Wifi className="w-3.5 h-3.5" />
                    <span className="text-[11px]">1080p 60fps</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* OVERLAY 1: Clean Top Bar (Hidden during recording to minimize UI/GPU overhead) */}
          {!isRecording && (
            <div className="fixed top-0 inset-x-0 z-30 flex items-center justify-between p-4 pt-safe pointer-events-auto">
              {/* Close camera button ('X') */}
              <button
                type="button"
                id="close-camera-modal-btn"
                onClick={onClose}
                aria-label="Close camera"
                className="p-2.5 rounded-full bg-black/50 hover:bg-black/75 text-white transition active:scale-95 border border-white/10 cursor-pointer shadow-lg shrink-0"
                title="Close Camera"
              >
                <X className="w-6 h-6" />
              </button>

              {/* Active Audio Pill: Clean "Add Audio" in normal camera, "Mix: <song>" with exit button in Mix Camera */}
              {(mode === 'REEL' || isMixCamera) && (
                <div className="flex items-center gap-1 max-w-[62vw] sm:max-w-[290px]">
                  <button
                    type="button"
                    id="camera-top-audio-pill"
                    onClick={() => setIsAudioDrawerOpen(true)}
                    className={`min-w-0 min-h-[40px] px-3.5 py-1.5 rounded-full backdrop-blur-md border text-white text-xs font-semibold flex items-center gap-2 shadow-lg transition active:scale-95 cursor-pointer ${
                      isMixCamera
                        ? 'bg-rose-600/80 hover:bg-rose-600 border-rose-300/40'
                        : 'bg-black/60 hover:bg-black/80 border-white/20'
                    }`}
                    title={isMixCamera ? 'Change Mix track' : 'Pick a song to Mix'}
                  >
                    <Music className={`w-3.5 h-3.5 flex-shrink-0 ${isBackingAudioPlaying ? 'text-emerald-300 animate-pulse' : 'text-rose-300'}`} />
                    <span className="truncate">
                      {selectedAudio ? `Mix: ${selectedAudio.title}` : 'Add Audio'}
                    </span>
                  </button>
                  {isMixCamera && (
                    <button
                      type="button"
                      id="camera-exit-mix-btn"
                      onClick={handleExitMixMode}
                      aria-label="Exit Mix mode"
                      title="Remove Mix song & return to normal camera"
                      className="w-8 h-8 rounded-full bg-black/65 hover:bg-black/85 border border-white/20 text-white flex items-center justify-center shrink-0 transition active:scale-90 cursor-pointer shadow-lg"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {/* Flashlight button */}
              <button
                type="button"
                id="camera-flash-toggle-btn"
                onClick={toggleFlash}
                aria-label={isFlashOn ? 'Turn off flash' : 'Turn on flash'}
                className={`p-2.5 rounded-full border transition active:scale-95 cursor-pointer shadow-lg shrink-0 ${
                  isFlashOn
                    ? 'bg-amber-400 text-black border-amber-300'
                    : 'bg-black/50 text-white border-white/10 hover:bg-black/75'
                }`}
                title={isFlashOn ? 'Turn off flash' : 'Turn on flash'}
              >
                {isFlashOn ? <Zap className="w-6 h-6 fill-black" /> : <ZapOff className="w-6 h-6" />}
              </button>
            </div>
          )}

          {/* Contextual Audio Status Badges (ONLY shown in Mix Camera mode) */}
          {!isEditing && isMixCamera && (
            <div className="fixed top-[68px] inset-x-0 z-30 flex flex-col items-center gap-1.5 px-4 pointer-events-none">
              {selectedAudio?.audioUrl && isBackingAudioBlocked && (
                <button
                  type="button"
                  id="camera-tap-play-music-btn"
                  onClick={handlePlayBackingAudioManually}
                  className="pointer-events-auto px-3.5 py-1.5 rounded-full bg-rose-600/95 hover:bg-rose-500 text-white text-[11px] font-bold flex items-center gap-1.5 shadow-xl border border-rose-300/40 active:scale-95 transition cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Tap to Play Music</span>
                </button>
              )}
              {!isMicMuted && (
                <div
                  id="camera-headphones-tip"
                  className="px-3 py-1 rounded-full bg-amber-500/90 text-black text-[10px] font-bold flex items-center gap-1.5 shadow-lg border border-amber-200/60"
                >
                  <Headphones className="w-3 h-3 shrink-0" />
                  <span>Echo kam karne ke liye headphones lagayein</span>
                </div>
              )}
              {selectedAudio?.audioUrl && backingAudioError && (
                <div className="px-3 py-1 rounded-full bg-neutral-900/90 text-rose-300 text-[10px] font-semibold flex items-center gap-1.5 shadow-lg border border-rose-500/40">
                  <AlertCircle className="w-3 h-3 shrink-0" />
                  <span>{backingAudioError}</span>
                </div>
              )}
            </div>
          )}

          {/* OVERLAY 2: Left Side Clean Toolbar (Hidden during recording) */}
          {!isRecording && (
            <div className="fixed left-3 sm:left-5 top-20 z-30 flex flex-col items-center gap-3 pointer-events-auto">
              {/* Effects Drawer Button (Live Filters: Trending & Appearance) */}
              <button
                type="button"
                id="camera-effects-drawer-btn"
                onClick={() => setIsEffectsDrawerOpen((prev) => !prev)}
                className={`w-10 h-10 rounded-full border flex items-center justify-center transition active:scale-90 shadow-xl cursor-pointer ${
                  isEffectsDrawerOpen || selectedFilter !== 'normal'
                    ? 'bg-gradient-to-tr from-amber-400 via-rose-500 to-purple-600 border-rose-300 text-white ring-2 ring-rose-400/50 shadow-rose-500/30'
                    : 'bg-black/55 hover:bg-black/80 border-white/20 text-white'
                }`}
                title="Effects (Trending & Appearance Filters)"
              >
                <Sparkles className="w-5 h-5 text-amber-300" />
              </button>
            </div>
          )}

          {/* OVERLAY 2B: Mic ON / OFF Toggle — ONLY visible inside Mix Camera (hidden on clean original camera) */}
          {isMixCamera && (
            <div className="fixed right-3 sm:right-5 top-20 z-30 flex flex-col items-center gap-1.5 pointer-events-auto">
              <button
                type="button"
                id="camera-mic-toggle-btn"
                onClick={handleToggleMic}
                aria-label={isMicMuted ? 'Turn microphone ON' : 'Turn microphone OFF'}
                className={`px-2.5 py-2 rounded-2xl border flex flex-col items-center justify-center gap-0.5 transition active:scale-90 shadow-xl cursor-pointer backdrop-blur-md min-w-[56px] ${
                  isMicMuted
                    ? 'bg-black/65 hover:bg-black/85 border-white/25 text-white'
                    : 'bg-emerald-600/90 hover:bg-emerald-500 border-emerald-300/60 text-white ring-2 ring-emerald-400/40'
                }`}
                title={
                  isMicMuted
                    ? 'Mic OFF: Lip-sync mode (sirf music track record hoga)'
                    : 'Mic ON: Music + Mic dono mix honge'
                }
              >
                {isMicMuted ? (
                  <MicOff className="w-4 h-4 text-rose-300" />
                ) : (
                  <Mic className="w-4 h-4 text-white" />
                )}
                <span className="text-[9px] font-black tracking-wide leading-none">
                  {isMicMuted ? 'Mic OFF' : 'Mic ON'}
                </span>
              </button>
              {!isRecording && (
                <span className="text-[9px] font-semibold px-2 py-0.5 rounded-full bg-black/60 text-white/80 border border-white/15 backdrop-blur-sm">
                  {isMicMuted ? 'Lip-sync' : 'Music + Mic'}
                </span>
              )}
            </div>
          )}

          {/* EFFECTS DRAWER (Search, Saved, Trending, Reels & Appearance Effects) */}
          {isEffectsDrawerOpen && (
            <div
              id="camera-effects-drawer"
              className="fixed inset-x-0 bottom-0 z-40 bg-neutral-950/95 backdrop-blur-2xl border-t border-white/15 rounded-t-3xl pt-3 pb-safe pb-6 px-4 shadow-[0_-15px_35px_rgba(0,0,0,0.85)] pointer-events-auto animate-in slide-in-from-bottom duration-300 max-h-[70vh] flex flex-col"
            >
              {/* Drawer Handle */}
              <div className="w-12 h-1 bg-white/25 rounded-full mx-auto mb-3" />

              {/* Drawer Header */}
              <div className="flex items-center justify-between pb-3 border-b border-white/10 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-amber-400 via-rose-500 to-purple-600 flex items-center justify-center shadow-lg">
                    <Sparkles className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-white tracking-wide flex items-center gap-1.5">
                      <span>Effects</span>
                    </h3>
                    <p className="text-[11px] text-white/60">
                      Active: <span className="text-rose-400 font-bold">{activeFilterPreset.name}</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {selectedFilter !== 'normal' && (
                    <button
                      type="button"
                      id="effects-reset-btn"
                      onClick={() => {
                        setSelectedFilter('normal');
                        setEffectFallbackNotice(null);
                        if (onShowToast) onShowToast('Effect removed');
                      }}
                      className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white/80 text-xs font-semibold transition cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsEffectsDrawerOpen(false)}
                    className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
                    aria-label="Close Effects Drawer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Search Bar */}
              <div className="relative pt-3 shrink-0">
                <Search className="w-4 h-4 text-white/45 absolute left-3 top-[22px] pointer-events-none" />
                <input
                  id="effects-search-input"
                  type="text"
                  value={effectsSearchQuery}
                  onChange={(e) => setEffectsSearchQuery(e.target.value)}
                  placeholder="Search effects (Mirror, Fisheye, Zoom, HDR...)"
                  className="w-full bg-neutral-900 border border-white/15 rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder-white/40 focus:outline-hidden focus:border-rose-500"
                />
                {effectsSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setEffectsSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-[20px] p-0.5 rounded-full bg-white/10 text-white/70 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Category Switcher Tabs: Trending | Reels | Appearance | Saved */}
              {!effectsSearchQuery.trim() && (
                <div className="flex items-center gap-1.5 py-2.5 overflow-x-auto no-scrollbar shrink-0">
                  <button
                    type="button"
                    id="effects-tab-trending-btn"
                    onClick={() => setEffectsTab('trending')}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition whitespace-nowrap flex items-center gap-1 cursor-pointer shrink-0 ${
                      effectsTab === 'trending'
                        ? 'bg-gradient-to-r from-amber-500 to-rose-500 text-white shadow-md ring-1 ring-white/25'
                        : 'bg-neutral-900 text-neutral-400 hover:text-white border border-white/10'
                    }`}
                  >
                    <span>Trending</span>
                  </button>

                  <button
                    type="button"
                    id="effects-tab-reels-btn"
                    onClick={() => setEffectsTab('reels')}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition whitespace-nowrap flex items-center gap-1 cursor-pointer shrink-0 ${
                      effectsTab === 'reels'
                        ? 'bg-gradient-to-r from-sky-500 to-indigo-600 text-white shadow-md ring-1 ring-white/25'
                        : 'bg-neutral-900 text-neutral-400 hover:text-white border border-white/10'
                    }`}
                  >
                    <span>Reels</span>
                  </button>

                  <button
                    type="button"
                    id="effects-tab-appearance-btn"
                    onClick={() => setEffectsTab('appearance')}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition whitespace-nowrap flex items-center gap-1 cursor-pointer shrink-0 ${
                      effectsTab === 'appearance'
                        ? 'bg-gradient-to-r from-rose-500 to-purple-600 text-white shadow-md ring-1 ring-white/25'
                        : 'bg-neutral-900 text-neutral-400 hover:text-white border border-white/10'
                    }`}
                  >
                    <span>Appearance</span>
                  </button>

                  <button
                    type="button"
                    id="effects-tab-saved-btn"
                    onClick={() => setEffectsTab('saved')}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition whitespace-nowrap flex items-center gap-1 cursor-pointer shrink-0 ${
                      effectsTab === 'saved'
                        ? 'bg-gradient-to-r from-amber-400 to-pink-500 text-white shadow-md ring-1 ring-white/25'
                        : 'bg-neutral-900 text-neutral-400 hover:text-white border border-white/10'
                    }`}
                  >
                    <Bookmark className={`w-3 h-3 ${effectsTab === 'saved' ? 'fill-white' : ''}`} />
                    <span>Saved ({savedEffectIds.length})</span>
                  </button>
                </div>
              )}

              {/* Safe Fallback Notice */}
              {effectFallbackNotice && (
                <div className="mb-2 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-200 text-[11px] flex items-center gap-1.5 shrink-0">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{effectFallbackNotice}</span>
                </div>
              )}

              {/* Effects Cards Grid */}
              <div className="flex-1 overflow-y-auto pr-1 py-1">
                {displayedEffects.length === 0 ? (
                  <div className="py-10 text-center flex flex-col items-center justify-center gap-2 text-neutral-400">
                    <Bookmark className="w-7 h-7 opacity-40" />
                    <p className="text-xs font-medium">
                      {effectsSearchQuery.trim()
                        ? `No effects match "${effectsSearchQuery}"`
                        : 'No saved effects yet. Tap the bookmark icon on any effect.'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                    {displayedEffects.map((filter) => {
                      const isSelected = selectedFilter === filter.id;
                      const isSaved = savedEffectIds.includes(filter.id);
                      return (
                        <div
                          key={filter.id}
                          role="button"
                          tabIndex={0}
                          id={`effect-card-${filter.id}`}
                          onClick={() => {
                            setSelectedFilter(filter.id);
                            setEffectFallbackNotice(null);
                            if (onShowToast) onShowToast(`${filter.name} applied`);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedFilter(filter.id);
                              setEffectFallbackNotice(null);
                              if (onShowToast) onShowToast(`${filter.name} applied`);
                            }
                          }}
                          className={`relative p-2.5 rounded-2xl flex flex-col items-center gap-1.5 transition-all text-center cursor-pointer border ${
                            isSelected
                              ? 'bg-white/15 border-rose-400 ring-2 ring-rose-500/50 scale-[1.02] shadow-xl'
                              : 'bg-neutral-900/70 border-white/10 hover:bg-white/10 hover:border-white/20'
                          }`}
                        >
                          {/* Bookmark / Save toggle (proper sibling button) */}
                          {filter.id !== 'normal' && (
                            <button
                              type="button"
                              onClick={(e) => toggleSaveEffect(filter.id, e)}
                              aria-label={isSaved ? 'Remove from saved' : 'Save effect'}
                              className={`absolute top-1.5 right-1.5 p-1 rounded-full transition cursor-pointer ${
                                isSaved
                                  ? 'bg-amber-500/25 text-amber-300'
                                  : 'bg-black/40 text-white/50 hover:text-white'
                              }`}
                            >
                              <Bookmark className={`w-3 h-3 ${isSaved ? 'fill-amber-300' : ''}`} />
                            </button>
                          )}

                          {/* Effect Icon Bubble */}
                          <div
                            className={`w-12 h-12 rounded-full flex items-center justify-center shadow-lg transition-transform ${
                              isSelected ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-neutral-950' : ''
                            } ${filter.bubbleClass}`}
                          >
                            {isSelected ? (
                              <Check className="w-5 h-5 text-white stroke-[3]" />
                            ) : (
                              renderPresetIcon(filter, 'w-5 h-5 text-white/90')
                            )}
                          </div>

                          {/* Filter Name */}
                          <span
                            className={`text-[11px] leading-tight font-bold line-clamp-1 ${
                              isSelected ? 'text-white' : 'text-neutral-200'
                            }`}
                          >
                            {filter.name}
                          </span>

                          {/* Tag label */}
                          <span
                            className={`text-[9px] px-1.5 py-0.5 rounded-full ${
                              isSelected
                                ? 'bg-rose-500/40 text-rose-200 font-bold'
                                : 'bg-white/5 text-neutral-400'
                            }`}
                          >
                            {filter.tag}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* OVERLAY 3: Transparent Bottom Controls (Shutter, Gallery, Flip & Tabs) */}
          <div className={`fixed bottom-0 inset-x-0 z-30 flex flex-col items-center pb-safe pb-6 pt-12 px-4 pointer-events-auto ${isRecording ? '' : 'bg-gradient-to-t from-black/85 via-black/35 to-transparent'}`}>
            {/* Shutter Dock Row: [Gallery (Bottom-Left) | Big White Round Record Button (Center) | Camera Flip (Bottom-Right)] */}
            <div className="w-full max-w-sm flex items-center justify-between px-6 mb-3">
              {/* Bottom-Left: Gallery Thumbnail Picker */}
              <button
                type="button"
                id="camera-gallery-picker-btn"
                onClick={() => fileFallbackInputRef.current?.click()}
                disabled={isRecording}
                className={`w-12 h-12 rounded-xl bg-neutral-900/80 border border-white/30 flex items-center justify-center text-white hover:bg-neutral-800 transition active:scale-90 shadow-xl overflow-hidden cursor-pointer ${
                  isRecording ? 'opacity-0 pointer-events-none' : ''
                }`}
                title="Choose from Gallery"
              >
                <ImageIcon className="w-6 h-6 text-white/90" />
              </button>

              {/* Center: Bada Safed Gol Record Button */}
              {mode === 'LIVE' ? (
                <button
                  type="button"
                  id="live-session-toggle-btn"
                  onClick={() => setIsLiveActive((prev) => !prev)}
                  className={`px-5 py-3 rounded-full font-bold text-xs tracking-wider flex items-center gap-2 shadow-2xl transition-all duration-200 active:scale-95 cursor-pointer border ${
                    isLiveActive
                      ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-400 animate-pulse'
                      : 'bg-white hover:bg-neutral-100 text-black border-white'
                  }`}
                >
                  <Radio className="w-4 h-4" />
                  <span>{isLiveActive ? 'End Live Session' : 'Start Live Session'}</span>
                </button>
              ) : (
                <div className="relative flex items-center justify-center">
                  {/* Isolated Recording Timer & Circular Progress Ring */}
                  <RecordingTimerAndRing
                    isRecording={isRecording}
                    maxRecordingSeconds={maxRecordingSeconds}
                    onMaxDurationReached={stopRecording}
                  />

                  <button
                    type="button"
                    id="instagram-shutter-btn"
                    onPointerDown={handleShutterPointerDown}
                    onPointerUp={handleShutterPointerUp}
                    onPointerLeave={() => {
                      setIsShutterPressed(false);
                      if (pressHoldTimerRef.current) {
                        clearTimeout(pressHoldTimerRef.current);
                        pressHoldTimerRef.current = null;
                      }
                    }}
                    aria-label={
                      isRecording
                        ? 'Stop recording'
                        : mode === 'REEL'
                        ? 'Tap to start recording, or hold'
                        : 'Tap to capture photo'
                    }
                    className={`relative w-[86px] h-[86px] rounded-full flex items-center justify-center transition-transform duration-150 focus:outline-hidden cursor-pointer ${
                      isShutterPressed || isRecording ? 'scale-105' : 'active:scale-95'
                    }`}
                  >
                    {/* Bada Safed Gol Outer Ring */}
                    <div
                      className={`absolute inset-0 rounded-full border-[4px] transition-all duration-200 ${
                        isRecording
                          ? 'border-red-500 scale-105'
                          : 'border-white/95 shadow-2xl hover:border-white'
                      }`}
                    />

                    {/* Bada Safed Gol Inner White Button */}
                    <div
                      className={`flex items-center justify-center ${
                        isRecording
                          ? 'w-8 h-8 rounded-lg bg-red-500'
                          : isShutterPressed
                          ? 'w-[62px] h-[62px] rounded-full bg-white scale-90 transition-all duration-150'
                          : 'w-[70px] h-[70px] rounded-full bg-white hover:bg-neutral-100 shadow-inner transition-all duration-150'
                      }`}
                    >
                      {mode === 'REEL' && !isRecording && (
                        <div className="w-4 h-4 rounded-full bg-red-500/20 flex items-center justify-center">
                          <div className="w-2.5 h-2.5 rounded-full bg-red-600" />
                        </div>
                      )}
                    </div>
                  </button>
                </div>
              )}

              {/* Bottom-Right: Camera Flip Icon */}
              <button
                type="button"
                id="camera-flip-btn"
                onClick={handleFlipCamera}
                disabled={isRecording}
                className={`w-12 h-12 rounded-full bg-black/55 hover:bg-black/80 border border-white/30 flex items-center justify-center text-white shadow-xl transition active:scale-90 cursor-pointer ${
                  isRecording ? 'opacity-0 pointer-events-none' : ''
                }`}
                title="Flip Camera (Front/Back)"
              >
                <RefreshCw
                  className={`w-6 h-6 transition-transform duration-300 ${
                    isFlipping ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            {/* Sabse Neeche Menu: POST | REEL | LIVE (Hidden during recording to reduce layout/paint load) */}
            {!isRecording && (
              <div
                ref={modesScrollRef}
                className="w-full flex items-center justify-center gap-5 sm:gap-7 overflow-x-auto no-scrollbar py-2 px-6 cursor-pointer"
              >
                {modes.map((m, idx, arr) => {
                  const isActive = mode === m;
                  const isReel = m === 'REEL';
                  return (
                    <React.Fragment key={m}>
                      <button
                        type="button"
                        data-mode={m}
                        onClick={() => {
                          if (!isRecording) setMode(m);
                        }}
                        className={`relative px-2 py-1 transition-all duration-200 flex flex-col items-center cursor-pointer ${
                          isActive
                            ? 'text-white font-black scale-110 drop-shadow-md'
                            : isReel
                            ? 'text-white font-black opacity-95'
                            : 'text-white/50 hover:text-white/80 font-bold'
                        } text-xs tracking-widest`}
                      >
                        <span className={isReel ? 'font-black tracking-widest' : ''}>{m}</span>
                        {isActive && (
                          <span className="w-1.5 h-1.5 rounded-full bg-white mt-1 shadow-xs" />
                        )}
                      </button>
                      {idx < arr.length - 1 && (
                        <span className="text-white/30 text-xs font-light select-none">|</span>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* ======================================================== */}
      {/* SECTION 2: POST-RECORDING VIDEO / MEDIA EDITOR SCREEN     */}
      {/* ======================================================== */}
      {isEditing && (
        <div
          ref={editorViewportRef}
          onPointerUp={handleOverlayPointerUp}
          className="fixed inset-0 w-full h-full flex flex-col justify-between overflow-hidden bg-black"
        >
          {/* MEDIA BACKGROUND LOOP */}
          <div
            className={`absolute inset-0 w-full h-full overflow-hidden bg-black cursor-pointer ${
              cameraSize === 'free' || cameraSize === '9:16'
                ? ''
                : 'flex items-center justify-center'
            }`}
            onClick={toggleEditorPlayPause}
          >
            {/* Lightweight static thumbnail backdrop instead of decoding a second video */}
            {cameraSize !== 'free' && cameraSize !== '9:16' && (videoThumbnail || capturedPhotoUrl) && (
              <div className="absolute inset-0 overflow-hidden pointer-events-none opacity-25 blur-2xl scale-110">
                <img
                  src={capturedPhotoUrl || videoThumbnail!}
                  alt=""
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            {recordedVideoUrl ? (
              <video
                ref={videoEditorPreviewRef}
                src={recordedVideoUrl}
                poster={videoThumbnail || undefined}
                preload="auto"
                playsInline
                webkit-playsinline="true"
                controlsList="nodownload"
                autoPlay
                loop
                muted={editorMuted}
                onLoadedMetadata={handleEditorVideoLoadedMetadata}
                onPlay={() => setEditorPlaying(true)}
                onPause={() => setEditorPlaying(false)}
                onTimeUpdate={handleEditorVideoTimeUpdate}
                style={{
                  transform: `scale(${shouldApplyEditorOverlay ? activeFilterPreset.previewScale || 1 : 1})`,
                }}
                className={`${
                  cameraSize === 'free' || cameraSize === '9:16'
                    ? 'absolute inset-0 w-full h-full object-cover'
                    : cameraSize === '1:1'
                    ? 'w-full max-w-[min(100vw,100vh)] aspect-square object-cover shadow-2xl'
                    : cameraSize === '4:5'
                    ? 'h-full max-h-full aspect-[4/5] object-cover shadow-2xl'
                    : 'w-full max-w-full aspect-video object-cover shadow-2xl'
                } transition-all duration-200 ${shouldApplyEditorOverlay ? activeFilterPreset.cssClass : ''}`}
              />
            ) : capturedPhotoUrl ? (
              <img
                src={capturedPhotoUrl}
                alt="Captured review"
                style={{
                  transform: `scale(${shouldApplyEditorOverlay ? activeFilterPreset.previewScale || 1 : 1})`,
                }}
                className={`${
                  cameraSize === 'free' || cameraSize === '9:16'
                    ? 'absolute inset-0 w-full h-full object-cover'
                    : cameraSize === '1:1'
                    ? 'w-full max-w-[min(100vw,100vh)] aspect-square object-cover shadow-2xl'
                    : cameraSize === '4:5'
                    ? 'h-full max-h-full aspect-[4/5] object-cover shadow-2xl'
                    : 'w-full max-w-full aspect-video object-cover shadow-2xl'
                } ${shouldApplyEditorOverlay ? activeFilterPreset.cssClass : ''}`}
              />
            ) : null}

            {/* Editor Fisheye radial lens vignette (skip if already baked during capture) */}
            {shouldApplyEditorOverlay && activeFilterPreset.effectMode === 'fisheye' && (
              <div
                className="absolute inset-0 pointer-events-none z-10"
                style={{
                  background:
                    'radial-gradient(circle at center, rgba(0,0,0,0) 44%, rgba(0,0,0,0.28) 76%, rgba(0,0,0,0.78) 100%)',
                }}
              />
            )}

            {/* Play / Pause Animated Badge overlay */}
            {!editorPlaying && recordedVideoUrl && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-18 h-18 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center border border-white/20 text-white shadow-2xl">
                  <Play className="w-8 h-8 fill-white ml-1" />
                </div>
              </div>
            )}

            {/* Audio attribution sticker if audio selected */}
            {selectedAudio && (
              <div className="absolute top-18 left-4 z-20 px-3 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/20 text-white text-xs font-semibold flex items-center gap-2 shadow-lg">
                <Music className="w-3.5 h-3.5 text-rose-400 animate-pulse" />
                <span className="max-w-[160px] truncate">{selectedAudio.title}</span>
              </div>
            )}

            {/* Filter Name Badge */}
            {selectedFilter !== 'normal' && (
              <div className="absolute top-18 right-4 z-20 px-3 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/20 text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>{activeFilterPreset.name}</span>
              </div>
            )}

            {/* DYNAMIC TEXT OVERLAYS */}
            {textOverlays.map((item) => (
              <div
                key={item.id}
                onPointerDown={(e) => handleOverlayPointerDown(item.id, e)}
                onPointerMove={(e) => handleOverlayPointerMove(item.id, e)}
                style={{
                  left: `${item.x}%`,
                  top: `${item.y}%`,
                  transform: 'translate(-50%, -50%)',
                  color: item.color,
                }}
                className={`absolute z-30 cursor-grab active:cursor-grabbing select-none group px-3 py-1.5 transition-shadow ${getFontClass(
                  item.font
                )} ${
                  item.bgMode === 'solid'
                    ? 'bg-black/75 rounded-xl shadow-lg border border-white/10'
                    : item.bgMode === 'glass'
                    ? 'backdrop-blur-md bg-white/20 rounded-xl border border-white/30 shadow-lg'
                    : 'drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]'
                } text-base sm:text-xl`}
              >
                <span>{item.text}</span>
                <button
                  type="button"
                  onClick={(e) => handleRemoveTextOverlay(item.id, e)}
                  className="hidden group-hover:flex absolute -top-2 -right-2 w-5 h-5 rounded-full bg-rose-600 text-white items-center justify-center text-[10px] shadow-md hover:scale-110 transition cursor-pointer"
                  title="Remove text"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}

            {/* DYNAMIC STICKER / BADGE OVERLAYS */}
            {stickerOverlays.map((item) => (
              <div
                key={item.id}
                onPointerDown={(e) => handleOverlayPointerDown(item.id, e)}
                onPointerMove={(e) => handleOverlayPointerMove(item.id, e)}
                style={{
                  left: `${item.x}%`,
                  top: `${item.y}%`,
                  transform: 'translate(-50%, -50%)',
                }}
                className={`absolute z-30 cursor-grab active:cursor-grabbing select-none group ${
                  item.isBadge
                    ? 'px-3.5 py-1.5 rounded-full bg-gradient-to-r from-amber-500 via-rose-500 to-pink-600 text-white font-black text-sm tracking-wide shadow-xl border border-white/40 drop-shadow-md'
                    : 'text-4xl drop-shadow-xl hover:scale-110 transition'
                }`}
              >
                <span>{item.content}</span>
                <button
                  type="button"
                  onClick={(e) => handleRemoveStickerOverlay(item.id, e)}
                  className="hidden group-hover:flex absolute -top-2 -right-2 w-5 h-5 rounded-full bg-rose-600 text-white items-center justify-center text-[10px] shadow-md hover:scale-110 transition cursor-pointer"
                  title="Remove sticker"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          {/* =================================================== */}
          {/* EDITOR VIEW STATE A: EDITING TOOLS (Text, Stickers, Trim, Speed, Filters) */}
          {/* =================================================== */}
          {editorView === 'edit' && (
            <>
              {/* TOP EDITOR BAR: [Retake | Top Tools (Text, Sticker, Music, Mute) | Next] */}
              <div className="relative z-30 flex items-center justify-between p-4 pt-safe bg-gradient-to-b from-black/80 via-black/40 to-transparent">
                {/* Back / Retake Button */}
                <button
                  type="button"
                  onClick={handleRetake}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-black/50 hover:bg-black/80 text-white text-xs font-bold backdrop-blur-md border border-white/20 transition active:scale-95 shadow-lg cursor-pointer"
                  title="Discard and retake"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Retake</span>
                </button>

                {/* Top Action Tools: Text, Stickers, Music, Mute */}
                <div className="flex items-center gap-2">
                  {/* Add Text Tool */}
                  <button
                    type="button"
                    onClick={() =>
                      setActiveEditorDrawer((d) => (d === 'text' ? 'none' : 'text'))
                    }
                    className={`p-2.5 rounded-full backdrop-blur-md border transition active:scale-95 shadow-lg cursor-pointer ${
                      activeEditorDrawer === 'text'
                        ? 'bg-rose-500 text-white border-rose-400'
                        : 'bg-black/50 text-white border-white/20 hover:bg-black/80'
                    }`}
                    title="Add Text"
                  >
                    <Type className="w-5 h-5" />
                  </button>

                  {/* Add Stickers Tool */}
                  <button
                    type="button"
                    onClick={() =>
                      setActiveEditorDrawer((d) => (d === 'stickers' ? 'none' : 'stickers'))
                    }
                    className={`p-2.5 rounded-full backdrop-blur-md border transition active:scale-95 shadow-lg cursor-pointer ${
                      activeEditorDrawer === 'stickers'
                        ? 'bg-rose-500 text-white border-rose-400'
                        : 'bg-black/50 text-white border-white/20 hover:bg-black/80'
                    }`}
                    title="Add Stickers / Emojis"
                  >
                    <Smile className="w-5 h-5" />
                  </button>

                  {/* Audio / Music Selector */}
                  <button
                    type="button"
                    onClick={() => setIsAudioDrawerOpen(true)}
                    className="p-2.5 rounded-full bg-black/50 text-white hover:bg-black/80 backdrop-blur-md border border-white/20 transition active:scale-95 shadow-lg cursor-pointer"
                    title="Add Music / Audio"
                  >
                    <Music className="w-5 h-5 text-rose-400" />
                  </button>

                  {/* Mute Video Sound Toggle */}
                  {recordedVideoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditorMuted((m) => {
                          const next = !m;
                          const vid = videoEditorPreviewRef.current;
                          if (vid) {
                            vid.muted = next;
                            if (!next && vid.paused) {
                              vid.play().then(() => setEditorPlaying(true)).catch(() => {});
                            }
                          }
                          return next;
                        });
                      }}
                      className={`p-2.5 rounded-full backdrop-blur-md border transition active:scale-95 shadow-lg cursor-pointer ${
                        editorMuted
                          ? 'bg-rose-500 text-white border-rose-400'
                          : 'bg-black/50 text-white border-white/20 hover:bg-black/80'
                      }`}
                      title={editorMuted ? 'Unmute' : 'Mute'}
                    >
                      {editorMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                    </button>
                  )}
                </div>

                {/* Next Button (To Final Publish details) */}
                <button
                  type="button"
                  id="editor-next-btn"
                  onClick={() => {
                    if (videoEditorPreviewRef.current) {
                      try {
                        videoEditorPreviewRef.current.pause();
                      } catch {}
                      setEditorPlaying(false);
                    }
                    setActiveEditorDrawer('none');
                    setEditorView('publish');
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-amber-500 via-rose-500 to-fuchsia-600 text-white font-bold text-xs shadow-lg shadow-rose-500/30 active:scale-95 transition cursor-pointer"
                >
                  <span>Next</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              {/* FLOATING DRAWERS / SUB-MENUS */}
              {/* 1. TEXT TOOL MODAL */}
              {activeEditorDrawer === 'text' && (
                <div className="absolute inset-x-4 top-20 z-40 bg-neutral-900/95 backdrop-blur-xl border border-white/20 rounded-2xl p-4 shadow-2xl flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Type className="w-4 h-4 text-rose-400" />
                      Add Text Overlay
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveEditorDrawer('none')}
                      className="text-white/60 hover:text-white p-1"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <input
                    type="text"
                    autoFocus
                    value={newTextString}
                    onChange={(e) => setNewTextString(e.target.value)}
                    placeholder="Type text... (e.g. बवाल धमाका 🔥)"
                    className="w-full bg-neutral-800 text-white text-sm px-3.5 py-2.5 rounded-xl border border-white/10 focus:outline-hidden focus:border-rose-500"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddTextOverlay();
                    }}
                  />

                  {/* Fonts Selector */}
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                    {fontOptions.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setNewTextFont(f.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                          newTextFont === f.id
                            ? 'bg-rose-500 text-white'
                            : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                        } ${f.styleClass}`}
                      >
                        {f.name}
                      </button>
                    ))}
                  </div>

                  {/* Color Palette */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {colorOptions.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setNewTextColor(c)}
                          style={{ backgroundColor: c }}
                          className={`w-6 h-6 rounded-full border border-white/30 transition-transform cursor-pointer ${
                            newTextColor === c ? 'scale-125 ring-2 ring-white' : 'hover:scale-110'
                          }`}
                        />
                      ))}
                    </div>

                    {/* Box style toggle */}
                    <button
                      type="button"
                      onClick={() =>
                        setNewTextBgMode((m) =>
                          m === 'solid' ? 'glass' : m === 'glass' ? 'none' : 'solid'
                        )
                      }
                      className="px-2 py-1 rounded-md bg-neutral-800 border border-white/20 text-[10px] font-bold text-white capitalize cursor-pointer"
                    >
                      Bg: {newTextBgMode}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddTextOverlay}
                    disabled={!newTextString.trim()}
                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 text-white font-bold text-xs disabled:opacity-50 cursor-pointer shadow-md"
                  >
                    Add to Video
                  </button>
                </div>
              )}

              {/* 2. STICKERS / EMOJIS DRAWER */}
              {activeEditorDrawer === 'stickers' && (
                <div className="absolute inset-x-4 top-20 z-40 bg-neutral-900/95 backdrop-blur-xl border border-white/20 rounded-2xl p-4 shadow-2xl flex flex-col gap-3 max-h-[360px] overflow-hidden">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveStickerTab('badges')}
                        className={`text-xs font-bold px-3 py-1 rounded-full cursor-pointer transition ${
                          activeStickerTab === 'badges'
                            ? 'bg-rose-500 text-white'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        Bhojpuri Badges
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveStickerTab('emojis')}
                        className={`text-xs font-bold px-3 py-1 rounded-full cursor-pointer transition ${
                          activeStickerTab === 'emojis'
                            ? 'bg-rose-500 text-white'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        Emojis
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveEditorDrawer('none')}
                      className="text-white/60 hover:text-white p-1"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Badges tab */}
                  {activeStickerTab === 'badges' ? (
                    <div className="grid grid-cols-2 gap-2 overflow-y-auto max-h-[260px] py-1">
                      {bhojpuriBadges.map((badge) => (
                        <button
                          key={badge}
                          type="button"
                          onClick={() => handleAddSticker(badge, true)}
                          className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-600/30 via-rose-600/30 to-purple-600/30 border border-white/20 text-white font-bold text-xs text-left hover:scale-[1.02] active:scale-95 transition cursor-pointer shadow-md"
                        >
                          {badge}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-6 gap-3 overflow-y-auto max-h-[260px] py-2 text-center text-3xl">
                      {popularEmojis.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => handleAddSticker(emoji, false)}
                          className="hover:scale-125 active:scale-95 transition cursor-pointer p-1"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* BOTTOM EDITING DOCK (Filters, Trim, Speed) */}
              <div className="relative z-30 w-full flex flex-col items-center pb-safe pb-6 pt-3 px-4 bg-gradient-to-t from-black via-black/90 to-transparent">
                {/* 3. TRIM TIMELINE DRAWER */}
                {activeEditorDrawer === 'trim' && recordedVideoUrl && (
                  <div className="w-full max-w-md bg-neutral-900/90 border border-white/20 rounded-2xl p-3 mb-3 backdrop-blur-md shadow-2xl flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs font-bold text-white">
                      <span className="flex items-center gap-1.5">
                        <Scissors className="w-4 h-4 text-amber-400" />
                        Trim Clip Length
                      </span>
                      <span className="text-amber-400 font-mono">
                        {formatTimer(trimStart)} - {formatTimer(trimEnd)} (
                        {Math.max(1, Math.round(trimEnd - trimStart))}s)
                      </span>
                    </div>

                    {/* Trim Range Slider Inputs */}
                    <div className="flex flex-col gap-2 pt-1">
                      <div className="flex items-center gap-3">
                        <span className="text-[10px] text-neutral-400 w-10">Start:</span>
                        <input
                          type="range"
                          min="0"
                          max={Math.max(0, trimEnd - 1)}
                          step="0.5"
                          value={trimStart}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            setTrimStart(val);
                            if (videoEditorPreviewRef.current) {
                              videoEditorPreviewRef.current.currentTime = val;
                            }
                          }}
                          className="flex-1 accent-amber-500 cursor-pointer"
                        />
                        <span className="text-[10px] font-mono text-white w-8">
                          {trimStart.toFixed(1)}s
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="text-[10px] text-neutral-400 w-10">End:</span>
                        <input
                          type="range"
                          min={Math.min(videoDuration, trimStart + 1)}
                          max={videoDuration}
                          step="0.5"
                          value={trimEnd}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            setTrimEnd(val);
                            if (videoEditorPreviewRef.current) {
                              videoEditorPreviewRef.current.currentTime = val;
                            }
                          }}
                          className="flex-1 accent-rose-500 cursor-pointer"
                        />
                        <span className="text-[10px] font-mono text-white w-8">
                          {trimEnd.toFixed(1)}s
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* 4. SPEED ADJUSTMENT DRAWER */}
                {activeEditorDrawer === 'speed' && recordedVideoUrl && (
                  <div className="w-full max-w-md bg-neutral-900/90 border border-white/20 rounded-2xl p-3 mb-3 backdrop-blur-md shadow-2xl flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Gauge className="w-4 h-4 text-sky-400" />
                      Playback Speed
                    </span>
                    <div className="flex items-center gap-2">
                      {[0.5, 1.0, 1.5, 2.0].map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => handleSetEditorSpeed(spd)}
                          className={`px-3 py-1.5 rounded-xl font-bold text-xs transition cursor-pointer ${
                            editorSpeed === spd
                              ? 'bg-rose-500 text-white shadow-md'
                              : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                          }`}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* 4B. AUDIO VOLUME MIX DRAWER */}
                {activeEditorDrawer === 'audio' && (
                  <div className="w-full max-w-md bg-neutral-900/90 border border-white/20 rounded-2xl p-3 mb-3 backdrop-blur-md shadow-2xl flex flex-col gap-2.5">
                    <div className="flex items-center justify-between text-xs font-bold text-white">
                      <span className="flex items-center gap-1.5">
                        <Sliders className="w-4 h-4 text-rose-400" />
                        Audio Volume Mix
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsAudioDrawerOpen(true)}
                        className="text-[11px] font-semibold text-rose-300 hover:text-rose-200 cursor-pointer"
                      >
                        Change Music
                      </button>
                    </div>
                    {recordedVideoUrl && (
                      <div className="flex items-center gap-3">
                        <span className="text-[10px] text-neutral-300 w-16">Original</span>
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.05"
                          value={editorMuted ? 0 : editorVideoVolume}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            setEditorVideoVolume(val);
                            if (val > 0 && editorMuted) setEditorMuted(false);
                            if (videoEditorPreviewRef.current) {
                              videoEditorPreviewRef.current.volume = val;
                              if (val > 0) videoEditorPreviewRef.current.muted = false;
                            }
                          }}
                          className="flex-1 accent-rose-500 cursor-pointer"
                        />
                        <span className="text-[10px] font-mono text-white w-9 text-right">
                          {Math.round((editorMuted ? 0 : editorVideoVolume) * 100)}%
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-3">
                      <span className="text-[10px] text-neutral-300 w-16">Music</span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={editorMusicVolume}
                        onChange={(e) => setEditorMusicVolume(parseFloat(e.target.value))}
                        className="flex-1 accent-amber-500 cursor-pointer"
                      />
                      <span className="text-[10px] font-mono text-white w-9 text-right">
                        {Math.round(editorMusicVolume * 100)}%
                      </span>
                    </div>
                  </div>
                )}

                {/* 5. FILTER SELECTOR SHELF */}
                {(activeEditorDrawer === 'filters' || activeEditorDrawer === 'none') && (
                  <div className="w-full max-w-md mb-3 flex items-center gap-3 overflow-x-auto no-scrollbar py-1 px-2">
                    {FILTER_PRESETS.map((filter) => {
                      const isSelected = selectedFilter === filter.id;
                      return (
                        <button
                          key={filter.id}
                          type="button"
                          onClick={() => setSelectedFilter(filter.id)}
                          className="flex flex-col items-center gap-1 transition-all duration-200 cursor-pointer flex-shrink-0 group focus:outline-hidden"
                          aria-label={`Select ${filter.name} effect`}
                        >
                          <div
                            className={`w-10 h-10 rounded-full flex items-center justify-center transition-all duration-200 shadow-md ${
                              isSelected
                                ? 'ring-2 ring-white ring-offset-2 ring-offset-black scale-110'
                                : 'opacity-70 hover:opacity-95 hover:scale-105'
                            } ${filter.bubbleClass}`}
                          >
                            {isSelected
                              ? <Check className="w-4 h-4 text-white stroke-[3]" />
                              : renderPresetIcon(filter, 'w-4 h-4 text-white/90')}
                          </div>
                          <span
                            className={`text-[9px] font-semibold tracking-wide transition-colors whitespace-nowrap ${
                              isSelected ? 'text-white font-bold' : 'text-white/55'
                            }`}
                          >
                            {filter.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Dock Quick Tools: [Effects | Trim | Speed | Mix | Music] */}
                <div className="w-full max-w-md flex items-center justify-around bg-neutral-900/80 rounded-2xl p-1.5 border border-white/10 backdrop-blur-md">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveEditorDrawer((d) => (d === 'filters' ? 'none' : 'filters'))
                    }
                    className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                      activeEditorDrawer === 'filters' || activeEditorDrawer === 'none'
                        ? 'bg-white/15 text-white'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    <span>Effects</span>
                  </button>

                  {recordedVideoUrl && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveEditorDrawer((d) => (d === 'trim' ? 'none' : 'trim'))
                        }
                        className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                          activeEditorDrawer === 'trim'
                            ? 'bg-white/15 text-white'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        <Scissors className="w-4 h-4 text-rose-400" />
                        <span>Trim</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveEditorDrawer((d) => (d === 'speed' ? 'none' : 'speed'))
                        }
                        className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                          activeEditorDrawer === 'speed'
                            ? 'bg-white/15 text-white'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        <Gauge className="w-4 h-4 text-sky-400" />
                        <span>Speed</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    id="editor-audio-mix-btn"
                    onClick={() =>
                      setActiveEditorDrawer((d) => (d === 'audio' ? 'none' : 'audio'))
                    }
                    className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                      activeEditorDrawer === 'audio'
                        ? 'bg-white/15 text-white'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    <Sliders className="w-4 h-4 text-emerald-400" />
                    <span>Mix</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsAudioDrawerOpen(true)}
                    className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-bold text-neutral-400 hover:text-white transition cursor-pointer"
                  >
                    <Music className="w-4 h-4 text-pink-400" />
                    <span>Audio</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {/* =================================================== */}
          {/* EDITOR VIEW STATE B: PUBLISH & SHARE DETAILS SCREEN */}
          {/* =================================================== */}
          {editorView === 'publish' && (
            <div className="fixed inset-0 z-40 w-full h-full flex flex-col bg-neutral-950/98 backdrop-blur-2xl overflow-hidden">
              {/* Top Navigation (Fixed / Sticky Header) */}
              <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-white/10 bg-neutral-950/90 backdrop-blur-md pt-safe z-20">
                <button
                  type="button"
                  onClick={() => {
                    if (publishPreviewVideoRef.current) {
                      try {
                        publishPreviewVideoRef.current.pause();
                      } catch {}
                    }
                    setEditorView('edit');
                  }}
                  className="flex items-center gap-1 text-white/80 hover:text-white text-xs font-bold cursor-pointer transition active:scale-95"
                >
                  <ChevronLeft className="w-5 h-5" />
                  <span>Back to Editor</span>
                </button>
                <h3 className="font-black text-white text-sm tracking-wide">
                  {mode === 'REEL' || recordedVideoUrl
                    ? 'New Bhojpuri Reel'
                    : mode === 'STORY'
                    ? 'New Story'
                    : 'New Post'}
                </h3>
                <div className="w-16" />
              </div>

              {/* Main Publish Form (Scrollable body) */}
              <div className="flex-1 overflow-y-auto px-4 py-4 max-w-lg mx-auto w-full flex flex-col gap-4 pb-6">
                {/* Media Preview Thumbnail & Caption */}
                <div className="flex gap-3">
                  <div className="w-24 h-32 rounded-xl overflow-hidden bg-neutral-900 border border-white/20 flex-shrink-0 relative shadow-md">
                    {recordedVideoUrl ? (
                      <video
                        src={recordedVideoUrl}
                        className={`w-full h-full object-cover ${shouldApplyEditorOverlay ? activeFilterPreset.cssClass : ''}`}
                        muted
                      />
                    ) : (
                      <img
                        src={capturedPhotoUrl || ''}
                        alt="Preview"
                        className={`w-full h-full object-cover ${shouldApplyEditorOverlay ? activeFilterPreset.cssClass : ''}`}
                      />
                    )}
                    <div className="absolute bottom-1 right-1 p-1 rounded-md bg-black/60 text-white text-[10px] font-mono">
                      {recordedVideoUrl ? `${Math.round(trimEnd - trimStart)}s` : 'Photo'}
                    </div>
                  </div>

                  <div className="flex-1 flex flex-col gap-2">
                    <textarea
                      value={postCaption}
                      onChange={(e) => setPostCaption(e.target.value)}
                      placeholder="Write a catchy caption for your Bhojpuri reel... 🔥 #Jhalak"
                      rows={4}
                      className="w-full bg-neutral-900/90 text-white text-xs rounded-xl p-3 border border-white/15 focus:outline-hidden focus:border-rose-500 resize-none placeholder-white/30"
                    />

                    {/* Quick Emojis Bar */}
                    <div className="flex items-center gap-2">
                      {['🔥', '❤️', '💃', '🪕', '👑', '✨'].map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => setPostCaption((p) => p + ' ' + emoji)}
                          className="hover:scale-125 transition text-sm cursor-pointer"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Trending Bhojpuri Hashtags */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-bold text-neutral-400 flex items-center gap-1">
                    <Hash className="w-3.5 h-3.5 text-rose-400" />
                    Trending Hashtags (tap to add)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {trendingHashtags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          if (!postCaption.includes(tag)) {
                            setPostCaption((p) => (p.trim() ? `${p.trim()} ${tag}` : tag));
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-rose-950/40 text-neutral-300 hover:text-rose-300 border border-white/10 text-[11px] font-semibold transition cursor-pointer"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Audio Attribution Pill */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-neutral-900 border border-white/10">
                  <div className="flex items-center gap-2 max-w-[240px] truncate">
                    <Music className="w-4 h-4 text-rose-400 flex-shrink-0" />
                    <span className="text-xs font-semibold text-white truncate">
                      {selectedAudio
                        ? `${selectedAudio.title} • ${selectedAudio.artist}`
                        : 'Original Sound'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAudioDrawerOpen(true)}
                    className="text-xs font-bold text-rose-400 hover:underline cursor-pointer"
                  >
                    Change
                  </button>
                </div>

                {/* Clean Inline Video Preview & Rights Confirmation for Video Reels */}
                {recordedVideoUrl && (
                  <div className="flex flex-col gap-3">
                    <div className="p-2 rounded-xl border border-white/10 bg-neutral-900/90">
                      <video
                        ref={publishPreviewVideoRef}
                        src={recordedVideoUrl}
                        poster={videoThumbnail || undefined}
                        controls
                        playsInline
                        preload="auto"
                        className="w-full max-h-52 rounded-lg bg-black object-contain"
                      />
                    </div>

                    <label
                      htmlFor="camera-publish-rights-checkbox"
                      className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                        publishRightsConfirmed
                          ? 'bg-emerald-950/25 border-emerald-500/40'
                          : 'bg-neutral-900 border-white/15 hover:border-white/25'
                      }`}
                    >
                      <input
                        id="camera-publish-rights-checkbox"
                        type="checkbox"
                        checked={publishRightsConfirmed}
                        onChange={(e) => setPublishRightsConfirmed(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-emerald-500 shrink-0 cursor-pointer"
                      />
                      <span className="text-[11px] leading-relaxed text-neutral-200">
                        <span className="font-bold text-white flex items-center gap-1 mb-0.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                          Rights Confirmation
                        </span>
                        Main confirm karta/karti hoon ki is reel aur audio ke usage ka mujhe copyright/permission right hai.
                      </span>
                    </label>
                  </div>
                )}

                {/* Share Options Toggle */}
                {mode === 'REEL' && (
                  <div className="flex items-center justify-between p-3 rounded-xl bg-neutral-900 border border-white/10">
                    <span className="text-xs font-semibold text-neutral-300">
                      Also Share to Feed Grid
                    </span>
                    <input
                      type="checkbox"
                      checked={alsoShareToFeed}
                      onChange={(e) => setAlsoShareToFeed(e.target.checked)}
                      className="accent-rose-500 w-4 h-4 cursor-pointer"
                    />
                  </div>
                )}
              </div>

              {/* Sticky Bottom Final Share / Upload Action Bar (Guaranteed Never Cut Off) */}
              <div className="shrink-0 sticky bottom-0 inset-x-0 w-full bg-neutral-950/95 backdrop-blur-xl border-t border-white/15 px-4 pt-3 pb-safe pb-4 shadow-[0_-12px_30px_rgba(0,0,0,0.85)] z-50">
                <div className="max-w-lg mx-auto w-full flex flex-col gap-1.5">
                  <button
                    type="button"
                    id="final-share-button"
                    onClick={handleFinalPublish}
                    disabled={
                      isSharing ||
                      (Boolean(recordedVideoUrl) && !publishRightsConfirmed)
                    }
                    className={`w-full py-3.5 px-6 rounded-2xl font-black text-sm flex items-center justify-center gap-2 shadow-2xl transition ${
                      isSharing ||
                      (Boolean(recordedVideoUrl) && !publishRightsConfirmed)
                        ? 'bg-neutral-800 text-neutral-400 border border-white/10 cursor-not-allowed'
                        : 'bg-gradient-to-r from-amber-500 via-rose-500 to-fuchsia-600 hover:opacity-95 text-white shadow-rose-500/30 active:scale-[0.98] cursor-pointer'
                    }`}
                  >
                    {isSharing ? (
                      <RefreshCw className="w-5 h-5 animate-spin" />
                    ) : (
                      <Send className="w-5 h-5 fill-white" />
                    )}
                    <span>
                      {isSharing
                        ? 'Publishing...'
                        : mode === 'REEL' || recordedVideoUrl
                        ? 'Share / Upload to Reels 🚀'
                        : mode === 'STORY'
                        ? 'Add to Story 🌟'
                        : 'Share / Upload Post 📸'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bhojpuri Music Selector Drawer */}
      {isAudioDrawerOpen && (
        <ReelsAudioSelector
          isOpen={isAudioDrawerOpen}
          onClose={() => setIsAudioDrawerOpen(false)}
          currentTrackTitle={selectedAudio ? selectedAudio.title : ''}
          onSelectTrack={(track) => {
            setSelectedAudio(track);
            stopMicStream();
            setIsMicMuted(true);
            isMicMutedRef.current = true;
            if (recordedVideoUrl) {
              resetPublishRights();
            }
            setIsAudioDrawerOpen(false);
          }}
        />
      )}

      {/* Video/Image Validation Checking Overlay */}
      {isValidatingMedia && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-xs rounded-2xl bg-neutral-900 border border-white/15 p-5 text-center text-white shadow-2xl">
            <RefreshCw className="w-7 h-7 text-rose-400 animate-spin mx-auto mb-3" />
            <p className="text-sm font-bold">Checking Video...</p>
            <p className="text-xs text-neutral-400 mt-1">
              Verifying format & 60 seconds duration limit
            </p>
          </div>
        </div>
      )}

      {/* Clear Upload Block / Validation Error Modal */}
      {mediaValidationError && (
        <div
          id="camera-media-validation-error"
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in"
          onClick={() => setMediaValidationError(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-neutral-900 border border-rose-500/40 p-5 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 mb-3">
              <div className="w-10 h-10 rounded-full bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-sm font-bold text-rose-400">
                  {mediaValidationError.title}
                </h3>
                <p className="text-xs text-neutral-200 mt-1 leading-relaxed">
                  {mediaValidationError.message}
                </p>
                {mediaValidationError.details && (
                  <p className="text-[11px] text-neutral-400 mt-2 bg-neutral-950/80 p-2.5 rounded-lg border border-white/10">
                    {mediaValidationError.details}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              id="camera-validation-error-ok-btn"
              onClick={() => setMediaValidationError(null)}
              className="w-full mt-2 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer"
            >
              Theek Hai / Select Another File
            </button>
          </div>
        </div>
      )}

      {/* Step-by-step Upload Progress Overlay */}
      {uploadStepProgress && (
        <StepUploadProgressOverlay
          progress={uploadStepProgress}
          isVideo={Boolean(recordedVideoUrl)}
          onCancel={() => {
            if (uploadAbortRef.current) {
              uploadAbortRef.current.abort();
            }
          }}
        />
      )}
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};

export default CameraModal;
