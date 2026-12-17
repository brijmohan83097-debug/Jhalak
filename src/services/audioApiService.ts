/**
 * Real Audio & Royalty-Free Music Service
 * Provides Hindi & Bhojpuri sample tracks, live search, royalty-free audio catalog,
 * and resilient playback streaming (HTMLAudio + Web Audio API fallback) for Jhalak Reels & Posts.
 */

import {
  HINDI_BHOJPURI_SAMPLE_TRACKS,
  SAMPLE_COVER_ASSETS,
  TrackLanguage,
} from '../data/sampleAudioTracks';

export interface RealAudioTrack {
  id: string;
  title: string;
  artist: string;
  language?: TrackLanguage | string;
  category: string;
  duration: string;
  durationSeconds: number;
  previewUrl: string; // direct playable MP3/AAC audio URL
  coverUrl: string;
  source: 'Pixabay Audio' | 'Royalty-Free Open' | 'Apple Music' | 'Trending';
  isRoyaltyFree: boolean;
  tags: string[];
  notes?: number[];
  tempo?: number;
}

const SAMPLE_REAL_TRACKS: RealAudioTrack[] = HINDI_BHOJPURI_SAMPLE_TRACKS.map((track) => ({
  id: track.id,
  title: track.title,
  artist: track.artist,
  language: track.language,
  category: track.category,
  duration: track.duration,
  durationSeconds: 30,
  previewUrl: track.audioUrl,
  coverUrl: track.coverUrl,
  source: 'Pixabay Audio',
  isRoyaltyFree: true,
  tags: track.tags,
  notes: track.notes,
  tempo: track.tempo,
}));

// Built-in curated Hindi, Bhojpuri & royalty-free audio tracks
export const CURATED_ROYALTY_FREE_TRACKS: RealAudioTrack[] = [
  ...SAMPLE_REAL_TRACKS,
  {
    id: 'pix-lofi-1',
    title: 'Morning Coffee Lofi Chill',
    artist: 'Pixabay Free Audio Community',
    language: 'Hindi',
    category: 'Lofi Beats',
    duration: '0:30',
    durationSeconds: 30,
    previewUrl:
      'https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3?filename=lofi-study-112191.mp3',
    coverUrl: SAMPLE_COVER_ASSETS.hindiRomantic,
    source: 'Pixabay Audio',
    isRoyaltyFree: true,
    tags: ['lofi', 'chill', 'study', 'relax', 'reels', 'royalty-free'],
    notes: [330, 392, 440, 493, 440, 392],
    tempo: 90,
  },
  {
    id: 'pix-beat-2',
    title: 'Energetic Vlog Hip-Hop Beat',
    artist: 'Pixabay Music Creator',
    language: 'Hindi',
    category: 'Vlog Pop',
    duration: '0:30',
    durationSeconds: 30,
    previewUrl:
      'https://cdn.pixabay.com/download/audio/2022/01/18/audio_d0a13f69d2.mp3?filename=electronic-future-beats-117997.mp3',
    coverUrl: SAMPLE_COVER_ASSETS.hindiDance,
    source: 'Pixabay Audio',
    isRoyaltyFree: true,
    tags: ['vlog', 'hiphop', 'energy', 'dance', 'urban', 'royalty-free'],
    notes: [440, 523, 587, 659, 587, 523],
    tempo: 126,
  },
  {
    id: 'pix-cinematic-3',
    title: 'Indian Flute & Classical Sitar Meditation',
    artist: 'Desi Folk Studio (Royalty Free)',
    language: 'Hindi',
    category: 'Folk & Dholak',
    duration: '0:30',
    durationSeconds: 30,
    previewUrl:
      'https://cdn.pixabay.com/download/audio/2021/08/04/audio_12b0c7443c.mp3?filename=meditation-flute-relax-6047.mp3',
    coverUrl: SAMPLE_COVER_ASSETS.bhojpuriFolk,
    source: 'Pixabay Audio',
    isRoyaltyFree: true,
    tags: ['flute', 'sitar', 'classical', 'indian', 'peaceful', 'folk'],
    notes: [330, 392, 440, 523, 659, 587, 523],
    tempo: 96,
  },
  {
    id: 'pix-dholak-4',
    title: 'Desi Wedding Dholak & Shehnai Beat',
    artist: 'Purvanchal Beats Studio',
    language: 'Bhojpuri',
    category: 'Folk & Dholak',
    duration: '0:30',
    durationSeconds: 30,
    previewUrl:
      'https://cdn.pixabay.com/download/audio/2022/03/15/audio_c8c8a73467.mp3?filename=indian-tabla-groove-21849.mp3',
    coverUrl: SAMPLE_COVER_ASSETS.bhojpuriDj,
    source: 'Royalty-Free Open',
    isRoyaltyFree: true,
    tags: ['dholak', 'tabla', 'bhojpuri', 'wedding', 'dance', 'folk'],
    notes: [392, 440, 523, 587, 523, 440, 392],
    tempo: 132,
  },
  {
    id: 'pix-acoustic-5',
    title: 'Feel Good Acoustic Sunshine',
    artist: 'Pixabay Acoustic Lab',
    language: 'Hindi',
    category: 'Acoustic',
    duration: '0:30',
    durationSeconds: 30,
    previewUrl:
      'https://cdn.pixabay.com/download/audio/2022/03/10/audio_c35043a9d9.mp3?filename=happy-day-113985.mp3',
    coverUrl: SAMPLE_COVER_ASSETS.hindiRomantic,
    source: 'Pixabay Audio',
    isRoyaltyFree: true,
    tags: ['guitar', 'sunshine', 'happy', 'acoustic', 'travel'],
    notes: [440, 523, 587, 659, 523, 440],
    tempo: 110,
  },
  {
    id: 'pix-cinematic-6',
    title: 'Epic Cinematic Trailer Surge',
    artist: 'Pixabay Cinema Scores',
    language: 'Hindi',
    category: 'Cinematic',
    duration: '0:30',
    durationSeconds: 30,
    previewUrl:
      'https://cdn.pixabay.com/download/audio/2022/08/02/audio_884fe92c21.mp3?filename=cinematic-time-lapse-115672.mp3',
    coverUrl: SAMPLE_COVER_ASSETS.hindiDance,
    source: 'Pixabay Audio',
    isRoyaltyFree: true,
    tags: ['epic', 'cinematic', 'surge', 'drama', 'timelapse'],
    notes: [330, 392, 440, 493, 523, 659],
    tempo: 112,
  },
];

