"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { serverAnswers } from "@/lib/lost-connection";

/** How often it asks while somebody else is at it, and for a minute after. */
const BUSY_MS = 2_500;
const BUSY_FOR_MS = 60_000;
/** Otherwise every fourth round, so every ten seconds. */
const QUIET_MS = 9_000;

/** What the server says now, or undefined when it did not say. */
async function askMark(): Promise<string | null | undefined> {
  try {
    const res = await fetch("/api/shared/pulse", { cache: "no-store" });
    if (!res.ok) return undefined;
    return ((await res.json()) as { mark: string | null }).mark;
  } catch {
    return undefined;
  }
}

/**
 * Renders nothing. Draws the page again when somebody else changed a shared
 * project: within ten seconds of the first change, and within three while they
 * go on.
 *
 * `mark` is what the page was drawn with, so a page that is already right is
 * left alone, one's own saves included. An account with nothing shared asks
 * nothing at all.
 */
export function SharedPulse({ mark }: { mark: string | null }) {
  const router = useRouter();
  const drawnWith = useRef(mark);
  useEffect(() => {
    drawnWith.current = mark;
  }, [mark]);

  const sharing = mark !== null;
  useEffect(() => {
    if (!sharing) return;
    let asking = false;
    let asked = Date.now();
    let changed = 0;
    const ask = async () => {
      if (asking || document.visibilityState !== "visible") return;
      asking = true;
      asked = Date.now();
      try {
        const before = drawnWith.current;
        const now = await askMark();
        if (now === undefined || now === before) return;
        // A save of one's own drew the page again while this was out: the next round compares with that.
        if (drawnWith.current !== before) return;
        changed = Date.now();
        if (await serverAnswers()) router.refresh();
      } finally {
        asking = false;
      }
    };
    const onLook = () => void ask();
    const timer = window.setInterval(() => {
      const busy = Date.now() - changed < BUSY_FOR_MS;
      if (busy || Date.now() - asked >= QUIET_MS) void ask();
    }, BUSY_MS);
    document.addEventListener("visibilitychange", onLook);
    window.addEventListener("focus", onLook);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onLook);
      window.removeEventListener("focus", onLook);
    };
  }, [sharing, router]);

  return null;
}
