"use client";

import { useEffect, useRef, type MouseEvent, type TouchEvent } from "react";

/** One gesture for the real rows and both practice menus. */
export function useMenuPress() {
  const press = useRef<{
    x: number;
    y: number;
    timer: number;
    opened: boolean;
  } | null>(null);

  function cancel() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }
  useEffect(() => cancel, []);

  return (open: (x: number, y: number) => void) => ({
    onContextMenu(e: MouseEvent) {
      e.preventDefault();
      e.stopPropagation();
      const p = press.current;
      if (p?.opened) return;
      if (p) {
        window.clearTimeout(p.timer);
        p.opened = true;
      }
      open(e.clientX || p?.x || 0, e.clientY || p?.y || 0);
    },
    onTouchStart(e: TouchEvent) {
      cancel();
      if (e.touches.length !== 1) return;
      const { clientX: x, clientY: y } = e.touches[0];
      press.current = {
        x, y,
        opened: false,
        timer: window.setTimeout(() => {
          if (!press.current) return;
          press.current.opened = true;
          open(x, y);
        }, 450),
      };
    },
    onTouchMove(e: TouchEvent) {
      const t = e.touches[0];
      const p = press.current;
      if (p && !p.opened && (!t || Math.hypot(t.clientX - p.x, t.clientY - p.y) > 10))
        cancel();
    },
    onTouchCancel: cancel,
    onTouchEnd(e: TouchEvent) {
      // The synthetic click targets whatever appeared UNDER the finger.
      // Ignoring a click on the original row won't protect the new menu.
      if (press.current?.opened && e.cancelable) e.preventDefault();
      cancel();
    },
  });
}
