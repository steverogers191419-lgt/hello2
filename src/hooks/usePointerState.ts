import { useEffect, useRef, type MutableRefObject } from 'react';

export interface PointerStateRef {
  ndcX: number;
  ndcY: number;
  clientX: number;
  clientY: number;
  active: boolean;
  lastMoveTime: number;
  isOverDomControl: boolean;
}

export function isInteractiveDomTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'a, button, input, select, textarea, label, [role="button"], nav, header, footer, [data-interactive-ui]'
    )
  );
}

export function usePointerState(): MutableRefObject<PointerStateRef> {
  const pointerRef = useRef<PointerStateRef>({
    ndcX: 0,
    ndcY: 0,
    clientX: 0,
    clientY: 0,
    active: false,
    lastMoveTime: 0,
    isOverDomControl: false,
  });

  useEffect(() => {
    const updateFromCoords = (clientX: number, clientY: number, target: EventTarget | null) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      const el = document.elementFromPoint(clientX, clientY) ?? target;

      pointerRef.current.clientX = clientX;
      pointerRef.current.clientY = clientY;
      pointerRef.current.ndcX = (clientX / w) * 2 - 1;
      pointerRef.current.ndcY = -(clientY / h) * 2 + 1;
      pointerRef.current.active = true;
      pointerRef.current.lastMoveTime = performance.now();
      pointerRef.current.isOverDomControl = isInteractiveDomTarget(el);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      updateFromCoords(e.clientX, e.clientY, e.target);
    };

    const onPointerLeave = () => {
      pointerRef.current.active = false;
      pointerRef.current.isOverDomControl = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        const t = e.touches[0];
        updateFromCoords(t.clientX, t.clientY, e.target);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onPointerLeave);
    window.addEventListener('blur', onPointerLeave);
    window.addEventListener('touchmove', onTouchMove, { passive: true });

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', onPointerLeave);
      window.removeEventListener('blur', onPointerLeave);
      window.removeEventListener('touchmove', onTouchMove);
    };
  }, []);

  return pointerRef;
}
