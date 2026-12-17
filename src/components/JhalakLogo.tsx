import React from 'react';

interface JhalakLogoProps {
  size?: number;
  className?: string;
  showGlow?: boolean;
  animate?: boolean;
}

/**
 * Jhalak Official Brand Logo
 * Renders the new uploaded Jhalak badge icon cleanly across headers,
 * navigation bars, splash/welcome screens, and video watermarks.
 */
export const JhalakLogo: React.FC<JhalakLogoProps> = ({
  size = 48,
  className = '',
  showGlow = false,
  animate = false,
}) => {
  return (
    <div
      className={`relative inline-flex items-center justify-center select-none flex-shrink-0 aspect-square ${className} ${
        animate ? 'hover:scale-105 active:scale-95 transition-transform duration-300' : ''
      }`}
      style={{ width: size, height: size }}
    >
      {/* Optional Ambient Aura */}
      {showGlow && (
        <div
          className="absolute -inset-1.5 rounded-2xl bg-gradient-to-tr from-amber-500/35 via-blue-600/30 to-emerald-500/35 blur-md pointer-events-none transform scale-95"
          style={{ filter: 'blur(10px)' }}
        />
      )}

      {/* Official Jhalak App Logo Badge */}
      <div className="relative z-10 w-full h-full rounded-[22%] overflow-hidden shadow-md bg-[#09276E]">
        <img
          src="/assets/aistudio/1789529945278_1c51dda0.png"
          alt="Jhalak Reels: Made in India"
          className="w-full h-full object-cover scale-[1.37] origin-center"
          draggable={false}
          onError={(e) => {
            if (!e.currentTarget.dataset.fallbackApplied) {
              e.currentTarget.dataset.fallbackApplied = 'true';
              e.currentTarget.className = 'w-full h-full object-contain';
              e.currentTarget.src = '/logo.png';
            }
          }}
        />
      </div>
    </div>
  );
};
