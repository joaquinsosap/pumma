import "server-only";

import { dropAllOldPictures } from "@/lib/improvements/pictures-server";

/** In the app process, like the reminders: see lib/notifications-loop.ts for why that is honest here. */
const PASS_MS = 60 * 60_000;

declare global {
  var __pummaPicturesTimer: NodeJS.Timeout | undefined;
}

/** Old pictures leave when their time is up, whether or not a helper offers anything new. */
export function startPicturesLoop(): void {
  // Next's dev server runs instrumentation again on reload.
  if (globalThis.__pummaPicturesTimer) return;
  const timer = setInterval(() => {
    void dropAllOldPictures().catch(() => {});
  }, PASS_MS);
  timer.unref?.();
  globalThis.__pummaPicturesTimer = timer;
}
