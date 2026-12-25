import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * After an answer is picked (or confirmed, when several must be picked), bring the "次へ"
 * button into view so small screens don't have to scroll down past the explanation by hand.
 */
export function useScrollToNext() {
  const nextButtonRef = useRef<HTMLButtonElement>(null);
  const [request, setRequest] = useState(0);

  useEffect(() => {
    if (request === 0) return;
    const button = nextButtonRef.current;
    if (!button || typeof button.scrollIntoView !== 'function') return;
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // 'nearest' leaves the page alone when the button is already visible (e.g. on desktop).
    button.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'nearest' });
  }, [request]);

  const requestScroll = useCallback(() => setRequest((prev) => prev + 1), []);
  const resetScroll = useCallback(() => setRequest(0), []);

  return { nextButtonRef, requestScroll, resetScroll };
}
