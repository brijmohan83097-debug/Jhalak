/**
 * Media Coordinator
 * Prevents background audio leaks by stopping all HTML media elements (video & audio)
 * when navigating away, opening the camera, viewing profiles, or launching modals.
 */

/**
 * Global Reel Audio State
 * Tracks mute preference across all reels and full screen viewers.
 * When the user un-mutes, audio remains un-muted across all subsequent reels during scroll.
 */
const REELS_MUTED_STORAGE_KEY = 'jhalak_reels_muted';

let globalReelsMuted: boolean = (() => {
  try {
    const val = localStorage.getItem(REELS_MUTED_STORAGE_KEY);
    if (val !== null) return val === 'true';
  } catch {}
  return false; // Default: unmuted for immersive Reels playback
})();

const reelsAudioListeners = new Set<(muted: boolean) => void>();

export const getGlobalReelsMuted = (): boolean => globalReelsMuted;

export const setGlobalReelsMuted = (muted: boolean) => {
  globalReelsMuted = muted;
  try {
    localStorage.setItem(REELS_MUTED_STORAGE_KEY, String(muted));
  } catch {}
  reelsAudioListeners.forEach((fn) => {
    try {
      fn(muted);
    } catch (e) {
      console.warn('Error in reels audio listener:', e);
    }
  });
};

export const subscribeGlobalReelsMuted = (callback: (muted: boolean) => void) => {
  reelsAudioListeners.add(callback);
  return () => {
    reelsAudioListeners.delete(callback);
  };
};

export const FEED_AUTOPLAY_MIN_RATIO = 0.65;
export const FEED_AUTOPLAY_THRESHOLDS: number[] = [0, 0.25, 0.5, 0.65, 0.75, 0.85, 1.0];

interface FeedVideoCandidate {
  onPlay: () => void;
  onPause: () => void;
}

const feedVideoCandidates = new Map<string, FeedVideoCandidate>();
const feedVideoRatios = new Map<string, number>();
let activeFeedVideoId: string | null = null;
let manualActiveFeedVideoId: string | null = null;

const pauseAllOtherFeedCandidates = (winnerId: string | null) => {
  feedVideoCandidates.forEach((candidate, id) => {
    if (id !== winnerId) {
      try {
        candidate.onPause();
      } catch (e) {
        console.warn('Error pausing feed video candidate:', e);
      }
    }
  });
};

const evaluateFeedVideoWinner = () => {
  let bestId: string | null = null;
  let bestRatio = 0;

  feedVideoRatios.forEach((ratio, id) => {
    if (!feedVideoCandidates.has(id)) return;
    if (ratio < FEED_AUTOPLAY_MIN_RATIO) return;
    // Slight tie-breaker stability for the currently active video to prevent rapid flicker
    const effectiveRatio = id === activeFeedVideoId ? ratio + 0.02 : ratio;
    if (effectiveRatio > bestRatio) {
      bestRatio = effectiveRatio;
      bestId = id;
    }
  });

  // Respect manual playback only while that card is still visible in the viewport (> 0)
  if (
    manualActiveFeedVideoId &&
    feedVideoCandidates.has(manualActiveFeedVideoId) &&
    (feedVideoRatios.get(manualActiveFeedVideoId) || 0) > 0 &&
    !bestId
  ) {
    bestId = manualActiveFeedVideoId;
  }

  if (bestId !== activeFeedVideoId) {
    activeFeedVideoId = bestId;
    if (bestId && bestId !== manualActiveFeedVideoId) {
      manualActiveFeedVideoId = null;
    }
    pauseAllOtherFeedCandidates(bestId);
    if (bestId) {
      const winner = feedVideoCandidates.get(bestId);
      if (winner) {
        try {
          winner.onPlay();
        } catch (e) {
          console.warn('Error playing active feed video candidate:', e);
        }
      }
    }
  } else {
    // Always enforce single-video playback invariant
    pauseAllOtherFeedCandidates(activeFeedVideoId);
  }
};

export const registerFeedVideoCandidate = (
  id: string,
  callbacks: FeedVideoCandidate
): (() => void) => {
  feedVideoCandidates.set(id, callbacks);
  return () => {
    feedVideoCandidates.delete(id);
    feedVideoRatios.delete(id);
    if (activeFeedVideoId === id) {
      activeFeedVideoId = null;
      if (manualActiveFeedVideoId === id) {
        manualActiveFeedVideoId = null;
      }
      evaluateFeedVideoWinner();
    } else if (manualActiveFeedVideoId === id) {
      manualActiveFeedVideoId = null;
    }
  };
};

export const reportFeedVideoVisibility = (id: string, ratio: number) => {
  const safeRatio = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  feedVideoRatios.set(id, safeRatio);

  if (manualActiveFeedVideoId === id && safeRatio === 0) {
    manualActiveFeedVideoId = null;
  }

  evaluateFeedVideoWinner();
};

export const getActiveFeedVideoId = (): string | null => activeFeedVideoId;

export const isActiveFeedVideo = (id: string): boolean => activeFeedVideoId === id;

export const setManualActiveFeedVideo = (id: string) => {
  manualActiveFeedVideoId = id;
  activeFeedVideoId = id;
  pauseAllOtherFeedCandidates(id);
};

export const clearActiveFeedVideo = () => {
  activeFeedVideoId = null;
  manualActiveFeedVideoId = null;
  pauseAllOtherFeedCandidates(null);
};

export const pauseAllMedia = (excludeElement?: HTMLMediaElement | null) => {
  if (!excludeElement) {
    clearActiveFeedVideo();
  }

  try {
    // 1. Immediately pause all video elements in the DOM (mute non-excluded feed videos to prevent audio leak)
    const videos = document.querySelectorAll('video');
    videos.forEach((vid) => {
      if (excludeElement && vid === excludeElement) return;
      try {
        vid.pause();
      } catch (e) {
        console.warn('Failed to pause video element:', e);
      }
    });

    // 2. Immediately pause all standalone audio elements in the DOM
    const audios = document.querySelectorAll('audio');
    audios.forEach((aud) => {
      if (excludeElement && aud === excludeElement) return;
      try {
        aud.pause();
      } catch (e) {
        console.warn('Failed to pause audio element:', e);
      }
    });
  } catch (err) {
    console.warn('Error in pauseAllMedia:', err);
  }

  // 3. Dispatch global app event so active React video players sync their state
  try {
    window.dispatchEvent(
      new CustomEvent('app:pause-all-media', {
        detail: { excludeElement: excludeElement || null },
      })
    );
  } catch {}
};
