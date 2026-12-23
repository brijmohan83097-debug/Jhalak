/**
 * Verified Audio Service for Jhalak Reels (Supabase project giknffyesvkxszcktwsh)
 *
 * Serves ONLY:
 * 1. Verified / licensed audio tracks stored in Supabase Storage (`media/audio/*`)
 * 2. Audio files uploaded by the user in the current session (with rights confirmation)
 *
 * No unverified third-party commercial catalog (Apple/iTunes, Pixabay, etc.) is queried.
 */

import { SAMPLE_COVER_ASSETS, TrackLanguage } from '../data/sampleAudioTracks';
import { listSupabaseAudioTracks } from './supabaseService';

export const ALLOWED_AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'ogg'] as const;
export const MAX_CUSTOM_AUDIO_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
export const MIN_CUSTOM_AUDIO_DURATION_SEC = 1;
export const MAX_CUSTOM_AUDIO_DURATION_SEC = 180; // 3 minutes

export const AUDIO_DEFAULT_FILTER = 'Verified / My Uploads';

export const AUDIO_RIGHTS_CONFIRMATION_TEXT =
  'I confirm I own or have rights/license to use this audio.';

export const AUDIO_UPLOAD_POLICY_NOTE =
  'Reminder: Do not upload commercial film, music label, or copyrighted DJ tracks. Upload only audio you own or have a valid license to use.';

export interface RealAudioTrack {
  id: string;
  title: string;
  artist: string;
  language?: TrackLanguage | string;
  category: string;
  duration: string;
  durationSeconds: number;
  previewUrl: string; // Supabase Storage public URL or current-session object URL
  coverUrl: string;
  source: 'Supabase Storage' | 'User Upload';
  licenseLabel: 'Licensed / Original';
  isRoyaltyFree: boolean;
  isCustomUpload?: boolean;
  rightsConfirmed?: boolean;
  file?: File;
  tags: string[];
  notes?: number[];
  tempo?: number;
}

export interface AudioValidationResult {
  valid: boolean;
  error?: string;
  durationSec: number;
  ext: string;
}

// Preserved empty export so existing consumers compile without showing unverified third-party tracks
export const CURATED_ROYALTY_FREE_TRACKS: RealAudioTrack[] = [];

// Current-session user-uploaded tracks (never contains unverified external tracks)
let sessionUploadedTracks: RealAudioTrack[] = [];
const sessionListeners = new Set<() => void>();

function notifySessionListeners() {
  sessionListeners.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

export function getSessionAudioTracks(): RealAudioTrack[] {
  return [...sessionUploadedTracks];
}

export function addSessionAudioTrack(track: RealAudioTrack): void {
  const normalized: RealAudioTrack = {
    ...track,
    source: 'User Upload',
    licenseLabel: 'Licensed / Original',
    isRoyaltyFree: true,
    isCustomUpload: true,
  };
  sessionUploadedTracks = [
    normalized,
    ...sessionUploadedTracks.filter((t) => t.id !== normalized.id),
  ];
  notifySessionListeners();
}

export function removeSessionAudioTrack(trackId: string): void {
  const found = sessionUploadedTracks.find((t) => t.id === trackId);
  if (found?.previewUrl?.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(found.previewUrl);
    } catch {}
  }
  sessionUploadedTracks = sessionUploadedTracks.filter((t) => t.id !== trackId);
  notifySessionListeners();
}

export function subscribeSessionAudioTracks(listener: () => void): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

