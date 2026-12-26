import { useEffect, useState } from 'react';

/**
 * Lightweight media-query hook that only re-renders when crossing `maxWidth`
 * (zero per-pixel resize overhead on older PCs and mobile devices).
 */
export function useIsMobile(maxWidth = 768) {
  const getMatch = () => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(`(max-width: ${maxWidth}px)`).matches;
  };

  const [isMobile, setIsMobile] = useState(getMatch);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mq = window.matchMedia(`(max-width: ${maxWidth}px)`);
    const update = (e) => setIsMobile(Boolean(e?.matches ?? mq.matches));
    setIsMobile(mq.matches);

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    if (typeof mq.addListener === 'function') {
      mq.addListener(update);
      return () => mq.removeListener(update);
    }
    return undefined;
  }, [maxWidth]);

  return isMobile;
}

export default useIsMobile;
