import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

interface UsePhotoSwipeOptions {
  count: number;
  activeIndex: number;
  onChangeIndex: (nextIndex: number) => void;
  thresholdPx?: number;
  resetKey?: string;
}

/**
 * Horizontal swipe / drag controller strictly scoped to a listing's photo area.
 * Allows vertical page scrolling (touch-pan-y) while smoothly dragging between photos.
 */
export function usePhotoSwipe({
  count,
  activeIndex,
  onChangeIndex,
  thresholdPx = 42,
  resetKey,
}: UsePhotoSwipeOptions) {
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const startRef = useRef<{ x: number; y: number; pointerId: number; locked: 'none' | 'x' | 'y' } | null>(null);
  const didSwipeRef = useRef(false);
  const lastOffsetRef = useRef(0);

  useEffect(() => {
    startRef.current = null;
    lastOffsetRef.current = 0;
    didSwipeRef.current = false;
    setDragOffsetX(0);
    setIsDragging(false);
  }, [resetKey, count]);

  const resetDrag = useCallback(() => {
    startRef.current = null;
    lastOffsetRef.current = 0;
    setDragOffsetX(0);
    setIsDragging(false);
  }, []);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (count <= 1) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      didSwipeRef.current = false;
      lastOffsetRef.current = 0;
      startRef.current = {
        x: e.clientX,
        y: e.clientY,
        pointerId: e.pointerId,
        locked: 'none',
      };
    },
    [count]
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const start = startRef.current;
      if (!start || start.pointerId !== e.pointerId || count <= 1) return;

      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      if (start.locked === 'none') {
        if (absDx < 8 && absDy < 8) return;
        if (absDx > absDy * 1.15) {
          start.locked = 'x';
          setIsDragging(true);
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore capture errors on unsupported browsers
          }
        } else {
          start.locked = 'y';
          return;
        }
      }

      if (start.locked !== 'x') return;

      const atStartPullingRight = activeIndex <= 0 && dx > 0;
      const atEndPullingLeft = activeIndex >= count - 1 && dx < 0;
      const dampedDx = atStartPullingRight || atEndPullingLeft ? dx * 0.25 : dx;

      lastOffsetRef.current = dx;
      setDragOffsetX(dampedDx);
    },
    [activeIndex, count]
  );

  const finishDrag = useCallback(
    (e: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
      const start = startRef.current;
      if (!start || start.pointerId !== e.pointerId) return;

      if (start.locked === 'x') {
        didSwipeRef.current = true;
        window.setTimeout(() => {
          didSwipeRef.current = false;
        }, 120);

        if (!cancelled) {
          const dx = lastOffsetRef.current;
          if (dx <= -thresholdPx && activeIndex < count - 1) {
            onChangeIndex(activeIndex + 1);
          } else if (dx >= thresholdPx && activeIndex > 0) {
            onChangeIndex(activeIndex - 1);
          }
        }

        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore release errors
        }
      }

      resetDrag();
    },
    [activeIndex, count, onChangeIndex, resetDrag, thresholdPx]
  );

  const onPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => finishDrag(e, false),
    [finishDrag]
  );

  const onPointerCancel = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => finishDrag(e, true),
    [finishDrag]
  );

  const onPointerLeave = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse') {
        finishDrag(e, false);
      }
    },
    [finishDrag]
  );

  const consumeDidSwipe = useCallback(() => {
    if (didSwipeRef.current) {
      didSwipeRef.current = false;
      return true;
    }
    return false;
  }, []);

  return {
    dragOffsetX,
    isDragging,
    consumeDidSwipe,
    swipeHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onPointerLeave,
    },
  };
}
