import React, { useState, useRef, useEffect } from 'react';
import './JhalakReels.css'; // Apni CSS file yahan import karein
import { getActiveMediaBlobUrl } from '../utils/persistentMediaStore';
import { pauseAllMedia } from '../utils/mediaCoordinator';

export interface JhalakReelItem {
  id: string;
  username: string;
  videoUrl: string;
  caption: string;
  likes: number;
  isLiked?: boolean;
  profilePic?: string;
  commentsCount?: number;
  downloadURL?: string;
  mediaUrl?: string;
  [key: string]: any;
}

interface JhalakReelsProps {
  initialReels?: JhalakReelItem[];
  onLike?: (id: string) => void;
  onComment?: (reel: JhalakReelItem) => void;
  onShare?: (reel: JhalakReelItem) => void;
  onViewUser?: (username: string) => void;
}

export const JhalakReels: React.FC<JhalakReelsProps> = ({
  initialReels: passedReels,
  onLike: onLikeCallback,
  onComment: onCommentCallback,
  onShare: onShareCallback,
  onViewUser: onViewUserCallback,
}) => {
  // Dummy reels data - Aap yahan apna Firebase data ya state connect kar sakte hain
  const [reels, setReels] = useState<JhalakReelItem[]>(() => {
    if (passedReels && passedReels.length > 0) {
      return passedReels;
    }
    return [
      {
        id: '1',
        username: 'Brijmohan Kumar',
        videoUrl: 'https://www.w3schools.com/html/mov_bbb.mp4', // Example video URL
        caption: '#Jhalak #Bhojpuri #Reels',
        likes: 125,
        isLiked: false,
        profilePic: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
      },
      {
        id: '2',
        username: 'Niranjan Inda',
        videoUrl: 'https://www.w3schools.com/html/movie.mp4', // Example video URL
        caption: 'New Bhojpuri Reel! 🔥 #Jhalak',
        profilePic: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150',
        likes: 80,
        isLiked: false,
      },
    ];
  });

  // Track playing state and visual feedback
  const [playStates, setPlayStates] = useState<Record<string, boolean>>({});
  const [activeFeedback, setActiveFeedback] = useState<{ id: string; state: 'play' | 'pause' } | null>(null);

  // Sync if external reels list changes (e.g. fresh Firestore upload)
  useEffect(() => {
    if (passedReels && passedReels.length > 0) {
      setReels(passedReels);
    }
  }, [passedReels]);

  // Resolve best playable URL (Active Blob > HTTPS/HTTP > /api/media/ > stale blob)
  const resolveVideoUrl = (reel: JhalakReelItem): string => {
    const activeBlob = getActiveMediaBlobUrl(reel.id);
    if (activeBlob) return activeBlob;
    const candidates = [reel.downloadURL, reel.videoUrl, reel.mediaUrl].filter(
      (u): u is string => typeof u === 'string' && u.trim().length > 0
    );
    const httpSrc = candidates.find((u) => u.startsWith('https://') || u.startsWith('http://') || u.startsWith('data:video/'));
    if (httpSrc) return httpSrc;
    const serverSrc = candidates.find((u) => u.startsWith('/api/media/'));
    if (serverSrc) return serverSrc;
    if (candidates.length > 0) return candidates[0];
    return 'https://www.w3schools.com/html/mov_bbb.mp4';
  };

  // Handle Video Play / Pause on Click without freezing
  const handleVideoClick = (e: React.MouseEvent<HTMLVideoElement>, reelId: string) => {
    const videoElement = e.currentTarget;
    if (!videoElement) return;

    if (videoElement.paused) {
      pauseAllMedia(videoElement);
      // Unfreeze / Resume smoothly
      const playPromise = videoElement.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            setPlayStates({ [reelId]: true });
            setActiveFeedback({ id: reelId, state: 'play' });
            setTimeout(() => setActiveFeedback(null), 500);
          })
          .catch((err) => {
            console.log('Play error:', err);
            // Fallback to muted playback if browser restricts unmuted autoplay
            videoElement.muted = true;
            videoElement
              .play()
              .then(() => {
                setPlayStates({ [reelId]: true });
                setActiveFeedback({ id: reelId, state: 'play' });
                setTimeout(() => setActiveFeedback(null), 500);
              })
              .catch((subErr) => {
                console.log('Muted play fallback error:', subErr);
              });
          });
      }
    } else {
      videoElement.pause();
      setPlayStates((prev) => ({ ...prev, [reelId]: false }));
      setActiveFeedback({ id: reelId, state: 'pause' });
      setTimeout(() => setActiveFeedback(null), 500);
    }
  };

  // Handle Like functionality
  const handleLike = (id: string) => {
    setReels((prevReels) =>
      prevReels.map((reel) => {
        if (reel.id === id) {
          const nextIsLiked = !reel.isLiked;
          const nextLikes = nextIsLiked ? reel.likes + 1 : Math.max(0, reel.likes - 1);
          return {
            ...reel,
            likes: nextLikes,
            isLiked: nextIsLiked,
          };
        }
        return reel;
      })
    );

    if (onLikeCallback) {
      onLikeCallback(id);
    }
  };

  // Handle Share functionality
  const handleShare = async (reel: JhalakReelItem) => {
    if (onShareCallback) {
      onShareCallback(reel);
      return;
    }

    if (navigator.share) {
      try {
        await navigator.share({
          title: `Reel by ${reel.username} on Jhalak`,
          text: reel.caption || 'Watch this awesome reel on Jhalak Reels! 🇮🇳🔥',
          url: window.location.href,
        });
      } catch (err) {
        // User cancelled or share failed
      }
    } else if (navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(window.location.href);
      } catch {}
    }
  };

  return (
    <div className="jhalak-feed-container">
      {reels.map((reel) => {
        const effectiveUrl = resolveVideoUrl(reel);
        const isPaused = playStates[reel.id] === false;

        return (
          <div key={reel.id} className="reel-card">
            {/* Header */}
            <div className="reel-header">
              <div
                className="reel-header-left"
                onClick={() => onViewUserCallback && onViewUserCallback(reel.username)}
                style={{ cursor: onViewUserCallback ? 'pointer' : 'default' }}
              >
                <img
                  src={
                    reel.profilePic ||
                    `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(reel.username)}`
                  }
                  alt={reel.username}
                  className="reel-avatar"
                  onError={(e) => {
                    e.currentTarget.src = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(reel.username)}`;
                  }}
                />
                <span className="username">
                  {reel.username}
                </span>
              </div>
              <span className="badge-tag">Jhalak 🇮🇳</span>
            </div>

            {/* Video Container with smooth Click-to-Play/Pause */}
            <div className="video-wrapper">
              <video
                className="reel-video-player"
                src={effectiveUrl}
                loop
                playsInline
                preload="metadata"
                onClick={(e) => handleVideoClick(e, reel.id)}
                onError={(e) => {
                  console.warn('Video error occurred, attempting resilient reload:', e);
                  const vid = e.currentTarget;
                  const activeBlob = getActiveMediaBlobUrl(reel.id);
                  if (activeBlob && vid.src !== activeBlob) {
                    vid.src = activeBlob;
                    vid.load();
                    vid.play().catch(() => {});
                  } else if (vid.src !== 'https://www.w3schools.com/html/mov_bbb.mp4') {
                    vid.src = 'https://www.w3schools.com/html/mov_bbb.mp4';
                    vid.load();
                    vid.play().catch(() => {});
                  }
                }}
              />

              {/* Visual Play / Pause Feedback Badge on Click */}
              {activeFeedback && activeFeedback.id === reel.id && (
                <div className="video-play-indicator">
                  {activeFeedback.state === 'play' ? (
                    <svg viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24">
                      <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                    </svg>
                  )}
                </div>
              )}
            </div>

            {/* Action Bar */}
            <div className="reel-actions">
              <button
                onClick={() => handleLike(reel.id)}
                className={`action-btn ${reel.isLiked ? 'liked' : ''}`}
                aria-label="Like reel"
              >
                {reel.isLiked ? '❤️' : '🤍'} {reel.likes} Likes
              </button>

              <button
                onClick={() => onCommentCallback && onCommentCallback(reel)}
                className="action-btn"
                aria-label="Comment on reel"
              >
                💬 {reel.commentsCount ?? ''} Comment
              </button>

              <button
                onClick={() => handleShare(reel)}
                className="action-btn"
                aria-label="Share reel"
              >
                ↗️ Share
              </button>
            </div>

            {/* Caption */}
            <div className="reel-caption">
              <p>
                <strong>{reel.username}</strong> {reel.caption}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default JhalakReels;
