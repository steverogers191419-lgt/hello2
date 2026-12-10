import { useEffect, useRef, type MutableRefObject } from 'react';

export interface ScrollStateRef {
  scrollY: number;
  velocity: number;
  viewportHeight: number;
  isInHero: boolean;
}

export function useScrollState(): MutableRefObject<ScrollStateRef> {
  const stateRef = useRef<ScrollStateRef>({
    scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
    velocity: 0,
    viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 900,
    isInHero: true,
  });

  useEffect(() => {
    let lastY = window.scrollY;
    let lastTime = performance.now();
    let lastWidth = window.innerWidth;

    const handleScroll = () => {
      const now = performance.now();
      const y = window.scrollY;
      const dt = Math.max(16, now - lastTime);
      const rawVelocity = ((y - lastY) / dt) * 16.67; // px per 60fps frame
      // Smoothly clamp velocity spikes
      const clamped = Math.max(-45, Math.min(45, rawVelocity));

      stateRef.current.scrollY = y;
      stateRef.current.velocity = stateRef.current.velocity * 0.4 + clamped * 0.6;
      stateRef.current.isInHero = y < Math.max(420, stateRef.current.viewportHeight * 0.72);

      lastY = y;
      lastTime = now;
    };

    const handleResize = () => {
      // Guard against iOS Safari address bar tiny vertical jumps
      const wChanged = Math.abs(window.innerWidth - lastWidth) > 2;
      const hDiff = Math.abs(window.innerHeight - stateRef.current.viewportHeight);
      if (wChanged || hDiff > 120) {
        lastWidth = window.innerWidth;
        stateRef.current.viewportHeight = window.innerHeight;
        stateRef.current.isInHero =
          window.scrollY < Math.max(420, window.innerHeight * 0.72);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return stateRef;
}
