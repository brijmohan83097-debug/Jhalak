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

export const pauseAllMedia = (excludeElement?: HTMLMediaElement | null) => {
  try {
    // 1. Immediately pause and mute all video elements in the DOM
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
