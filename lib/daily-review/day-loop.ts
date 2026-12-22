import "server-only";

import { rememberDays } from "@/lib/daily-review/day-server";
import { reviewIsOn } from "@/lib/daily-review/switch";

/** In the app process, like the reminders: see lib/notifications-loop.ts for why that is honest here. */
const PASS_MS = 10 * 60_000;

declare global {
  var __pummaDayTimer: NodeJS.Timeout | undefined;
}

export function startDayLoop(): void {
  // Next's dev server runs instrumentation again on reload.
  if (globalThis.__pummaDayTimer || !reviewIsOn()) return;
  const timer = setInterval(() => {
    // A failed pass is a plan saved a little later, by the next one or by a page.
    void rememberDays().catch(() => {});
  }, PASS_MS);
  timer.unref?.();
  globalThis.__pummaDayTimer = timer;
}