function matchesTrackCategory(track: RealAudioTrack, category: string): boolean {
  if (!category || category === 'All') return true;
  const catLower = category.toLowerCase();
  if (catLower === 'royalty-free') return track.isRoyaltyFree;
  if (track.language && track.language.toLowerCase() === catLower) return true;
  if (track.category.toLowerCase().includes(catLower)) return true;
  return track.tags.some((tag) => tag.toLowerCase().includes(catLower));
}

/**
 * Search real audio tracks via local Hindi/Bhojpuri catalog + live Apple/iTunes Music Search API
 */
export async function searchRealAudioTracks(
  query: string,
  category: string = 'All'
): Promise<RealAudioTrack[]> {
  const cleanQuery = query.trim();

  // If query is empty, return curated Hindi, Bhojpuri & royalty-free tracks filtered by category
  if (!cleanQuery) {
    return CURATED_ROYALTY_FREE_TRACKS.filter((t) => matchesTrackCategory(t, category));
  }

  const q = cleanQuery.toLowerCase();
  const localMatches = CURATED_ROYALTY_FREE_TRACKS.filter(
    (t) =>
      t.title.toLowerCase().includes(q) ||
      t.artist.toLowerCase().includes(q) ||
      (t.language && t.language.toLowerCase().includes(q)) ||
      t.category.toLowerCase().includes(q) ||
      t.tags.some((tag) => tag.toLowerCase().includes(q))
  );

  try {
    const itunesUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(
      cleanQuery
    )}&media=music&entity=song&limit=24`;

    const response = await fetch(itunesUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (response.ok) {
      const data = await response.json();
      const apiResults: RealAudioTrack[] = (data.results || [])
        .filter((item: any) => item.previewUrl && item.trackName)
        .map((item: any) => {
          const durationSeconds = item.trackTimeMillis
            ? Math.round(item.trackTimeMillis / 1000)
            : 30;
          const mins = Math.floor(durationSeconds / 60);
          const secs = durationSeconds % 60;
          const durationStr = `${mins}:${secs < 10 ? '0' : ''}${secs}`;

          return {
            id: `itunes-${item.trackId}`,
            title: item.trackName,
            artist: item.artistName || 'Creator Track',
            language: q.includes('bhojpuri') ? 'Bhojpuri' : q.includes('hindi') ? 'Hindi' : undefined,
            category: item.primaryGenreName || 'Trending',
            duration: durationStr,
            durationSeconds,
            previewUrl: item.previewUrl,
            coverUrl:
              item.artworkUrl100 ||
              item.artworkUrl60 ||
              SAMPLE_COVER_ASSETS.hindiDance,
            source: 'Apple Music',
            isRoyaltyFree: true,
            tags: [
              (item.primaryGenreName || '').toLowerCase(),
              (item.artistName || '').toLowerCase(),
              'music',
              'reels',
            ],
          };
        });

      const combined = [...localMatches, ...apiResults];
      return combined.filter((t) => matchesTrackCategory(t, category));
    }
  } catch {
    // Fall back cleanly to local curated tracks
  }

  return localMatches.filter((t) => matchesTrackCategory(t, category));
}

/**
 * Singleton Audio Player for Real Audio Previews with automatic Web Audio fallback
 */
class RealAudioPlayer {
  private currentAudio: HTMLAudioElement | null = null;
  private currentTrackId: string | null = null;
  private isFallbackPlaying = false;
  private synthCtx: AudioContext | null = null;
  private synthIntervalId: number | null = null;
  private synthStopTimerId: number | null = null;
  private onStateChange: ((isPlaying: boolean, trackId: string | null) => void) | null = null;

  public setListener(listener: (isPlaying: boolean, trackId: string | null) => void) {
    this.onStateChange = listener;
  }

  private stopSynthFallback() {
    if (this.synthIntervalId !== null) {
      window.clearInterval(this.synthIntervalId);
      this.synthIntervalId = null;
    }
    if (this.synthStopTimerId !== null) {
      window.clearTimeout(this.synthStopTimerId);
      this.synthStopTimerId = null;
    }
    if (this.synthCtx) {
      try {
        this.synthCtx.close().catch(() => {});
      } catch {}
      this.synthCtx = null;
    }
    this.isFallbackPlaying = false;
  }

  private startSynthFallback(track: { id: string; notes?: number[]; tempo?: number }) {
    this.stopSynthFallback();
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        this.currentTrackId = null;
        this.onStateChange?.(false, null);
        return;
      }

      const ctx = new AudioCtx();
      this.synthCtx = ctx;
      this.currentTrackId = track.id;
      this.isFallbackPlaying = true;
      const notes = track.notes && track.notes.length > 0 ? track.notes : [392, 440, 523, 587, 523, 440];
      const bpm = track.tempo || 122;
      const stepMs = Math.max(170, Math.round((60 / bpm) * 500));
      let step = 0;

      const playStep = () => {
        if (!this.synthCtx || this.synthCtx.state === 'closed') return;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = step % 2 === 0 ? 'triangle' : 'sine';
        osc.frequency.value = notes[step % notes.length];
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + stepMs / 1000);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + stepMs / 1000);
        step += 1;
      };

      playStep();
      this.synthIntervalId = window.setInterval(playStep, stepMs);
      this.onStateChange?.(true, track.id);

      // Stop automatically after 30s preview window
      this.synthStopTimerId = window.setTimeout(() => {
        this.stop();
      }, 30000);
    } catch {
      this.currentTrackId = null;
      this.isFallbackPlaying = false;
      this.onStateChange?.(false, null);
    }
  }

  public playTrack(track: { id: string; previewUrl: string; notes?: number[]; tempo?: number }) {
    // Toggle play/pause when tapping the currently active track
    if (this.currentTrackId === track.id) {
      if (this.isFallbackPlaying) {
        this.stop();
        return;
      }
      if (this.currentAudio) {
        if (!this.currentAudio.paused) {
          this.currentAudio.pause();
          this.onStateChange?.(false, track.id);
          return;
        }
        this.currentAudio.play().catch(() => {
          this.startSynthFallback(track);
        });
        this.onStateChange?.(true, track.id);
        return;
      }
    }

    // Stop any previous playback
    this.stop();

    if (!track.previewUrl) {
      this.startSynthFallback(track);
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
      if (this.currentTrackId === track.id && !this.isFallbackPlaying) {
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
        this.startSynthFallback(track);
      }
    };

    audio.play().catch(() => {
      if (this.currentTrackId === track.id) {
        this.currentAudio = null;
        this.startSynthFallback(track);
      }
    });
  }

  public stop() {
    this.stopSynthFallback();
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
    return this.isFallbackPlaying || !!(this.currentAudio && !this.currentAudio.paused);
  }
}

export const realAudioPlayer = new RealAudioPlayer();
