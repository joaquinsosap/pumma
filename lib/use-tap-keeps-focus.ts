"use client";

import { useRef, type RefObject, type TouchEvent } from "react";

/** Finger travel, in pixels, past which a touch is a swipe and not a tap. */
const TAP_SLOP = 10;

/**
 * Touch handlers for buttons beside a text field: a tap acts without taking focus from it, so the keyboard stays up.
 * A prevented pointerdown or mousedown does not hold focus on every iPadOS; a prevented touchend stops the browser's own tap, so the button is clicked here.
 */
export function useTapKeepsFocus(field: RefObject<HTMLElement | null>) {
  const down = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent<HTMLElement>) => {
      const t = e.touches[0];
      down.current =
        e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null;
    },
    onTouchCancel: () => {
      down.current = null;
    },
    onTouchEnd: (e: TouchEvent<HTMLElement>) => {
      const from = down.current;
      down.current = null;
      const t = e.changedTouches[0];
      if (!from || !t) return;
      if (Math.hypot(t.clientX - from.x, t.clientY - from.y) > TAP_SLOP) return;
      const input = field.current;
      if (!input || document.activeElement !== input) return;
      const button =
        e.target instanceof Element ? e.target.closest("button") : null;
      if (!button || !e.currentTarget.contains(button)) return;
      e.preventDefault();
      button.click();
    },
  };
}
