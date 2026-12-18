"use client";

import { useLayoutEffect, useState } from "react";

// Keep the last panel for its exit only. A quick reopen cancels the cleanup.
// The CSS uses 160ms. The extra frame also covers a delayed first paint.
export function usePresence(open: boolean) {
  const [present, setPresent] = useState(open);
  useLayoutEffect(() => {
    if (open || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPresent(open);
      return;
    }
    if (!present) return;
    const timer = window.setTimeout(() => setPresent(false), 190);
    return () => window.clearTimeout(timer);
  }, [open, present]);
  return open || present;
}