export function formatAudioDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function validateCustomAudioFile(file: File): Promise<AudioValidationResult> {
  return new Promise((resolve) => {
    if (!file || file.size <= 0) {
      resolve({ valid: false, error: 'Selected audio file is empty.', durationSec: 0, ext: '' });
      return;
    }

    const nameParts = file.name.toLowerCase().split('.');
    const ext = nameParts.length > 1 ? nameParts.pop() || '' : '';
    const mime = (file.type || '').toLowerCase();

    const allowedExt = (ALLOWED_AUDIO_EXTENSIONS as readonly string[]).includes(ext);
    const allowedMime =
      mime === 'audio/mpeg' ||
      mime === 'audio/mp3' ||
      mime === 'audio/wav' ||
      mime === 'audio/x-wav' ||
      mime === 'audio/wave' ||
      mime === 'audio/mp4' ||
      mime === 'audio/x-m4a' ||
      mime === 'audio/m4a' ||
      mime === 'audio/ogg' ||
      mime === 'application/ogg';

    if (!allowedExt && !allowedMime) {
      resolve({
        valid: false,
        error: 'Unsupported format. Please upload an MP3, WAV, M4A, or OGG file.',
        durationSec: 0,
        ext,
      });
      return;
    }

    if (file.size > MAX_CUSTOM_AUDIO_SIZE_BYTES) {
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      resolve({
        valid: false,
        error: `Audio file is too large (${mb} MB). Maximum allowed size is 25 MB.`,
        durationSec: 0,
        ext: ext || 'mp3',
      });
      return;
    }

    const objUrl = URL.createObjectURL(file);
    const audio = document.createElement('audio');
    let settled = false;

    const finish = (result: AudioValidationResult) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        audio.onloadedmetadata = null;
        audio.onerror = null;
        audio.removeAttribute('src');
        audio.load();
      } catch {}
      try {
        URL.revokeObjectURL(objUrl);
      } catch {}
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      // Allow file if metadata read stalls on exotic mobile decoders
      finish({ valid: true, durationSec: 0, ext: ext || 'mp3' });
    }, 4000);

    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      if (dur > 0 && dur < MIN_CUSTOM_AUDIO_DURATION_SEC) {
        finish({
          valid: false,
          error: 'Audio clip is too short. Minimum duration is 1 second.',
          durationSec: dur,
          ext: ext || 'mp3',
        });
        return;
      }
      if (dur > MAX_CUSTOM_AUDIO_DURATION_SEC) {
        finish({
          valid: false,
          error: `Audio is too long (${formatAudioDuration(dur)}). Maximum allowed duration is 3:00 (180s).`,
          durationSec: dur,
          ext: ext || 'mp3',
        });
        return;
      }
      finish({ valid: true, durationSec: dur, ext: ext || 'mp3' });
    };

    audio.onerror = () => {
      finish({
        valid: false,
        error: 'Could not read audio file metadata. Please try a valid MP3, WAV, M4A, or OGG file.',
        durationSec: 0,
        ext: ext || 'mp3',
      });
    };

    audio.src = objUrl;
  });
}

function getCoverForLanguage(language?: string): string {
  const lower = (language || '').toLowerCase();
  if (lower.includes('bhojpuri')) return SAMPLE_COVER_ASSETS.bhojpuriFolk;
  if (lower.includes('dholak') || lower.includes('folk')) return SAMPLE_COVER_ASSETS.bhojpuriDj;
  if (lower.includes('dance') || lower.includes('beat')) return SAMPLE_COVER_ASSETS.hindiDance;
  return SAMPLE_COVER_ASSETS.hindiRomantic;
}

function matchesTrackCategory(track: RealAudioTrack, category: string): boolean {
  if (!category || category === 'All' || category === AUDIO_DEFAULT_FILTER) return true;
  const catLower = category.toLowerCase();
  if (catLower === 'my audio') return Boolean(track.isCustomUpload);
  if (catLower === 'verified safe') {
    return !track.isCustomUpload && track.source === 'Supabase Storage';
  }
  if (catLower === 'licensed' || catLower === 'original' || catLower === 'royalty-free') {
    return track.isRoyaltyFree;
  }
  if (track.language && track.language.toLowerCase() === catLower) return true;
  if (track.category.toLowerCase().includes(catLower)) return true;
  return track.tags.some((tag) => tag.toLowerCase().includes(catLower));
}

let cachedSupabaseTracks: RealAudioTrack[] | null = null;
let lastSupabaseFetchAt = 0;
const SUPABASE_AUDIO_CACHE_TTL_MS = 30_000;

