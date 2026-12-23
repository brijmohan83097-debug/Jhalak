import { useEffect, useState } from 'react';

const MOBILE_BREAKPOINT_PX = 1024;

export function detectMobileLayout(): boolean {
  if (typeof window === 'undefined') {
    return true;
  }
  const isNarrowViewport = window.innerWidth < MOBILE_BREAKPOINT_PX;
  let isCoarsePointer = false;
  if (typeof window.matchMedia === 'function') {
    try {
      isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
    } catch {
      isCoarsePointer = false;
    }
  }
  return isNarrowViewport || isCoarsePointer;
}

/**
 * Mobile-first layout detector that forces mobile layout whenever
 * viewport width < 1024px OR matchMedia('(pointer: coarse)') is true.
 */
export function useIsMobileLayout(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => detectMobileLayout());

  useEffect(() => {
    const syncLayoutMode = () => {
      const next = detectMobileLayout();
      setIsMobile(next);
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.layoutMode = next ? 'mobile' : 'desktop';
      }
    };

    syncLayoutMode();

    const widthMql =
      typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 1023px)') : null;
    const pointerMql =
      typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;

    const addMqlListener = (mql: MediaQueryList | null) => {
      if (!mql) return;
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', syncLayoutMode);
      } else if (typeof mql.addListener === 'function') {
        mql.addListener(syncLayoutMode);
      }
    };

    const removeMqlListener = (mql: MediaQueryList | null) => {
      if (!mql) return;
      if (typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', syncLayoutMode);
      } else if (typeof mql.removeListener === 'function') {
        mql.removeListener(syncLayoutMode);
      }
    };

    window.addEventListener('resize', syncLayoutMode, { passive: true });
    window.addEventListener('orientationchange', syncLayoutMode);
    window.addEventListener('pageshow', syncLayoutMode);
    addMqlListener(widthMql);
    addMqlListener(pointerMql);

    return () => {
      window.removeEventListener('resize', syncLayoutMode);
      window.removeEventListener('orientationchange', syncLayoutMode);
      window.removeEventListener('pageshow', syncLayoutMode);
      removeMqlListener(widthMql);
      removeMqlListener(pointerMql);
    };
  }, []);

  return isMobile;
}
