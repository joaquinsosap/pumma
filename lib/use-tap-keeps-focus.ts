"use client";

import { useRef, type RefObject, type TouchEvent } from "react";

/** Finger travel, in pixels, past which a touch is a swipe and not a tap. */
const TAP_SLOP = 10;
/** A touch this soon after the row under it scrolled stops a fling: browsers click nothing for it, and neither does this. */
const FLING_MS = 150;

const scrolledAt = new WeakMap<EventTarget, number>();
let watching = false;

/** Notes when each scroller last moved, from the first touch on. */
function watchScroll() {
  if (watching) return;
  watching = true;
  document.addEventListener(
    "scroll",
    (e) => {
      if (e.target) scrolledAt.set(e.target, performance.now());
    },
    { capture: true, passive: true },
  );
}

function stopsFling(target: EventTarget | null): boolean {
  const now = performance.now();
  const moving = (n: EventTarget) =>
    now - (scrolledAt.get(n) ?? -Infinity) < FLING_MS;
  for (
    let n = target instanceof Element ? target : null;
    n;
    n = n.parentElement
  )
    if (moving(n)) return true;
  return moving(document);
}

/**
 * Touch handlers for buttons beside a text field: a tap acts without taking focus from it, so the keyboard stays up.
 * A prevented pointerdown or mousedown does not hold focus on every iPadOS; a prevented touchend stops the browser's own tap, so the button is clicked here.
 */
export function useTapKeepsFocus(field: RefObject<HTMLElement | null>) {
  const down = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent<HTMLElement>) => {
      watchScroll();
      const t = e.touches[0];
      down.current =
        e.touches.length === 1 && t && !stopsFling(e.target)
          ? { x: t.clientX, y: t.clientY }
          : null;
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