export async function fetchVerifiedSupabaseAudioTracks(
  forceRefresh = false
): Promise<RealAudioTrack[]> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedSupabaseTracks !== null &&
    now - lastSupabaseFetchAt < SUPABASE_AUDIO_CACHE_TTL_MS
  ) {
    return cachedSupabaseTracks;
  }

  const objects = await listSupabaseAudioTracks();
  cachedSupabaseTracks = objects.map((obj) => ({
    id: obj.id,
    title: obj.title,
    artist: 'Jhalak Licensed Audio',
    language: obj.language || 'Original',
    category: obj.language || 'Original',
    duration: 'Licensed',
    durationSeconds: 30,
    previewUrl: obj.audioUrl,
    coverUrl: getCoverForLanguage(obj.language),
    source: 'Supabase Storage',
    licenseLabel: 'Licensed / Original',
    isRoyaltyFree: true,
    tags: [
      'licensed',
      'original',
      'supabase',
      (obj.language || 'original').toLowerCase(),
    ],
  }));
  lastSupabaseFetchAt = now;
  return cachedSupabaseTracks;
}

/**
 * Search ONLY verified Supabase Storage audio tracks + current-session user uploads.
 */
export async function searchRealAudioTracks(
  query: string,
  category: string = AUDIO_DEFAULT_FILTER
): Promise<RealAudioTrack[]> {
  const supabaseTracks = await fetchVerifiedSupabaseAudioTracks();
  const combined = [...getSessionAudioTracks(), ...supabaseTracks];

  const q = query.trim().toLowerCase();
  const filteredByQuery = !q
    ? combined
    : combined.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          (t.language && t.language.toLowerCase().includes(q)) ||
          t.category.toLowerCase().includes(q) ||
          t.tags.some((tag) => tag.toLowerCase().includes(q))
      );

  return filteredByQuery.filter((t) => matchesTrackCategory(t, category));
}

/**
 * Singleton Audio Player for Real Audio Previews
 */
class RealAudioPlayer {
  private currentAudio: HTMLAudioElement | null = null;
  private currentTrackId: string | null = null;
  private onStateChange: ((isPlaying: boolean, trackId: string | null) => void) | null = null;

  public setListener(listener: (isPlaying: boolean, trackId: string | null) => void) {
    this.onStateChange = listener;
  }

  public playTrack(track: { id: string; previewUrl: string; notes?: number[]; tempo?: number }) {
    if (this.currentTrackId === track.id && this.currentAudio) {
      if (!this.currentAudio.paused) {
        this.currentAudio.pause();
        this.onStateChange?.(false, track.id);
        return;
      }
      this.currentAudio.play().catch(() => {
        this.currentTrackId = null;
        this.onStateChange?.(false, null);
      });
      this.onStateChange?.(true, track.id);
      return;
    }

    this.stop();

    if (!track.previewUrl) {
      this.onStateChange?.(false, null);
      return;
    }

    const audio = new Audio(track.previewUrl);
    audio.volume = 0.85;
    this.currentAudio = audio;
    this.currentTrackId = track.id;

    audio.onplay = () => {
      if (this.currentTrackId === track.id) {
        this.onStateChange?.(true, track.id);
      }
    };

    audio.onpause = () => {
      if (this.currentTrackId === track.id) {
        this.onStateChange?.(false, track.id);
      }
    };

    audio.onended = () => {
      if (this.currentTrackId === track.id) {
        this.currentTrackId = null;
        this.onStateChange?.(false, null);
      }
    };

    audio.onerror = () => {
      if (this.currentTrackId === track.id) {
        this.currentAudio = null;
        this.currentTrackId = null;
        this.onStateChange?.(false, null);
      }
    };

    audio.play().catch(() => {
      if (this.currentTrackId === track.id) {
        this.currentAudio = null;
        this.currentTrackId = null;
        this.onStateChange?.(false, null);
      }
    });
  }

  public stop() {
    if (this.currentAudio) {
      try {
        this.currentAudio.onplay = null;
        this.currentAudio.onpause = null;
        this.currentAudio.onended = null;
        this.currentAudio.onerror = null;
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
      } catch {}
      this.currentAudio = null;
    }
    this.currentTrackId = null;
    this.onStateChange?.(false, null);
  }

  public getActiveTrackId(): string | null {
    return this.currentTrackId;
  }

  public isPlaying(): boolean {
    return !!(this.currentAudio && !this.currentAudio.paused);
  }
}

export const realAudioPlayer = new RealAudioPlayer();
