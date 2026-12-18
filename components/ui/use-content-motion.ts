"use client";

import { useLayoutEffect, useRef } from "react";

// Only ease the part the user switched. Keep the DOM, focus, scroll and
// unsaved edits intact. Background refreshes have the same selection.
export function useContentMotion(selection: string) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(selection);
  useLayoutEffect(() => {
    if (last.current === selection) return;
    last.current = selection;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = ref.current?.animate(
      [{ opacity: 0.72, translate: "0 4px" }, { opacity: 1, translate: "0 0" }],
      { duration: 300, easing: "cubic-bezier(.22,1,.36,1)" },
    );
    return () => animation?.cancel();
  }, [selection]);
  return ref;
}
