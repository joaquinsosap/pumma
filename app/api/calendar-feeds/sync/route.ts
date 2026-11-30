import { NextResponse } from "next/server";
import { apiUserId } from "@/lib/auth/api-user";
import { getSettings } from "@/lib/db/settings";
import { syncStaleFeeds } from "@/lib/ics-sync";

export const dynamic = "force-dynamic";

/**
 * Refresh whichever calendars have gone stale.
 *
 * Asked by the page while somebody is looking at it, and by nothing else: a
 * cron would fetch every feed for every account around the clock, including
 * the ones nobody has opened in a month. Cheap when nothing is due, since the
 * timestamps are checked first.
 *
 * A route rather than a server action for the reason given in
 * api/notifications: asked in the background, an action can redraw the whole
 * page when nothing changed. The page asks for itself again only when
 * `changed` says there is something new.
 */
export async function POST(req: Request) {
  const who = await apiUserId(req);
  if (!who.ok) return who.response;
  const settings = await getSettings(who.userId);
  const out = await syncStaleFeeds(
    who.userId,
    settings?.timezone || "UTC",
    false,
  );
  return NextResponse.json(out);
}
