import { NextResponse } from "next/server";
import { apiUserId } from "@/lib/auth/api-user";
import { listNotifications } from "@/lib/db/notifications";
import { refreshNotifications } from "@/lib/notifications-server";

export const dynamic = "force-dynamic";

/**
 * What the tray shows.
 *
 * Plans first. The alternative is a bell that is only correct if the
 * five-minute planner happened to run since the user's last change, which is
 * exactly the kind of "sometimes wrong" that makes people stop trusting a
 * notification surface.
 *
 * A route, not a server action, because every open tab asks once a minute.
 * That is also how long the session cookie is cached, and an action that
 * renews a cookie makes Next redraw the whole page and send it back: every
 * other check read the whole account again. Actions also run one at a time, so
 * a save waited behind the check.
 */
export async function GET(req: Request) {
  const who = await apiUserId(req);
  if (!who.ok) return who.response;
  await refreshNotifications(who.userId);
  const items = await listNotifications(who.userId, 40);
  return NextResponse.json({ items });
}
